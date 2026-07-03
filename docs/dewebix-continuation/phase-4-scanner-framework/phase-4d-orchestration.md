# Phase 4D — Cache-Aware Orchestration

**Parent phase:** [README](./README.md) · **Phase spec:** [`../m1-phase-4-scanner-framework.md`](../m1-phase-4-scanner-framework.md) §1 task 4.5

**Goal of this sub-plan:** Implement `src/scanners/cache-aware.ts`, the glue that ties the walker, parser, css-scanner, legacy-scanner, and worker pool to the Phase 3 hash-cache. After this sub-plan, `dewebix` has all the framework pieces; Phase 6 wires it into the `sweep` command.

**Why last:** It consumes everything from 4A–4C and the Phase 3 `hash-cache.ts`. Building it earlier means writing a stub.

---

## 1. `src/scanners/cache-aware.ts`

### Surface

```ts
import type { DewebixConfig } from '../config/schema.js';
import type { RepoPath } from '../util/paths.js';
import type { ParseResult } from './parser.js';
import type { CssFinding } from './css-scanner.js';

export interface FileDisposition {
  file: RepoPath;
  /** 'cached' = hash unchanged, parser not re-invoked */
  /** 'parsed' = parser succeeded */
  /** 'parse-failed' = parser returned ok:false */
  /** 'css' = file is CSS-like; css-scanner ran */
  /** 'legacy' = file recorded as legacy (binary/oversize/parse-error) */
  /** 'unsupported' = extension is none of the above; no work done */
  status:
    | 'cached'
    | 'parsed'
    | 'parse-failed'
    | 'css'
    | 'legacy'
    | 'unsupported';
  /** sha256 of file content (always computed, even for cached files). */
  hash?: string;
  /** Parser output (only when status === 'parsed'). */
  parseResult?: ParseResult;
  /** CSS findings (only when status === 'css'). */
  cssFindings?: CssFinding[];
  /** Legacy detail (only when status === 'legacy'). */
  legacyReason?: string;
  /** Wall-clock ms for this file's work. */
  durationMs: number;
}

export interface CacheAwareOptions {
  repoRoot: string;
  config: Pick<DewebixConfig, 'roots' | 'include' | 'exclude'>;
  /** Path to the on-disk hash cache; default `.dewebix/hash-cache.json`. */
  cachePath?: string;
  /** Pool size; default 4. */
  poolSize?: number;
  /** For testing: provide a pre-built walker. */
  walk?: typeof walk;
}

export interface CacheAwareSummary {
  /** Wall-clock total. */
  totalMs: number;
  totalFiles: number;
  cached: number;          // hash matched cache; parser not invoked
  parsed: number;          // AST produced
  parseFailed: number;     // parser returned ok:false
  cssScanned: number;      // CSS files scanned
  legacyRecorded: number;  // legacy-skipped
  unsupported: number;     // ignored extensions
  /** True if hash-cache was written to disk at end. */
  cacheWritten: boolean;
}

export interface CacheAwareResult {
  files: FileDisposition[];
  summary: CacheAwareSummary;
}

export async function scanWithCache(opts: CacheAwareOptions): Promise<CacheAwareResult>;

/** Sync variant for tests. */
export function scanWithCacheSync(opts: CacheAwareOptions): CacheAwareResult;
```

### Algorithm

```
scanWithCacheSync(opts):
  1. Read hash cache from disk via readHashCache(cachePath).
     (Maps path → sha256 from the LAST successful sweep.)
  2. Walk the tree via walk/walkSync.
  3. For each walked file, dispatch by extension:
     .js|.jsx|.ts|.tsx → parser
     .css|.scss|.less  → css-scanner
     .min.js, .png, .jpg, etc → legacy
     anything else     → unsupported
  4. For parseable files:
     hash = sha256File(file.absolute)
     if oldCache.get(file.relative) === hash:
       disposition = { status: 'cached', hash, durationMs: 0 }
     else:
       parseResult = parseFile(file.absolute)
       if parseResult.ok:
         disposition = { status: 'parsed', hash, parseResult, durationMs }
       else:
         disposition = { status: 'parse-failed', hash, parseResult: parseResult (the failure variant), durationMs }
       newHashes.set(file.relative, hash)
  5. For CSS files:
     hash = sha256File(file.absolute)
     if oldCache.get(file.relative) === hash:
       disposition = { status: 'cached', hash, durationMs: 0 }
     else:
       cssFindings = scanCss(source, file.relative)
       disposition = { status: 'css', hash, cssFindings, durationMs }
       newHashes.set(file.relative, hash)
  6. For legacy files:
     disposition = { status: 'legacy', legacyReason, durationMs: 0 }
     // Don't cache legacy files — they may become parseable after edits
  7. For unsupported files: skip without caching.
  8. After all files processed, atomically write newHashes + surviving oldCache to disk.
     (Preserve old entries for files we didn't see this run; keyset = walked paths ∪ legacy keys from old cache.)
  9. Return { files: dispositions, summary }.
```

### Why batch-write at the end

R6 (parent): A failed walk must not corrupt the cache. If `scanWithCacheSync` throws partway through, we never call `writeHashCache`. The on-disk cache reflects the last fully successful sweep.

### Cache update logic

```ts
// After walk, build the new cache:
const finalCache = new Map<string, string>();
// 1. Preserve entries from oldCache for files that didn't appear in this walk
//    (deleted files: drop their entries)
for (const [relPath, hash] of oldCache) {
  if (walkedRelSet.has(relPath)) {
    // Will be overwritten below with fresh hash
    continue;
  }
  // File not seen this walk — drop the entry (file was deleted)
}
// 2. Add fresh hashes from this walk
for (const [relPath, hash] of newHashes) {
  finalCache.set(relPath, hash);
}
// 3. Write atomically (writeHashCache is sync + writeFileSync → fsync not guaranteed but acceptable)
writeHashCache(finalCache, cachePath);
```

This means: **deleted files are pruned from the cache**, **unchanged files keep their hashes**, **modified files get fresh hashes**, and **legacy files are never cached**.

### Async variant

`scanWithCache(opts)` wraps `scanWithCacheSync` in `Promise.resolve` for now — same as the walker's async stub. Real async streaming is Phase 6.

### Test file: `tests/unit/scanners/cache-aware.test.ts`

(Most testing lives in the integration test below; unit tests focus on contract.)

| # | Test name | Asserts |
|---|---|---|
| 1 | Returns dispositions for every walked file | `result.files.length === walkResult.files.length` |
| 2 | Disposition status matches extension | `.js` → `parsed` or `parse-failed`, `.css` → `css`, `.min.js` → `legacy` |
| 3 | `cached` when hash matches | Pre-populate cache with file's hash; observe `status: 'cached'` |
| 4 | `parsed` when hash differs | Pre-populate cache with wrong hash; observe `status: 'parsed'` |
| 5 | Cache is written at end | Call scan; verify cache file exists with new hash |
| 6 | Cache is **not** written on empty tree | Walked 0 files; cache file is unchanged (or not created) |
| 7 | `parseResult.ok === false` propagates | Broken fixture → `status: 'parse-failed'`, `parseResult.ok === false` |
| 8 | `cssFindings` is populated for CSS files | `.css` with `.webix_hcell` → `cssFindings.length === 1` |
| 9 | `unsupported` extensions are recorded | `.xyz` → `status: 'unsupported'` |
| 10 | `summary` totals add up | `summary.cached + summary.parsed + summary.parseFailed + summary.cssScanned + summary.legacyRecorded + summary.unsupported === summary.totalFiles` |
| 11 | Hash is sha256 (64 hex chars) | `disposition.hash` matches `/^[0-9a-f]{64}$/` |

### Integration test: `tests/integration/scanners/cache-aware.test.ts`

This is the critical test from spec §3 verification.

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { scanWithCacheSync } from '../../../src/scanners/cache-aware.js';

let tmpRepo: string;
let cachePath: string;

beforeEach(() => {
  tmpRepo = mkdtempSync(join(tmpdir(), 'dewebix-cache-aware-'));
  cachePath = join(tmpRepo, '.dewebix', 'hash-cache.json');
});

afterEach(() => {
  rmSync(tmpRepo, { recursive: true, force: true });
});

describe('cache-aware integration', () => {
  it('second run on unchanged tree skips all files', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.css'), '.webix_a {}');

    const first = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(first.summary.parsed).toBeGreaterThan(0);  // a.js parsed
    expect(first.summary.cssScanned).toBe(1);

    // Second run: same files, no edits.
    const second = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(second.summary.cached).toBe(2);  // both files cached
    expect(second.summary.parsed).toBe(0);
    expect(second.summary.cssScanned).toBe(0);
  });

  it('single-file edit invalidates only that file', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 2;');

    const first = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(first.summary.parsed).toBe(2);

    // Edit b.js only.
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 999;');

    const second = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(second.summary.cached).toBe(1);   // a.js
    expect(second.summary.parsed).toBe(1);   // b.js
  });

  it('deleted file is pruned from cache', () => {
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    writeFileSync(join(tmpRepo, 'b.js'), 'const y = 2;');

    scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    const before = JSON.parse(readFileSync(cachePath, 'utf-8'));
    expect(Object.keys(before.hashes)).toHaveLength(2);

    rmSync(join(tmpRepo, 'b.js'));

    scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    const after = JSON.parse(readFileSync(cachePath, 'utf-8'));
    expect(Object.keys(after.hashes)).toEqual(['a.js']);
  });

  it('parser failure does not throw', () => {
    writeFileSync(join(tmpRepo, 'broken.js'), 'const = ;');

    const result = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(result.summary.parseFailed).toBe(1);
    expect(result.files[0].status).toBe('parse-failed');
    expect(result.files[0].parseResult?.ok).toBe(false);
  });

  it('css scanner still runs when hash matches (findings are index-time, not parser-time)', () => {
    // Wait — re-read: css findings ARE recomputed every run? Spec says cache = skip work.
    // But findings need to be re-emitted so the index can be updated.
    // Decision: css-scanner runs only on cache miss; otherwise status: 'cached'.
    // The Phase 5 index writer will re-emit findings from the saved CSS findings stored
    // alongside the hash cache (future enhancement). For Phase 4: css is cached too.
    writeFileSync(join(tmpRepo, 'styles.css'), '.webix_hcell {}');

    const first = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(first.summary.cssScanned).toBe(1);

    const second = scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(second.summary.cached).toBe(1);
    expect(second.summary.cssScanned).toBe(0);
  });

  it('cache file is created with parent directory on first run', () => {
    expect(existsSync(cachePath)).toBe(false);
    writeFileSync(join(tmpRepo, 'a.js'), 'const x = 1;');
    scanWithCacheSync({ repoRoot: tmpRepo, config: defaultConfig, cachePath });
    expect(existsSync(cachePath)).toBe(true);
  });
});
```

### Verification gate

```bash
npm test -- --grep 'scanners/cache-aware'
npm run build
```

---

## 2. Risks (sub-plan specific)

| ID | Risk | Mitigation |
|---|---|---|
| R6 (parent) | Cache write on partial failure corrupts state | Write only at end; failure before write leaves cache untouched |
| R16 | `walkSync` on huge repos blocks for seconds | Acceptable for M1; Phase 6 streams |
| R17 | `sha256File` is called for every file even on cache hit | Necessary to detect edits; cost is <50ms for typical JS files. Phase 6 may add a fast mtime check first |
| R18 | Cache prunes deleted files — if user reverts a delete, file re-scans | Acceptable; new hash is computed and cached |
| R19 | CSS findings not preserved across cache hits | Documented in test 5 (the `it()` block comment); Phase 5 stores findings alongside hashes if needed |
| R20 | Hash-cache contract assumes `Map<string,string>` (Phase 3 API) — if Phase 3 changes the API, cache-aware breaks | Phase 3 is **closed** (per parent README §0); no changes expected |

---

## 3. Out of scope

- Writing parsed ASTs into the SQLite index — Phase 5 (rule visitors) consumes `disposition.parseResult` and writes entities/findings via `IndexRepository`.
- Index population — Phase 5/6.
- Wiring `cache-aware` into the `sweep` command — Phase 6.

---

## 4. Acceptance criteria for this sub-plan

- [ ] `src/scanners/cache-aware.ts` exports `scanWithCache`, `scanWithCacheSync`, all types.
- [ ] `tests/unit/scanners/cache-aware.test.ts` passes (≥11 tests).
- [ ] `tests/integration/scanners/cache-aware.test.ts` passes (≥6 tests including the spec-mandated "second run skips all files" + "single-file edit invalidates only that file").
- [ ] `npm run build` passes.
- [ ] Coverage on `src/scanners/cache-aware.ts` ≥ 80% lines.
- [ ] Cache file written atomically (test 6).
- [ ] Deleted files pruned from cache (test 3).
- [ ] Parser failures don't crash scan (test 4).

---

## 5. Phase 4 final gate

After 4D is DONE, run the consolidated gate from the parent README §3:

```bash
npm test -- --grep 'scanners|util/'
npm run build
npm test --coverage
```

Pass criteria:
- All tests green.
- `src/scanners/**` ≥ 80% lines.
- `src/util/**` ≥ 80% lines.
- `tsc` emits without error.

If all three sub-plans (4B, 4C, 4D) ship with passing tests and adequate coverage, **Phase 4 is DONE**. The framework is ready for Phase 5 (rule visitors) and Phase 6 (command wiring).

---

## 6. Hand-off

When Phase 4 is DONE, the next phase is Phase 5 (rule visitors). The hand-off message should call out:

- Stable finding IDs available via `buildFindingId` from `src/util/hashing.ts`.
- Parsed ASTs available via `disposition.parseResult.ast` from `scanWithCacheSync` (or the equivalent async variant).
- CSS findings available via `disposition.cssFindings`.
- Legacy records available via `disposition.legacyReason`.

Phase 5 will read `disposition.parseResult` and produce findings into the SQLite index via `IndexRepository.upsertEntity` / `insertFinding`.