/**
 * Phase-3 entity-target resolver.
 *
 * Accepts a raw CLI target string in one of the following forms:
 *   - 'id:<name>'           →  WX-ID-DEF in any file → set of entity
 *   - 'proto:<name>'        →  WX-PROTO `data.name` row → entity
 *   - 'wrapper:<path>#<name>' → entity by file path + name
 *   - 'file:<path>'         → file row
 *   - bare integer entity id
 *   - bare file path        → file row (best-effort)
 *
 * Note: WX-PROXY-DEF and WX-PROTO-USE variants are deferred to M3/M4 scope.
 * This module is Phase-3 only; existing subcommands (`component`, `wrappers`,
 * `proxies`) are NOT migrated here to avoid regression risk.
 */

import type { Database } from '../index/sqlite-adapter.js';

export type ResolvedTarget =
  | { kind: 'entity'; entityId: number; name: string; fileId: number }
  | { kind: 'file'; fileId: number; path: string }
  | { kind: 'string-id'; id: string }
  | { kind: 'unresolved'; raw: string };


/**
 * Resolve a raw target string to a discriminated union of resolved targets.
 *
 * Resolution order:
 *   1. `id:<name>`     → find WX-ID-DEF finding; resolve entity by file_id + name
 *   2. `proto:<name>`  → find WX-PROTO finding with matching name
 *   3. `wrapper:<path>#<name>` → file path + entity name match
 *   4. `file:<path>`  → direct file lookup
 *   5. bare integer   → entity lookup by id
 *   6. bare path      → file lookup by path
 */
export function resolveTarget(
  db: Database,
  raw: string,
): ResolvedTarget {
  // 1. 'id:<name>'
  if (raw.startsWith('id:')) {
    const idName = raw.slice(3);
    // Find WX-ID-DEF finding with matching id value (id is in source, not data_json)
    // We scan WX-WRAPPER findings to find a wrapper with matching name/id.
    const entity = db
      .prepare<[string], { id: number; name: string; file_id: number }>(
        `SELECT e.id, e.name, e.file_id FROM entities e
         JOIN findings f ON f.file_id = e.file_id
         WHERE f.rule = 'WX-WRAPPER' AND e.name = ?`,
      )
      .get(idName) as { id: number; name: string; file_id: number } | undefined;

    if (entity) {
      return { kind: 'entity', entityId: entity.id, name: entity.name, fileId: entity.file_id };
    }
    return { kind: 'string-id', id: idName };
  }

  // 2. 'proto:<name>'
  if (raw.startsWith('proto:')) {
    const protoName = raw.slice(6);
    const entity = db
      .prepare<[string], { id: number; name: string; file_id: number }>(
        `SELECT e.id, e.name, e.file_id FROM entities e
         JOIN findings f ON f.file_id = e.file_id
         WHERE f.rule = 'WX-PROTO' AND f.data_json LIKE ?`,
      )
      .get(`%\"name\":\"${protoName}\"%`) as { id: number; name: string; file_id: number } | undefined;

    if (entity) {
      return { kind: 'entity', entityId: entity.id, name: entity.name, fileId: entity.file_id };
    }
    return { kind: 'unresolved', raw };
  }

  // 3. 'wrapper:<path>#<name>'
  if (raw.startsWith('wrapper:')) {
    const remainder = raw.slice(8);
    const hashIdx = remainder.lastIndexOf('#');
    if (hashIdx !== -1) {
      const filePath = remainder.slice(0, hashIdx);
      const componentName = remainder.slice(hashIdx + 1);
      const file = db
        .prepare<[string], { id: number; path: string }>(
          `SELECT id, path FROM files WHERE path LIKE ?`,
        )
        .get(`%${filePath}`) as { id: number; path: string } | undefined;

      if (file) {
        const entity = db
          .prepare<[number, string], { id: number; name: string; file_id: number }>(
            `SELECT id, name, file_id FROM entities WHERE file_id = ? AND name = ?`,
          )
          .get(file.id, componentName) as { id: number; name: string; file_id: number } | undefined;

        if (entity) {
          return { kind: 'entity', entityId: entity.id, name: entity.name, fileId: entity.file_id };
        }
      }
    }
    return { kind: 'unresolved', raw };
  }

  // 4. 'file:<path>'
  if (raw.startsWith('file:')) {
    const filePath = raw.slice(5);
    const file = db
      .prepare<[string], { id: number; path: string }>(
        `SELECT id, path FROM files WHERE path = ?`,
      )
      .get(filePath) as { id: number; path: string } | undefined;

    if (file) {
      return { kind: 'file', fileId: file.id, path: file.path };
    }
    return { kind: 'unresolved', raw };
  }

  // 5. bare integer
  const asInt = Number(raw);
  if (Number.isInteger(asInt) && asInt > 0) {
    const entity = db
      .prepare<[number], { id: number; name: string; file_id: number }>(
        `SELECT id, name, file_id FROM entities WHERE id = ?`,
      )
      .get(asInt) as { id: number; name: string; file_id: number } | undefined;

    if (entity) {
      return { kind: 'entity', entityId: entity.id, name: entity.name, fileId: entity.file_id };
    }
    return { kind: 'unresolved', raw };
  }

  // 6. bare path
  const file = db
    .prepare<[string], { id: number; path: string }>(
      `SELECT id, path FROM files WHERE path = ?`,
    )
    .get(raw) as { id: number; path: string } | undefined;

  if (file) {
    return { kind: 'file', fileId: file.id, path: file.path };
  }

  return { kind: 'unresolved', raw };
}
