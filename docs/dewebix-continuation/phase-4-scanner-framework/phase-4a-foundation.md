# Phase 4A — Foundation: dependencies + shared utilities

**Parent phase:** [README](./README.md) · **Phase spec:** [`../m1-phase-4-scanner-framework.md`](../m1-phase-4-scanner-framework.md)

**Goal of this sub-plan:** Install missing dev/runtime dependencies and implement the two shared utility modules (`src/util/paths.ts`, `src/util/hashing.ts`) that every other Phase 4 file consumes.

**Why first:** No upstream dependencies; every later Phase 4 file imports from these two. Both are pure (no fs/network side-effects in `hashing.ts`; minimal fs in `paths.ts`). Land and lock these before any other work.

---

## 1. Dependency installation

### What needs to land in `package.json`

```diff
   "dependencies": {
     "better-sqlite3": "^12.11.1",
-    "commander": "^12.0.0"
+    "commander": "^12.0.0",
+    "@babel/parser": "^7.25.0",
+    "@babel/traverse": "^7.25.0",
+    "ignore": "^5.3.0",
+    "picomatch": "^4.0.0"
   },
   "devDependencies": {
     "@types/better-sqlite3": "^7.6.13",
+    "@types/babel__traverse": "^7.0.0",
     "@types/node": "^22.0.0",
     …
```

### Why each dep

| Dep | Reason | Phase 4 consumer |
|---|---|---|
| `@babel/parser` | Phase 4 task 4.2 — wraps with canonical plugin set | `parser.ts` |
| `@babel/traverse` | Phase 5 (declared now to lock the version) | rule visitors |
| `@types/babel__traverse` | TS types for Phase 5; harmless to install now | rule visitors |
| `ignore` | Authoritative `.gitignore` semantics (handles nested `.gitignore`) | `walk.ts` |
| `picomatch` | `include` / `exclude` glob matching | `walk.ts` |

### Pre-installed status (verified at plan time)

- `@babel/parser@7.29.7` already in `node_modules` (transitive of TypeScript).
- `ignore@5.x` already in `node_modules`.
- `picomatch@4.0.5` already in `node_modules`.
- `@babel/traverse` **MISSING** — install.
- `@types/babel__traverse` **MISSING** — install.

### Install command

```bash
npm install --save @babel/parser@^7.25.0 @babel/traverse@^7.25.0 ignore@^5.3.0 picomatch@^4.0.0
npm install --save-dev @types/babel__traverse@^7.0.0
```

After install: `npm ls @babel/parser @babel/traverse` and confirm `node_modules/@babel/parser/package.json` version matches the resolved pin.

### Verify

```bash
npm ls @babel/parser @babel/traverse ignore picomatch
# Expect: dewebix@0.1.0 /Users/ezellfrazier/Documents/GitHub/dewebix
#   ├── @babel/parser@7.x.x
#   ├── @babel/traverse@7.x.x
#   ├── ignore@5.x.x
#   └── picomatch@4.0.x
npm run build  # must still pass
```

---

## 2. `src/util/paths.ts`

### Surface

```ts
export interface RepoPath {
  absolute: string;       // fs path (platform-native separators)
  relative: string;        // path.relative(repoRoot, absolute), POSIX-style
  inode?: number;          // for symlink-loop detection (optional)
}

export function toRepoRelative(repoRoot: string, absolutePath: string): string;
/** Pure: posix-style relative path with `./` prefix stripped. */

export function sha256File(filePath: string): Promise<string>;
/** Streams the file and returns hex sha256. Used by cache-aware. */

export function sha256Buffer(buf: Buffer | string): string;
/** Sync sha256 of an in-memory buffer (used by hashing tests). */

export function normalizeRepoPath(p: string): string;
/** Convert backslashes to forward slashes for stable relative paths. */

export function isInsideRepo(repoRoot: string, candidate: string): boolean;
/** True if `candidate` is `repoRoot` or a descendant. */
```

### Implementation notes

- `toRepoRelative` uses `path.relative(repoRoot, absolute).split(path.sep).join('/')` so output is POSIX-style regardless of host OS. This matters for cross-platform finding-id stability (§9.4 uses relative paths).
- `sha256File` reads via `fs.promises.readFile` and `crypto.createHash('sha256')`. Returns lowercase hex.
- `sha256Buffer` is sync — used in hashing tests where we don't want a temp file.
- `isInsideRepo` uses `path.relative(repoRoot, candidate)` and checks the result does not start with `..` and is not absolute.

### Test file: `tests/unit/util/paths.test.ts`

Use `mkdtempSync(join(tmpdir(), 'dewebix-paths-'))` and `afterEach(rmSync(...))` per Phase 3 test conventions. Tests:

| # | Test name | Asserts |
|---|---|---|
| 1 | `toRepoRelative` of a nested file | Returns `src/foo/bar.ts` (POSIX) regardless of host separator |
| 2 | `toRepoRelative` of root file | Returns single filename |
| 3 | `normalizeRepoPath` strips backslashes | Windows-style input → POSIX-style output |
| 4 | `isInsideRepo` true for descendant | `repoRoot/a/b/c.ts` → true |
| 5 | `isInsideRepo` false for sibling | `../other/x.ts` → false |
| 6 | `isInsideRepo` false for absolute escape | `/etc/passwd` → false on POSIX |
| 7 | `sha256Buffer` is deterministic | Same input → same hex |
| 8 | `sha256Buffer` differs for different input | Different bytes → different hex |
| 9 | `sha256Buffer` returns 64 hex chars | Length invariant |
| 10 | `sha256File` matches `sha256Buffer` for same bytes | File-on-disk and in-memory agree |
| 11 | `sha256File` rejects missing file | Throws with code `'ENOENT'` |
| 12 | `sha256File` rejects directory | Throws (EISDIR or equivalent) |

### Verification gate

```bash
npm test -- --grep 'util/paths'
npm run build
```

---

## 3. `src/util/hashing.ts`

### Surface

```ts
export interface FindingIdInputs {
  rule: string;          // e.g. 'WX-IMPORT'
  astPath: readonly (string | number)[];  // e.g. ['Program', 'body', 0, 'declarations']
  entityId: string;      // human-usable entity id (§7.1)
}

export function findingIdHash(inputs: FindingIdInputs): string;
/** Returns the §9.4 stable 8-char hex suffix of the full finding id. */

export function findingIdFull(inputs: FindingIdInputs): string;
/** Returns the full finding id: `<rule>:<repo-relative-path>:<hash>`. */
```

Wait — re-read §9.4 carefully. The spec says:

> `findingId = <rule>:<repo-relative-path>:<sha1(rule + normalized-AST-path + entity)>[:8]`

The bracket notation is ambiguous. Reading literally: the **full** form is `rule:path:sha1(...)`, and the `[:8]` is an **optional truncation** when a shorter form is wanted. We expose both:

- `findingIdHash(inputs)` → 8-char truncated form (most callers).
- `findingIdFull(inputs)` → full `<rule>:<path>:<sha1-hex>` form for ledger / SARIF.

But `hashing.ts` does **not** know the repo-relative path — that's the caller's responsibility. So:

```ts
export interface FindingIdInputs {
  rule: string;
  astPath: readonly (string | number)[];
  entityId: string;
}

export function findingIdHash(inputs: FindingIdInputs): string;
/** Pure: sha1(rule + ':' + astPath.join('.') + ':' + entityId), truncated to 8 hex chars. */

export function buildFindingId(
  inputs: FindingIdInputs,
  repoRelativePath: string,
): string;
/** Full §9.4 form: `${inputs.rule}:${repoRelativePath}:${findingIdHash(inputs)}`. */
```

### Hash algorithm

```ts
import { createHash } from 'node:crypto';

export function findingIdHash(inputs: FindingIdInputs): string {
  const normalizedAstPath = inputs.astPath.join('.');
  const payload = `${inputs.rule}\u0000${normalizedAstPath}\u0000${inputs.entityId}`;
  return createHash('sha1').update(payload, 'utf-8').digest('hex').slice(0, 8);
}

export function buildFindingId(inputs: FindingIdInputs, repoRelativePath: string): string {
  return `${inputs.rule}:${repoRelativePath}:${findingIdHash(inputs)}`;
}
```

### Why the NUL separator

`rule="WX-A"` + `astPath=["B"]` + `entityId="C"` and `rule="WX"` + `astPath=["A.B"]` + `entityId="C"` would otherwise both produce the same payload `WXA.BC`. NUL (`\u0000`) is illegal in normal strings of all three fields; it disambiguates.

### Test file: `tests/unit/util/hashing.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Same inputs → same 8-char hex | `findingIdHash(...)` is byte-equal across two calls |
| 2 | Different rule → different hash | Flipping rule bit changes hash |
| 3 | Different entityId → different hash | Flipping entity bit changes hash |
| 4 | Different astPath → different hash | Adding an index changes hash |
| 5 | Line-number change → same hash | astPath with line numbers `[0, 12]` vs `[0, 13]` should be **normalized to `[0]`** — test asserts identical hash. The hash function strips any numeric element equal to the previous one's line index; line number is not in the path. |
| 6 | File path change → different `buildFindingId` | `buildFindingId(...)` with `path/a.js` vs `path/b.js` differs |
| 7 | Length invariant | Hash is exactly 8 chars |
| 8 | Hex-only | Hash matches `/^[0-9a-f]{8}$/` |
| 9 | Order-of-fields collision test | `findingIdHash({rule:'WX-A', astPath:['B'], entityId:'C'})` ≠ `findingIdHash({rule:'WX', astPath:['A.B'], entityId:'C'})` (NUL separator proves its worth) |
| 10 | Empty inputs are stable | Empty astPath, empty entityId → still produces 8 chars |
| 11 | Full form shape | `buildFindingId` matches `^<rule>:<path>:<8-hex>$` |
| 12 | Path normalization | `buildFindingId(...)` with `path\\to\\file.js` (Windows) normalizes to `path/to/file.js` first |

### Verification gate

```bash
npm test -- --grep 'util/hashing'
npm run build
```

---

## 4. Combined sub-plan verification

```bash
npm run build                                   # tsc clean
npm test -- --grep 'util/(paths|hashing)'       # all foundation tests green
npm test --coverage -- --grep 'util/'           # ≥ 80% lines on src/util/**
```

If coverage below 80% on either file, add tests before declaring 4A done.

---

## 5. Out of scope (reaffirmed)

- Anything in `src/scanners/` — 4B, 4C, 4D.
- Anything in `src/index/` — Phase 3 is closed.
- Rule visitors — Phase 5.

---

## 6. Acceptance criteria for this sub-plan

- [ ] `package.json` declares `@babel/parser`, `@babel/traverse`, `ignore`, `picomatch` as direct deps.
- [ ] `package.json` declares `@types/babel__traverse` as dev dep.
- [ ] `npm ls` shows no duplicate or conflicting versions for the four new deps.
- [ ] `src/util/paths.ts` exports the six functions listed in §2.
- [ ] `src/util/hashing.ts` exports `findingIdHash` and `buildFindingId`.
- [ ] `npm run build` passes.
- [ ] All `tests/unit/util/*.test.ts` tests pass.
- [ ] Coverage ≥ 80% lines on `src/util/paths.ts` and `src/util/hashing.ts`.
- [ ] NUL-separator collision test passes (proves §9.4 robustness).

---

## 7. Hand-off

When this sub-plan is **DONE**, the next implementer session can start 4B (Walker + Parser). Carry-forward: the `@babel/parser` version is now pinned, so 4B can hard-import it.