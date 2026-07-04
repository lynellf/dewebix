# Phase 4 — CodemodContext + Refactor Wiring

## Goal

Introduce `CodemodContext` as the single read-surface for codemods. Wire `src/commands/refactor.ts` to instantiate it. Thread it through the existing codemod functions via an optional first argument — **back-compat preserved** so existing tests stay green. The `refactor wrapper` L-gate now reads real classifications; the `refactor scaffold` MIGRATION doc is dossier-sourced.

## Scope

In:
- `src/codemods/context.ts`
- `src/codemods/run.ts` accepts a `ctx` in `RunOptions`
- Existing codemods gain optional `ctx` first arg: `scaffold.ts`, `ids.ts`, `proxy.ts`, `template.ts`, `wrapper.ts`, all 5 helpers
- `src/commands/refactor.ts` builds the context and threads it
- `tests/unit/codemods/context.test.ts`
- `tests/integration/codemods-context.test.ts`

Out:
- M5 stretch (Phase 5)
- new codemod features (e.g., transform body embedded in proxy output is already in Phase 3)

## Files to create

```
src/codemods/context.ts
tests/unit/codemods/context.test.ts
tests/integration/codemods-context.test.ts
```

## Files to modify

```
src/codemods/run.ts                  # RunOptions gains ctx
src/codemods/scaffold.ts             # generateScaffoldFiles({ctx?, entityId, outDir?})
src/codemods/ids.ts                  # processIds({ctx?, ...})
src/codemods/proxy.ts                # generateProxyModule({ctx?, ...})
src/codemods/template.ts             # processTemplates({ctx?, ...})
src/codemods/wrapper.ts             # refactorWrapper({ctx?, ...}, finding?)
src/codemods/helpers/annotate-webix-usage.ts
src/codemods/helpers/extract-data-fetch.ts
src/codemods/helpers/extract-event-handlers.ts
src/codemods/helpers/remove-dead-webix-imports.ts
src/codemods/helpers/experimental-layout-skeleton.ts
src/commands/refactor.ts             # builds CodemodContext once per invocation
tests/unit/codemods/scaffold.test.ts    # add ctx-driven cases (existing ones still pass)
tests/unit/codemods/wrapper.test.ts     # add ctx-driven cases
tests/unit/codemods/template.test.ts    # if exists; otherwise create
```

## CodemodContext

```ts
// src/codemods/context.ts
import type Database from 'better-sqlite3';
import type { EntityDossier } from '../analyzers/dossiers.js';
import type { WrapperClassification } from '../analyzers/wrappers.js';
import type { ProxyEndpointTable } from '../analyzers/proxies.js';

export class CodemodContext {
  constructor(
    private readonly db: Database.Database,
    private readonly repoRoot: string,
    public readonly verbose: boolean = false,
  ) {}

  /** Resolve entity to its full §8.1 dossier; null if unknown. */
  getDossier(entityId: string): EntityDossier | null { /* … */ }

  /**
   * Get L-classification for a wrapper entity; null if not a wrapper.
   * The returned `WrapperClassification.level` is typed `ClassifierLevel`
   * (analyzer-side name; see Phase 2 §L-classification rules). The codemod
   * layer's existing `WrapperLevel` is structurally identical, so callers
   * convert via direct assignment at the boundary
   * (`const level: WrapperLevel = cls.level;`).
   */
  getWrapperLevel(entityId: string): WrapperClassification | null { /* … */ }

  /** Get endpoint table for a proxy; null if unknown. */
  getProxyTable(proxyName: string): ProxyEndpointTable | null { /* … */ }

  /** Transitive blast-radius (entity IDs that break on change). */
  getBlastRadius(entityId: string, depth = 3): string[] { /* … */ }

  /** All entities defined in a single file. */
  getEntitiesForFile(repoRelPath: string): string[] { /* … */ }

  /** All findings for a file, optionally filtered by rule. */
  getFindingsForFile(repoRelPath: string, ruleId?: string): Array<{ rule: string; findingId: string; entityId: string | null; snippet: string }> { /* … */ }

  /** All findings for a rule across the corpus. */
  getFindingsForRule(ruleId: string): Array<{ fileId: number; entityId: number | null; findingId: string; dataJson: string }> { /* … */ }

  /** Repo root for output paths. */
  repoPath(): string { return this.repoRoot; }
}
```

**Default-context shim.** Existing callers (tests, old CLI invocations) get a no-op default. Two strategies; pick the simpler:

```ts
// Strategy A: optional ctx everywhere
export async function scaffoldCodemod(
  opts: ScaffoldOptions,
  ctx?: CodemodContext,
  dryRun = true,
): Promise<FileChange[]> { /* … */ }
```

Strategy A is preferred; the optional `ctx` parameter is the only signature change.

## Refactor command changes

```ts
// src/commands/refactor.ts
import { openStore } from '../index/store.js';
import { CodemodContext } from '../codemods/context.js';

async function withContext<T>(opts: { ctx?: CodemodContext }, fn: (ctx: CodemodContext) => Promise<T>): Promise<T> {
  if (opts.ctx) return fn(opts.ctx);
  const db = openStore(/* path resolution */);
  const ctx = new CodemodContext(db, process.cwd(), process.env['DEWEBIX_VERBOSE'] === '1');
  try { return await fn(ctx); } finally { db.close(); }
}

// Then each subcommand wraps its body in withContext.
```

## Codemod behavior changes

| Codemod | When `ctx` present | When absent (today) |
|---|---|---|
| `scaffold` | Emit `<name>.MIGRATION.md` populated from `ctx.getDossier(id).events` + `dataLinks`. Emit TODO markers with `WX-XXX:hash` referencing the dossier's finding IDs. | Generic stub TODOs (current behavior). |
| `proxy` | When `endpoints` arg missing, derive via `ctx.getProxyTable(name)`. | Throw / require `--endpoints` (current behavior). |
| `template` | Mark unmappable handlers with `// DEWEBIX-TODO[WX-EVENT-HANDLER:<finding-id>]`. | Generic TODO marker. |
| `wrapper` | When `--level` missing, derive via `ctx.getWrapperLevel(id)`. Reject L2/L3 without `--force` using real blast-radius. | Use provided `--level`. |
| `ids` | When a `$$("x")` site has `WX-ID-DEF` evidence pointing to a wrapper, leave a TODO instead of rewriting. | Always rewrite literal ids. |
| Helpers | Pass-through; no behavioral change. | Pass-through. |

## Back-compat strategy

Each codemod function signature adds `ctx?: CodemodContext` as the LAST parameter (after existing required args). Where the function already takes an `options` object, the field `ctx?` is added to the options object.

`tests/unit/codemods/{scaffold,wrapper}.test.ts` — add a few new lines per file that build a minimal CodemodContext (in-memory DB) and assert the codemod reads from it. Existing tests continue to call the function with no ctx.

## Test plan

```ts
// tests/unit/codemods/context.test.ts
- getDossier returns null for unknown entity
- getDossier returns valid dossier after seeding DB
- getWrapperLevel returns L2 from registry-leaky fixture + sibling $$('orders')
- getProxyTable returns table with verbatim transformBody
- getBlastRadius returns transitive closure (depth=2)

// tests/integration/codemods-context.test.ts
- sweep corpus → codemods consume context → emitted migration doc has events
- refactor wrapper without --force refuses on L2
- refactor wrapper with --force prints blast-radius summary first
- refactor proxy --endpoints from analyze.proxies round-trips
```

## Verification

```bash
npm test -- --grep codemods
npm test -- --grep codemods-context
npm test                                # full regression
```

## Acceptance criteria

- [ ] `CodemodContext` exposed; methods documented; codemods accept it optionally.
- [ ] `refactor wrapper <entity>` without `--level` derives level from context; refuses on L2/L3 without `--force`; prints blast radius with `--force`.
- [ ] `refactor proxy <name>` without `--endpoints` looks up via context.
- [ ] `refactor scaffold` migration doc reflects dossier events.
- [ ] Existing tests still pass without ctx argument.
- [ ] `npm test` green.

## Commit guidance

```
feat(codemods): CodemodContext with dossier / wrappers / proxies / blast-radius methods
feat(codemods): wrap-derive-level from context (no-op when ctx absent)
feat(codemods): scaffold migrates dossier events into MIGRATION.md
feat(codemods): proxy derives endpoints from context when --endpoints absent
feat(refactor): thread CodemodContext through every subcommand
```
