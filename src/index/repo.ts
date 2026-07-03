/**
 * Typed repository over the index SQLite database.
 *
 * All queries are parameterised; no SQL interpolation outside this file.
 * The repository wraps a Database handle and provides CRUD operations
 * for files, entities, relations, findings, and meta rows.
 */
import type Database from 'better-sqlite3';
import type {
  FileRecord,
  FileInsert,
  EntityRecord,
  EntityInsert,
  RelationRecord,
  RelationInsert,
  RelationKind,
  FindingRecord,
  FindingInsert,
} from './types.js';
import { StoreError } from './errors.js';

/** Map a row object from snake_case DB columns to camelCase field names. */
function mapFilesRow(row: Record<string, unknown>): FileRecord {
  return {
    id: row.id as number,
    path: row.path as string,
    hash: row.hash as string,
    lang: row.lang as string,
    loc: row.loc as number,
    scannedAt: row.scanned_at as string,
  };
}

function mapEntitiesRow(row: Record<string, unknown>): EntityRecord {
  return {
    id: row.id as number,
    kind: row.kind as EntityRecord['kind'],
    name: row.name as string,
    fileId: row.file_id as number,
    spanStart: row.span_start as number,
    spanEnd: row.span_end as number,
    dataJson: row.data_json as string,
  };
}

function mapFindingsRow(row: Record<string, unknown>): FindingRecord {
  return {
    findingId: row.finding_id as string,
    rule: row.rule as string,
    fileId: row.file_id as number,
    spanStart: row.span_start as number,
    spanEnd: row.span_end as number,
    entityId: row.entity_id as number | null,
    risk: row.risk as number,
    confidence: row.confidence as FindingRecord['confidence'],
    dataJson: row.data_json as string,
    snippet: row.snippet as string,
  };
}

/**
 * A repository instance bound to a specific Database handle.
 * Obtain via `openStore()` then access `.files`, `.entities`, etc.
 */
export class IndexRepository {
  constructor(private readonly db: Database.Database) {}

  // ─── Files ─────────────────────────────────────────────────────────────────

  /**
   * Insert a file record, or replace if path already exists.
   * Returns the inserted (or existing) row.
   */
  upsertFile(insert: FileInsert): FileRecord {
    try {
      const stmt = this.db.prepare<
        [string, string, string, number, string],
        Record<string, unknown>
      >(
        `INSERT INTO files (path, hash, lang, loc, scanned_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           hash = excluded.hash,
           lang = excluded.lang,
           loc  = excluded.loc,
           scanned_at = excluded.scanned_at
         RETURNING id, path, hash, lang, loc, scanned_at AS scanned_at`,
      );
      const row = stmt.get(
        insert.path,
        insert.hash,
        insert.lang,
        insert.loc,
        insert.scannedAt,
      ) as Record<string, unknown> | undefined;
      if (!row) throw new Error('upsertFile returned no row');
      return mapFilesRow(row);
    } catch (err) {
      throw new StoreError('STORE_INSERT', `upsertFile failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch a file row by its path. */
  getFileByPath(path: string): FileRecord | null {
    try {
      const stmt = this.db.prepare<[string], Record<string, unknown>>(
        'SELECT id, path, hash, lang, loc, scanned_at FROM files WHERE path = ?',
      );
      const row = stmt.get(path) as Record<string, unknown> | undefined;
      return row ? mapFilesRow(row) : null;
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getFileByPath failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch a file row by its integer id. */
  getFileById(id: number): FileRecord | null {
    try {
      const stmt = this.db.prepare<[number], Record<string, unknown>>(
        'SELECT id, path, hash, lang, loc, scanned_at FROM files WHERE id = ?',
      );
      const row = stmt.get(id) as Record<string, unknown> | undefined;
      return row ? mapFilesRow(row) : null;
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getFileById failed: ${(err as Error).message}`, err);
    }
  }

  /** Delete a file row; cascade deletes related entities/findings/relations. */
  deleteFile(path: string): boolean {
    try {
      const stmt = this.db.prepare<[string], { changes: number }>(
        'DELETE FROM files WHERE path = ?',
      );
      const result = stmt.run(path);
      return result.changes > 0;
    } catch (err) {
      throw new StoreError('STORE_DELETE', `deleteFile failed: ${(err as Error).message}`, err);
    }
  }

  // ─── Entities ───────────────────────────────────────────────────────────────

  /**
   * Insert an entity row.
   * Throws StoreError if the file_id FK constraint is violated.
   */
  insertEntity(insert: EntityInsert): EntityRecord {
    try {
      const stmt = this.db.prepare<
        [string, string, number, number, number, string],
        Record<string, unknown>
      >(
        `INSERT INTO entities (kind, name, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING id, kind, name, file_id AS fileId, span_start AS spanStart,
                   span_end AS spanEnd, data_json AS dataJson`,
      );
      const row = stmt.get(
        insert.kind,
        insert.name,
        insert.fileId,
        insert.spanStart,
        insert.spanEnd,
        insert.dataJson ?? '{}',
      ) as Record<string, unknown> | undefined;
      if (!row) throw new Error('insertEntity returned no row');
      return {
        id: row.id as number,
        kind: row.kind as EntityRecord['kind'],
        name: row.name as string,
        fileId: row.fileId as number,
        spanStart: row.spanStart as number,
        spanEnd: row.spanEnd as number,
        dataJson: row.dataJson as string,
      };
    } catch (err) {
      throw new StoreError(
        'STORE_CONSTRAINT',
        `insertEntity failed (FK violation?): ${(err as Error).message}`,
        err,
      );
    }
  }

  /** Fetch an entity by its integer id. */
  getEntityById(id: number): EntityRecord | null {
    try {
      const stmt = this.db.prepare<[number], Record<string, unknown>>(
        'SELECT id, kind, name, file_id, span_start, span_end, data_json FROM entities WHERE id = ?',
      );
      const row = stmt.get(id) as Record<string, unknown> | undefined;
      return row ? mapEntitiesRow(row) : null;
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getEntityById failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch all entities belonging to a file. */
  getEntitiesByFile(fileId: number): EntityRecord[] {
    try {
      const stmt = this.db.prepare<[number], Record<string, unknown>>(
        'SELECT id, kind, name, file_id, span_start, span_end, data_json FROM entities WHERE file_id = ?',
      );
      const rows = stmt.all(fileId) as Record<string, unknown>[];
      return rows.map(mapEntitiesRow);
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getEntitiesByFile failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch all entities of a given kind. */
  getEntitiesByKind(kind: string): EntityRecord[] {
    try {
      const stmt = this.db.prepare<[string], Record<string, unknown>>(
        'SELECT id, kind, name, file_id, span_start, span_end, data_json FROM entities WHERE kind = ?',
      );
      const rows = stmt.all(kind) as Record<string, unknown>[];
      return rows.map(mapEntitiesRow);
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getEntitiesByKind failed: ${(err as Error).message}`, err);
    }
  }

  // ─── Relations ──────────────────────────────────────────────────────────────

  /** Insert a relation row. */
  insertRelation(insert: RelationInsert): RelationRecord {
    try {
      const stmt = this.db.prepare<
        [number | null, number | null, string, number | null, number, number, string],
        {
          id: number;
          srcEntity: number | null;
          dstEntity: number | null;
          kind: string;
          fileId: number | null;
          spanStart: number;
          spanEnd: number;
          dataJson: string;
        }
      >(
        `INSERT INTO relations (src_entity, dst_entity, kind, file_id, span_start, span_end, data_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         RETURNING id, src_entity AS srcEntity, dst_entity AS dstEntity, kind,
                   file_id AS fileId, span_start AS spanStart, span_end AS spanEnd,
                   data_json AS dataJson`,
      );
      const row = stmt.get(
        insert.srcEntity ?? null,
        insert.dstEntity ?? null,
        insert.kind,
        insert.fileId ?? null,
        insert.spanStart,
        insert.spanEnd,
        insert.dataJson ?? '{}',
      );
      if (!row) throw new Error('insertRelation returned no row');
      return {
        id: row.id,
        srcEntity: row.srcEntity,
        dstEntity: row.dstEntity,
        kind: row.kind as RelationKind,
        fileId: row.fileId,
        spanStart: row.spanStart,
        spanEnd: row.spanEnd,
        dataJson: row.dataJson,
      };
    } catch (err) {
      throw new StoreError('STORE_INSERT', `insertRelation failed: ${(err as Error).message}`, err);
    }
  }

  // ─── Findings ───────────────────────────────────────────────────────────────

  /**
   * Insert a finding, or ignore if `findingId` already exists (idempotent).
   * Returns the inserted record, or null if the finding already existed.
   */
  insertFinding(insert: FindingInsert): FindingRecord | null {
    try {
      const stmt = this.db.prepare<
        [string, string, number, number, number, number | null, number, string, string, string],
        Record<string, unknown>
      >(
        `INSERT INTO findings
           (finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(finding_id) DO NOTHING`,
      );
      const result = stmt.run(
        insert.findingId,
        insert.rule,
        insert.fileId,
        insert.spanStart,
        insert.spanEnd,
        insert.entityId ?? null,
        insert.risk ?? 0,
        insert.confidence,
        insert.dataJson ?? '{}',
        insert.snippet ?? '',
      );

      if (result.changes === 0) {
        // Duplicate — idempotent skip, return null.
        return null;
      }

      // Row was inserted; fetch it back with camelCase keys.
      const selectStmt = this.db.prepare<[string], Record<string, unknown>>(
        'SELECT finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet FROM findings WHERE finding_id = ?',
      );
      const row = selectStmt.get(insert.findingId) as Record<string, unknown> | undefined;
      return row ? mapFindingsRow(row) : null;
    } catch (err) {
      throw new StoreError('STORE_INSERT', `insertFinding failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch all findings for a given file. */
  getFindingsByFile(fileId: number): FindingRecord[] {
    try {
      const stmt = this.db.prepare<[number], Record<string, unknown>>(
        'SELECT finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet FROM findings WHERE file_id = ?',
      );
      const rows = stmt.all(fileId) as Record<string, unknown>[];
      return rows.map(mapFindingsRow);
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getFindingsByFile failed: ${(err as Error).message}`, err);
    }
  }

  /** Fetch all findings for a given rule. */
  getFindingsByRule(rule: string): FindingRecord[] {
    try {
      const stmt = this.db.prepare<[string], Record<string, unknown>>(
        'SELECT finding_id, rule, file_id, span_start, span_end, entity_id, risk, confidence, data_json, snippet FROM findings WHERE rule = ?',
      );
      const rows = stmt.all(rule) as Record<string, unknown>[];
      return rows.map(mapFindingsRow);
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getFindingsByRule failed: ${(err as Error).message}`, err);
    }
  }

  /** Count total findings (optionally filtered by rule). */
  countFindings(rule?: string): number {
    try {
      const sql = rule
        ? 'SELECT COUNT(*) AS cnt FROM findings WHERE rule = ?'
        : 'SELECT COUNT(*) AS cnt FROM findings';
      const stmt = rule
        ? (this.db.prepare<[string], { cnt: number }>(sql).get(rule) as { cnt: number })
        : (this.db.prepare<[], { cnt: number }>(sql).get() as { cnt: number });
      return stmt.cnt;
    } catch (err) {
      throw new StoreError('STORE_QUERY', `countFindings failed: ${(err as Error).message}`, err);
    }
  }

  // ─── Meta ───────────────────────────────────────────────────────────────────

  /** Read a value from the meta table. */
  getMeta(key: string): string | null {
    try {
      const stmt = this.db.prepare<[string], { value: string }>(
        'SELECT value FROM meta WHERE key = ?',
      );
      const row = stmt.get(key) as { value: string } | undefined;
      return row?.value ?? null;
    } catch (err) {
      throw new StoreError('STORE_QUERY', `getMeta failed: ${(err as Error).message}`, err);
    }
  }

  /** Write or replace a value in the meta table. */
  setMeta(key: string, value: string): void {
    try {
      this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value);
    } catch (err) {
      throw new StoreError('STORE_UPDATE', `setMeta failed: ${(err as Error).message}`, err);
    }
  }
}
