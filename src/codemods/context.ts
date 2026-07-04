/**
 * CodemodContext — single read-surface for codemods.
 *
 * Provides typed access to the analysis index (entity dossiers, wrapper
 * classifications, proxy tables, blast-radius, findings) so that codemods
 * can produce richer output without duplicating analysis logic.
 *
 * All database access is parameterised; no SQL interpolation in this file.
 */

import type { Database } from '../index/sqlite-adapter.js';
import type { EntityKind } from '../index/types.js';

// ─── Dossier types ────────────────────────────────────────────────────────────

/**
 * An entity's dossier — the summary of everything we know about an entity.
 * Corresponds to spec §8.1.
 */
export interface EntityDossier {
  entityId: number;
  entityName: string;
  kind: EntityKind;
  fileId: number;
  filePath: string;
  /** Parsed data_json payload, if any. */
  data?: Record<string, unknown>;
  /** WX-ID-DEF findings for this entity. */
  idDefs: FindingSummary[];
  /** WX-ID-REF findings for this entity. */
  idRefs: FindingSummary[];
  /** All findings for this entity's file. */
  findings: FindingSummary[];
  /** Entities that reference this one (transitive blast radius). */
  referencedBy: string[];
}

/** Minimal finding summary for dossier consumption. */
export interface FindingSummary {
  findingId: string;
  rule: string;
  spanStart: number;
  spanEnd: number;
  confidence: string;
  snippet: string;
  data?: Record<string, unknown>;
}

// ─── Wrapper classification ─────────────────────────────────────────────────────

/**
 * Wrapper classification produced by the M2 WX-WRAPPER rule visitor.
 * The analyzer-side type is `ClassifierLevel`; the codemod layer maps it
 * to `WrapperLevel` via direct assignment at the boundary.
 */
export interface WrapperClassification {
  entityId: string;
  level: WrapperLevel;
  blastRadius: string[];
  hazards: string[];
}

/**
 * Wrapper migration level, matching the existing `WrapperLevel` type
 * in `src/codemods/wrapper.ts`.
 */
export type WrapperLevel = 'L0' | 'L1' | 'L2' | 'L3' | 'unknown';

// ─── Proxy types ───────────────────────────────────────────────────────────────

/**
 * A proxy's endpoint table — the operations it exposes.
 */
export interface ProxyEndpointTable {
  proxyName: string;
  endpoints: ProxyEndpoint[];
}

/** A single proxy operation. */
export interface ProxyEndpoint {
  operation: string;
  url: string;
  method?: string;
}

// ─── CodemodContext ───────────────────────────────────────────────────────────

/**
 * The single read-surface for codemods.
 *
 * Consumers hold a reference for the duration of a codemod run.
 * All queries are synchronous (SQLite in-process).
 *
 * When `ctx` is absent (existing tests, CLI invocations without `--index`),
 * codemods fall back to their original behaviour — no change to existing
 * callers.
 */
export class CodemodContext {
  constructor(
    private readonly db: Database,
    private readonly repoRoot: string,
    public readonly verbose = false,
  ) {}

  // ─── Repository root ────────────────────────────────────────────────────────

  /** Repo root for constructing output paths. */
  repoPath(): string {
    return this.repoRoot;
  }

  // ─── File lookups ───────────────────────────────────────────────────────────

  /**
   * Get the file ID for a repo-relative path.
   * Returns `null` if the file is not in the index.
   */
  getFileId(repoRelPath: string): number | null {
    const row = this.db
      .prepare<[string], { id: number }>(
        'SELECT id FROM files WHERE path = ?',
      )
      .get(repoRelPath) as { id: number } | undefined;
    return row?.id ?? null;
  }

  /**
   * Get the repo-relative path for a file ID.
   * Returns `null` if no file with that ID exists.
   */
  getFilePath(fileId: number): string | null {
    const row = this.db
      .prepare<[number], { path: string }>(
        'SELECT path FROM files WHERE id = ?',
      )
      .get(fileId) as { path: string } | undefined;
    return row?.path ?? null;
  }

  // ─── Entity lookups ─────────────────────────────────────────────────────────

  /**
   * Get a full dossier for an entity by its integer ID.
   * Returns `null` if the entity is unknown.
   */
  getDossierById(entityId: number): EntityDossier | null {
    const entityRow = this.db
      .prepare<
        [number],
        {
          id: number;
          kind: EntityKind;
          name: string;
          file_id: number;
          data_json: string;
        }
      >(
        `SELECT id, kind, name, file_id, data_json
         FROM entities WHERE id = ?`,
      )
      .get(entityId) as
        | {
            id: number;
            kind: EntityKind;
            name: string;
            file_id: number;
            data_json: string;
          }
        | undefined;
    if (!entityRow) return null;

    const filePath = this.getFilePath(entityRow.file_id) ?? `file:${entityRow.file_id}`;
    const data = this.#tryParseJson(entityRow.data_json);

    const idDefs = this.#findingsForEntity(entityId, 'WX-ID-DEF');
    const idRefs = this.#findingsForEntity(entityId, 'WX-ID-REF');
    const findings = this.#findingsForFile(entityRow.file_id);
    const referencedBy = this.#referencedBy(entityId);

    return {
      entityId: entityRow.id,
      entityName: entityRow.name,
      kind: entityRow.kind,
      fileId: entityRow.file_id,
      filePath,
      data,
      idDefs,
      idRefs,
      findings,
      referencedBy,
    };
  }

  /**
   * Get a full dossier for an entity by its `kind:name` string (e.g. `view:orders`).
   * Returns `null` if no entity with that name exists.
   */
  getDossier(entityRef: string): EntityDossier | null {
    const colon = entityRef.indexOf(':');
    if (colon < 0) return null;
    const kind = entityRef.slice(0, colon) as EntityKind;
    const name = entityRef.slice(colon + 1);

    const entityRow = this.db
      .prepare<
        [string, string],
        {
          id: number;
          kind: EntityKind;
          name: string;
          file_id: number;
          data_json: string;
        }
      >(
        `SELECT id, kind, name, file_id, data_json
         FROM entities WHERE kind = ? AND name = ?`,
      )
      .get(kind, name) as
        | {
            id: number;
            kind: EntityKind;
            name: string;
            file_id: number;
            data_json: string;
          }
        | undefined;
    if (!entityRow) return null;

    return this.getDossierById(entityRow.id);
  }

  /**
   * Get L-classification for a wrapper entity by its integer ID.
   * Returns `null` if the entity is not a wrapper (no WX-WRAPPER finding).
   */
  getWrapperLevelById(entityId: number): WrapperClassification | null {
    const row = this.db
      .prepare<
        [number],
        { finding_id: string; data_json: string }
      >(
        `SELECT finding_id, data_json
         FROM findings
         WHERE entity_id = ? AND rule = 'WX-WRAPPER'`,
      )
      .get(entityId) as
        | { finding_id: string; data_json: string }
        | undefined;
    if (!row) return null;

    const data = this.#tryParseJson(row.data_json) ?? {};
    const level = (data['level'] as WrapperLevel | undefined) ?? 'unknown';
    const blastRadius = (data['blastRadius'] as string[] | undefined) ?? [];
    const hazards = (data['hazards'] as string[] | undefined) ?? [];

    return {
      entityId: String(entityId),
      level,
      blastRadius,
      hazards,
    };
  }

  /**
   * Get L-classification for a wrapper entity by its `kind:name` string.
   * Returns `null` if the entity is not a known wrapper.
   */
  getWrapperLevel(entityRef: string): WrapperClassification | null {
    const entity = this.getDossier(entityRef);
    if (!entity) return null;
    return this.getWrapperLevelById(entity.entityId);
  }

  /**
   * Get endpoint table for a proxy by its name.
   * Returns `null` if no proxy with that name is known.
   */
  getProxyTable(proxyName: string): ProxyEndpointTable | null {
    const endpoints: ProxyEndpoint[] = [];

    const defRows = this.db
      .prepare<
        [string],
        { data_json: string }
      >(
        `SELECT data_json FROM findings
         WHERE rule = 'WX-PROXY-DEF' AND finding_id LIKE ?`,
      )
      .all(`proxy:${proxyName}:%`) as { data_json: string }[];

    const urlRows = this.db
      .prepare<
        [string],
        { data_json: string }
      >(
        `SELECT data_json FROM findings
         WHERE rule = 'WX-PROXY-URL' AND finding_id LIKE ?`,
      )
      .all(`proxy:${proxyName}:%`) as { data_json: string }[];

    if (defRows.length === 0 && urlRows.length === 0) {
      // No proxy data found — return null to signal unknown.
      return null;
    }

    // Merge: each operation from defRows with URL from urlRows.
    const urlByOp = new Map<string, string>();
    for (const row of urlRows) {
      const d = this.#tryParseJson(row.data_json) ?? {};
      const op = (d['operation'] as string | undefined) ?? 'load';
      const url = (d['url'] as string | undefined) ?? '';
      urlByOp.set(op, url);
    }

    for (const row of defRows) {
      const d = this.#tryParseJson(row.data_json) ?? {};
      const op = (d['operation'] as string | undefined) ?? 'load';
      const method = (d['method'] as string | undefined) ?? 'GET';
      endpoints.push({
        operation: op,
        url: urlByOp.get(op) ?? '',
        method,
      });
    }

    return { proxyName, endpoints };
  }

  // ─── Blast radius ───────────────────────────────────────────────────────────

  /**
   * Transitive blast-radius: all entity IDs that would break if this entity changed.
   * Resolution: follows `relations` where kind = 'references' and dst = entityId.
   *
   * @param entityId - Integer entity ID to query.
   * @param depth   - Maximum traversal depth (default: 3).
   * @returns Array of entity IDs as strings.
   */
  getBlastRadius(entityId: number, depth = 3): string[] {
    const visited = new Set<number>();
    const result: string[] = [];
    const queue: Array<{ id: number; level: number }> = [{ id: entityId, level: 0 }];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current.id)) continue;
      if (current.level > depth) continue;
      visited.add(current.id);

      // Entities that reference this one.
      const refs = this.db
        .prepare<[number], { src_entity: number | null }>(
          `SELECT DISTINCT src_entity FROM relations
           WHERE dst_entity = ? AND kind = 'references'`,
        )
        .all(current.id) as { src_entity: number | null }[];

      for (const ref of refs) {
        if (ref.src_entity != null && !visited.has(ref.src_entity)) {
          if (current.level < depth) {
            result.push(String(ref.src_entity));
            queue.push({ id: ref.src_entity, level: current.level + 1 });
          }
        }
      }
    }

    return result;
  }

  // ─── File-level queries ─────────────────────────────────────────────────────

  /**
   * All entity IDs defined in a single file.
   */
  getEntitiesForFile(repoRelPath: string): number[] {
    const fileId = this.getFileId(repoRelPath);
    if (fileId === null) return [];

    const rows = this.db
      .prepare<[number], { id: number }>(
        'SELECT id FROM entities WHERE file_id = ?',
      )
      .all(fileId) as { id: number }[];
    return rows.map((r) => r.id);
  }

  /**
   * All findings for a file, optionally filtered by rule.
   */
  getFindingsForFile(
    repoRelPath: string,
    ruleId?: string,
  ): Array<{ rule: string; findingId: string; entityId: number | null; snippet: string; dataJson: string }> {
    const fileId = this.getFileId(repoRelPath);
    if (fileId === null) return [];

    const sql = ruleId
      ? `SELECT rule, finding_id, entity_id, snippet, data_json
         FROM findings WHERE file_id = ? AND rule = ?`
      : `SELECT rule, finding_id, entity_id, snippet, data_json
         FROM findings WHERE file_id = ?`;

    const rows = (ruleId
      ? (this.db.prepare<[number, string], {
          rule: string;
          finding_id: string;
          entity_id: number | null;
          snippet: string;
          data_json: string;
        }>(sql).all(fileId, ruleId))
      : (this.db.prepare<[number], {
          rule: string;
          finding_id: string;
          entity_id: number | null;
          snippet: string;
          data_json: string;
        }>(sql).all(fileId))) as Array<{
      rule: string;
      finding_id: string;
      entity_id: number | null;
      snippet: string;
      data_json: string;
    }>;

    return rows.map((r) => ({
      rule: r.rule,
      findingId: r.finding_id,
      entityId: r.entity_id,
      snippet: r.snippet,
      dataJson: r.data_json,
    }));
  }

  /**
   * All findings for a rule across the corpus.
   */
  getFindingsForRule(
    ruleId: string,
  ): Array<{
    rule: string;
    fileId: number;
    entityId: number | null;
    findingId: string;
    dataJson: string;
    snippet: string;
  }> {
    const rows = this.db
      .prepare<[string], {
        rule: string;
        file_id: number;
        entity_id: number | null;
        finding_id: string;
        data_json: string;
        snippet: string;
      }>(
        `SELECT rule, file_id, entity_id, finding_id, data_json, snippet
         FROM findings WHERE rule = ?`,
      )
      .all(ruleId) as Array<{
      rule: string;
      file_id: number;
      entity_id: number | null;
      finding_id: string;
      data_json: string;
      snippet: string;
    }>;

    return rows.map((r) => ({
      rule: r.rule,
      fileId: r.file_id,
      entityId: r.entity_id,
      findingId: r.finding_id,
      dataJson: r.data_json,
      snippet: r.snippet,
    }));
  }

  // ─── Internal helpers ───────────────────────────────────────────────────────

  #findingsForEntity(entityId: number, rule: string): FindingSummary[] {
    const rows = this.db
      .prepare<[number, string], {
        finding_id: string;
        span_start: number;
        span_end: number;
        confidence: string;
        snippet: string;
        data_json: string;
      }>(
        `SELECT finding_id, span_start, span_end, confidence, snippet, data_json
         FROM findings WHERE entity_id = ? AND rule = ?`,
      )
      .all(entityId, rule) as Array<{
      finding_id: string;
      span_start: number;
      span_end: number;
      confidence: string;
      snippet: string;
      data_json: string;
    }>;

    return rows.map((r) => ({
      findingId: r.finding_id,
      rule,
      spanStart: r.span_start,
      spanEnd: r.span_end,
      confidence: r.confidence,
      snippet: r.snippet,
      data: this.#tryParseJson(r.data_json),
    }));
  }

  #findingsForFile(fileId: number): FindingSummary[] {
    const rows = this.db
      .prepare<[number], {
        finding_id: string;
        rule: string;
        span_start: number;
        span_end: number;
        confidence: string;
        snippet: string;
        data_json: string;
      }>(
        `SELECT finding_id, rule, span_start, span_end, confidence, snippet, data_json
         FROM findings WHERE file_id = ?`,
      )
      .all(fileId) as Array<{
      finding_id: string;
      rule: string;
      span_start: number;
      span_end: number;
      confidence: string;
      snippet: string;
      data_json: string;
    }>;

    return rows.map((r) => ({
      findingId: r.finding_id,
      rule: r.rule,
      spanStart: r.span_start,
      spanEnd: r.span_end,
      confidence: r.confidence,
      snippet: r.snippet,
      data: this.#tryParseJson(r.data_json),
    }));
  }

  #referencedBy(entityId: number): string[] {
    const rows = this.db
      .prepare<[number], { src_entity: number | null }>(
        `SELECT DISTINCT src_entity FROM relations
         WHERE dst_entity = ? AND kind = 'references'`,
      )
      .all(entityId) as { src_entity: number | null }[];
    return rows
      .map((r) => r.src_entity)
      .filter((id): id is number => id != null)
      .map(String);
  }

  #tryParseJson(raw: string): Record<string, unknown> | undefined {
    try {
      const v = JSON.parse(raw);
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
        return v as Record<string, unknown>;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }
}
