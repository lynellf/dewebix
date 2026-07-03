# Phase 4B — File Walker + Parser Abstraction

**Parent phase:** [README](./README.md) · **Phase spec:** [`../m1-phase-4-scanner-framework.md`](../m1-phase-4-scanner-framework.md) §1 task 4.1 + 4.2

**Goal of this sub-plan:** Implement `src/scanners/walk.ts` (file walker honoring `.gitignore`, `include`/`exclude`, symlink-loop-safe) and `src/scanners/parser.ts` + `parser-options.ts` (the `@babel/parser` wrapper with the canonical plugin set).

**Why before 4C:** The walker is the entry point that every later phase consumes. The parser is the work the worker pool dispatches — designing the pool before the parser exists is guesswork.

---

## 1. `src/scanners/parser-options.ts`

### Surface

```ts
import type { ParserOptions } from '@babel/parser';

/** Canonical plugin set per spec §16. Pinned; do not auto-detect. */
export const BABEL_PARSER_OPTIONS: ParserOptions = Object.freeze({
  sourceType: 'unambiguous',
  allowImportExportEverywhere: false,
  allowReturnOutsideFunction: false,
  allowAwaitOutsideFunction: false,
  plugins: [
    'jsx',
    'typescript',
    'classProperties',
    ['decorators', { decoratorsBeforeExport: false }], // legacy-style
    'dynamicImport',
    'optionalChaining',
    'nullishCoalescingOperator',
    'objectRestSpread',
    'asyncGenerators',
  ],
  errorRecovery: true, // never throw on first error — collect and report
});
```

### Notes

- `sourceType: 'unambiguous'` lets the parser infer script vs. module per file. Safer than `'module'` for legacy code; matches §6.1 rule WX-IMPORT which has to handle both.
- `errorRecovery: true` is critical — Phase 4 must not crash on broken files. Errors are collected and the file is handed off to `legacy-scanner.ts`.
- The plugin list is **frozen** to make accidental mutation a TS error at compile time.
- **Maintainer note — decorators plugin rename (NIT 3 from plan-reviewer-a, minor):** the spec writes `'decorators-legacy'`, but `@babel/parser` 7.x renamed the plugin to `'decorators'` and moved the legacy-mode flag into the options object as `decoratorsBeforeExport`. The encoding `['decorators', { decoratorsBeforeExport: false }]` is the semantically equivalent form: it keeps the old (pre-TC39 stage 3) decorator semantics, which is what the spec's `decorators-legacy` label was requesting. **Do not "fix" this back to the literal string `'decorators-legacy'`** — `@babel/parser` will throw `Unknown plugin: decorators-legacy`. If future maintainers need stage-3 decorators, they should swap to `'decorators'` (with `decoratorsBeforeExport: true`) or `'decorators-2'` — but that's a spec decision, not a refactor.

### Test file: `tests/unit/scanners/parser-options.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Plugin list is frozen | `Object.isFrozen(BABEL_PARSER_OPTIONS)` is true |
| 2 | Plugin list contains required plugins | Every spec §16 plugin present (`jsx`, `typescript`, `classProperties`, `decorators`, `dynamicImport`, `optionalChaining`, `nullishCoalescingOperator`, `objectRestSpread`, `asyncGenerators`) |
| 3 | `errorRecovery` is enabled | Parser does not throw on `const = ;` |

---

## 2. `src/scanners/parser.ts`

### Surface

```ts
import type { File as BabelAST } from '@babel/types';

export type ParseSuccess = {
  ok: true;
  ast: BabelAST;
  loc: { start: number; end: number }; // byte offsets in source
};

export type ParseFailure = {
  ok: false;
  errors: Array<{ code: string; message: string; line: number; column: number }>;
};

export type ParseResult = ParseSuccess | ParseFailure;

/** Parse a JS/TS/JSX/TSX file's source text. */
export function parseSource(source: string, ext: string): ParseResult;

/** Convenience: read the file at `filePath` and parse. */
export function parseFile(filePath: string): Promise<ParseResult>;
```

### Dispatch table

| Extension(s) | Parser plugin emphasis |
|---|---|
| `.js`, `.mjs`, `.cjs` | jsx OFF, typescript OFF |
| `.jsx` | jsx ON |
| `.ts` | typescript ON |
| `.tsx` | typescript ON, jsx ON |

This is layered on top of `BABEL_PARSER_OPTIONS` — `parseSource` clones the frozen options and toggles plugins per ext. `.jsx` and `.tsx` are inferred from ext; the canonical options include `jsx` and `typescript` already, but for plain `.js` we strip them.

### Implementation notes

- Use `parser.parse(source, options)`. With `errorRecovery: true`, `result.errors` is an array of error objects (never thrown).
- `parseFile` uses `fs.promises.readFile(filePath, 'utf-8')` and dispatches on `path.extname(filePath).toLowerCase()`.
- `loc.start` / `loc.end` are byte offsets derived from the AST's first/last node locations if present; otherwise `0` and `source.length`.

### Test file: `tests/unit/scanners/parser.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Parses valid `.js` | `parseSource("const x = 1;", ".js")` returns `ok: true` with AST |
| 2 | Parses valid `.jsx` | JSX expression parses |
| 3 | Parses valid `.ts` | TS type annotation parses |
| 4 | Parses valid `.tsx` | TS + JSX combined parses |
| 5 | Fails gracefully on broken source | `parseSource("const = ;", ".js")` returns `ok: false` with non-empty `errors` |
| 6 | Does not throw on bad input | Promise resolves (does not reject) |
| 7 | Plugin-driven: optional chaining in `.ts` | `a?.b` parses without error |
| 8 | Plugin-driven: nullish coalescing | `a ?? b` parses |
| 9 | `parseFile` reads and parses | File fixture with valid JS returns `ok: true` |
| 10 | `parseFile` ENOENT | Throws an error (or returns rejection) on missing file |
| 11 | `parseFile` reads `.min.js` but flags as broken | The M1 spec's `legacy/old.min.js` fixture returns `ok: false` with non-empty `errors` |
| 12 | `loc` is sensible | `loc.start >= 0 && loc.end <= source.length` |

### Fixtures needed (carry forward to Phase 7)

```
tests/fixtures/corpus/scanner/
  valid.js       — `export const a = 1;`
  valid.jsx      — `export const C = () => <div />;`
  valid.ts       — `const a: number = 1;`
  valid.tsx      — `const C = (p: {x:number}) => <div>{p.x}</div>;`
  broken.js      — `const = ;`
  legacy/
    old.min.js   — `var Webix=function(){var a=[];a.push(...);...` (intentionally minified garbage)
```

Phase 7 builds these. Phase 4B tests can use inline strings for cases 1–8, 11 and rely on file-based fixtures only for cases 9–10, 12.

### Verification gate

```bash
npm test -- --grep 'scanners/parser'
npm run build
```

---

## 3. `src/scanners/walk.ts`

### Surface

```ts
import type { DewebixConfig } from '../config/schema.js';
import type { RepoPath } from '../util/paths.js';

export interface WalkOptions {
  repoRoot: string;
  config: Pick<DewebixConfig, 'roots' | 'include' | 'exclude'>;
  /** Optional: override symlink handling. Default: follow symlinks, track inodes to break loops. */
  followSymlinks?: boolean;
}

export interface WalkResult {
  files: RepoPath[];        // sorted, deterministic
  skipped: Array<{ absolute: string; relative: string; reason: string }>;
  /** Stats for telemetry. */
  stats: {
    visitedDirs: number;
    visitedFiles: number;
    gitignoredExcluded: number;
    globExcluded: number;
    symlinkLoopDetected: number;
  };
}

export async function walk(opts: WalkOptions): Promise<WalkResult>;

/** Synchronous variant for tests; not exported from public API. */
export function walkSync(opts: WalkOptions): WalkResult;
```

### Algorithm

```
walkSync(opts):
  1. Initialize ignore instance from opts.repoRoot/.gitignore (and any nested .gitignore files via ignore's API).
  2. Initialize picomatch matchers for include and exclude.
  3. Initialize visitedInodes = new Set<number>().
  4. Initialize result = { files: [], skipped: [], stats: zeroed }.
  5. For each root in opts.config.roots:
       rootAbs = path.resolve(opts.repoRoot, root)
       if !exists: skip with reason 'root-missing', continue
       if isDirectory:
         recurse(rootAbs)
       else if isFile:
         processFile(rootAbs)
  6. Sort result.files by relative path (lexicographic).
  7. Return result.

recurse(dirAbs):
  stats.visitedDirs += 1
  // Symlink-loop guard
  if followSymlinks !== false:
    real = realpathSync(dirAbs)
    stat = statSync(real)
    if visitedInodes.has(stat.ino): 
      stats.symlinkLoopDetected += 1
      return
    visitedInodes.add(stat.ino)
  for each entry in readdirSync(dirAbs, { withFileTypes: true }):
    childAbs = path.join(dirAbs, entry.name)
    childRel = toRepoRelative(opts.repoRoot, childAbs)
    if entry.isDirectory():
      if entry.name === '.git' || entry.name === 'node_modules':
        // Always exclude .git and node_modules regardless of include
        stats.globExcluded += 1
        continue
      if ignore.ignores(childRel + '/'):
        stats.gitignoredExcluded += 1
        continue
      recurse(childAbs)
    else if entry.isFile():
      processFile(childAbs)

processFile(fileAbs):
  fileRel = toRepoRelative(opts.repoRoot, fileAbs)
  if ignore.ignores(fileRel):
    stats.gitignoredExcluded += 1
    return
  // picomatch exclude first
  if matchesAny(fileRel, exclude):
    stats.globExcluded += 1
    return
  // then picomatch include
  if !matchesAny(fileRel, include):
    stats.globExcluded += 1
    return
  // Stat for inode (optional)
  let inode: number | undefined
  try:
    stat = statSync(fileAbs)
    inode = stat.ino
  catch:
    pass
  result.files.push({ absolute: fileAbs, relative: fileRel, inode })
  stats.visitedFiles += 1
```

### Key invariants

- `.git/` is **always** excluded, even if `include` would match it.
- `node_modules/` is **always** excluded by default; user can override via `include` glob, but the spec's `defaultConfig.exclude` already lists `**/node_modules/**`.
- `ignore.ignores(path)` accepts a repo-relative path with `/` separators. Must convert via `normalizeRepoPath` before calling.
- Picomatch's `matcher = picomatch(pattern)` returns a function `matcher(path) → boolean`. Cache the matcher arrays once per `walk` call.
- Result is sorted **after** collection so walk order is irrelevant for determinism.

### Test file: `tests/unit/scanners/walk.test.ts`

| # | Test name | Asserts |
|---|---|---|
| 1 | Returns empty list for empty tree | tmpdir with no files → `{ files: [], skipped: [] }` |
| 2 | Walks all files in flat tree | 3 files at root → all 3 in `result.files` |
| 3 | Walks nested files | `a/b/c.ts` is included |
| 4 | Honors `include` glob | `config.include = ['src/**/*.js']` excludes `src/foo.ts` |
| 5 | Honors `exclude` glob | `config.exclude = ['**/*.test.*']` excludes test files |
| 6 | Honors `.gitignore` at root | `node_modules/foo.js` with `.gitignore: node_modules/` is excluded |
| 7 | Honors nested `.gitignore` | `src/sub/.gitignore: build/` excludes `src/sub/build/out.js` |
| 8 | Always excludes `.git/` | Even with `include: ['**/*']`, `.git/HEAD` is excluded |
| 9 | Symlink loop terminates | Create `dir/a` symlink to `dir`; walk completes; `stats.symlinkLoopDetected >= 1` |
| 10 | Deterministic order | Two consecutive walks produce identical `files.map(f => f.relative)` |
| 11 | Returns absolute + relative pairs | Each `files[i]` has both fields populated and `path.isAbsolute(absolute)` is true |
| 12 | Reports missing root | Non-existent `roots` entry recorded in `skipped` with reason `'root-missing'` |
| 13 | Excludes directories with `.gitignore` | A whole directory tree is skipped when `.gitignore` matches it |

### Integration test: `tests/integration/scanners/walk.test.ts`

The committed fixture scenario from spec §3 verification:

```
mkdtempSync → tmpRepo
  writeFileSync('a.js', '')
  writeFileSync('b.tsx', '')
  writeFileSync('c.css', '')
  writeFileSync('d.min.js', '')
  writeFileSync('e.scss', '')
  writeFileSync('.gitignore', 'node_modules/')
  mkdirSync('node_modules'); writeFileSync('node_modules/x.js', '')
walk({ repoRoot: tmpRepo, config: defaults })
expect: result.files includes a.js, b.tsx, c.css, e.scss
expect: result.files does NOT include d.min.js (excluded by defaultConfig.exclude '**/*.min.js')
expect: result.files does NOT include node_modules/x.js (gitignored)
```

### Verification gate

```bash
npm test -- --grep 'scanners/walk'
npm run build
```

---

## 4. Risks (sub-plan specific)

| ID | Risk | Mitigation |
|---|---|---|
| R4 (parent) | Symlink-loop infinite recursion | `visitedInodes` set; test asserts termination in <1s |
| R5 (parent) | Picomatch + ignore ordering | Run ignore first; documented in `walk.ts` JSDoc |
| R8 (parent) | Cross-platform path output | `toRepoRelative` uses POSIX-style; tests use `path.posix.join` for expectations |
| R11 | `ignore` package is sync; `walk` has `walkSync` and `walk`. The async variant just wraps `walkSync` in `Promise.resolve` for Phase 4 (no streaming I/O yet). | Document in JSDoc that async is a stub for Phase 6 streaming. |
| R12 | `readdirSync` returns entries in OS order; we sort at the end so this doesn't matter | Sort after collection |

---

## 5. Out of scope

- Async streaming I/O — Phase 6.
- Follow-symlinks toggle UI — config-schema-level toggle is M2.
- Filter by extension (`.min.js` is excluded by config glob, not by walker).
- File-size pre-filter for `d.min.js`-like garbage — walker doesn't read content.

---

## 6. Acceptance criteria for this sub-plan

- [ ] `src/scanners/parser-options.ts` exports frozen `BABEL_PARSER_OPTIONS` with all §16 plugins.
- [ ] `src/scanners/parser.ts` exports `parseSource` and `parseFile` returning `ParseResult`.
- [ ] `src/scanners/walk.ts` exports `walk`, `walkSync`, `WalkOptions`, `WalkResult`.
- [ ] All `tests/unit/scanners/{parser,walk}.test.ts` tests pass.
- [ ] `tests/integration/scanners/walk.test.ts` passes the committed-fixture scenario.
- [ ] `npm run build` passes.
- [ ] Coverage on `src/scanners/{walk,parser,parser-options}.ts` ≥ 80% lines.
- [ ] Symlink-loop test completes in <1s with `stats.symlinkLoopDetected >= 1`.

---

## 7. Hand-off

After 4B is DONE, 4C can begin in parallel-safe fashion (different files; same test directory). The walker test fixtures from 4B's integration test can be reused by 4D's cache-aware integration test.