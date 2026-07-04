# Phase 5 — M5 Stretch Readiness (Sweep, Watch, Parity, Jet, Layout-Skeleton, Help-JSON)

## Goal

Wire M5 stretch tools (already partially present) to consume the same index surface that the rule visitors and M2 analyzers populate. Add `dewebix sweep` (sync minimal) so the index actually has data to read. Avoid divergent regex-based paths where a `CodemodContext` (or simpler `analyze*` query) exists.

## Scope

In:
- `src/commands/sweep.ts` (new, sync walker → parse → visitors → DB write)
- `src/commands/watch.ts` reuses sweep pipeline
- `src/commands/parity.ts` index-aware with regex fallback
- `src/analyzers/jet.ts` index-aware wrapper around existing regex
- `src/codemods/helpers/experimental-layout-skeleton.ts` reads `WX-LAYOUT` for concrete children
- `src/report/help-json.ts` includes new command schemas
- `src/bin/dewebix.ts` registers the new `sweep` command (replacing the stub)

Out:
- New M5 commands beyond the spec list
- Async streaming walker (M6 work)
- Worker pool integration (M6 work)

## Files to create

```
src/commands/sweep.ts
tests/integration/sweep-end-to-end.test.ts
tests/integration/watch-snapshot.test.ts
tests/integration/parity-index-aware.test.ts
```

## Files to modify

```
src/commands/watch.ts             # run sweep pipeline on change
src/commands/parity.ts            # index-aware with regex fallback
src/analyzers/jet.ts              # index-aware wrapper
src/codemods/helpers/experimental-layout-skeleton.ts  # read WX-LAYOUT
src/report/help-json.ts           # add new schemas
src/bin/dewebix.ts                # register sweep
src/scanners/cache-aware.ts       # add findings-write stage after parse
```

## Sweep pipeline

```ts
// src/commands/sweep.ts
import { loadConfig } from '../config/loader.js';
import { openStore } from '../index/store.js';
import { scanWithCacheSync } from '../scanners/cache-aware.js';
import { runVisitors } from '../rules/registry.js';
import { ... } from './stages.js';

export function runSweep(cwd: string, opts: { incremental?: boolean; verbose?: boolean }): SweepSummary {
  const config = loadConfig(cwd);
  const db = openStore(path.join(cwd, '.dewebix', 'index.db'));

  try {
    // 1. walk + cache-aware parse (existing).
    const scan = scanWithCacheSync({ repoRoot: cwd, config });

    // 2. for each parsed file, run visitors; stage writes.
    for (const d of scan.files) {
      if (d.status !== 'parsed' || !d.parseResult) continue;

      // Resolve fileId; insert file row if missing.
      const fileId = upsertFile(db, d);

      // Run visitors.
      const source = readFileSync(d.file.absolute, 'utf-8');
      const visitorCtx: VisitorContext = {
        repoRelPath: d.file.relative,
        entityId: `file:${d.file.relative}`,
      };
      const findings = runVisitors(visitorCtx, d.parseResult, source);

      // Persist findings.
      for (const f of findings) {
        db.prepare(`INSERT OR REPLACE INTO findings (...) VALUES (...)`).run({
          ...f,
          file_id: fileId,
          finding_id: f.findingId,
        });
      }
    }

    return summary;
  } finally {
    db.close();
  }
}
```

Findings carry `file_id` and rely on entities being inserted first. Phase 5 ships this as **additive**: existing tests using `cache-aware` directly remain green.

## Watch pipeline

`src/commands/watch.ts` currently emits a placeholder JSON; in Phase 5 it:

1. On startup: `runSweep(cwd, { incremental: true })`.
2. On file change (existing debounced handler): `runSweep(cwd, { incremental: true })`.
3. Emit `event: 'sweep-complete'` with summary on stdout.

## Parity stubs

`src/commands/parity.ts`:

1. If `--root` index exists (heuristic: `.dewebix/index.db` exists), open it and read `entities` table for `kind IN ('view','widget_id')` and `name` field.
2. Map each name to a stub; emit Playwright files (current behavior).
3. Else fall back to current regex scanner.

```ts
// src/commands/parity.ts (sketch)
export function collectStubs(rootDir: string, db?: Database.Database): ParityStub[] {
  if (db) {
    const rows = db.prepare(`SELECT name, file_id, span_start FROM entities WHERE kind IN ('view','widget_id')`).all();
    return rows.map(r => ({ testName: `widget-${r.name}`, id: r.name, ... }));
  }
  return scanForIdsAndLabels(rootDir);
}
```

## Jet analyzer

`src/analyzers/jet.ts` keeps its current regex output for backward compatibility. Phase 5 adds an `analyze jet` wrapper that:

1. If index has `entities WHERE kind='jet_view'`, build the result from rows + their findings rather than re-walking.
2. Else fall back to current regex.

## Experimental layout skeleton

`experimental-layout-skeleton.ts`:

1. When `ctx` is provided, query `WX-LAYOUT` findings for the source file; reconstruct rows/cols as concrete JSX children.
2. Else fall back to the single `Box` `<div>` it currently emits.

## Help-JSON

`src/report/help-json.ts` already produces a JSON for the existing commands. Phase 5 enumerates the new commands:

- `sweep`
- `analyze wrappers`
- `analyze component`
- `analyze proxies`
- `analyze jet` (extended)
- `refactor scaffold`
- `refactor wrapper`
- `refactor proxy`
- (and contextual schemas — they have stable `args`/`options` shapes)

## Test plan

```ts
// tests/integration/sweep-end-to-end.test.ts
- sweep on small corpus populates findings
- second sweep is a no-op (all cached)
- findings have stable IDs across runs (run 1 → wipe db → run 1')

// tests/integration/watch-snapshot.test.ts
- file change triggers sweep; index updates

// tests/integration/parity-index-aware.test.ts
- parity with index emits stubs from entities table
- parity without index falls back to regex (no regression)
```

## Verification

```bash
npm test -- --grep sweep-end-to-end
npm test -- --grep watch-snapshot
npm test -- --grep parity
npm test -- --grep analyze-jet
npm test                              # full regression
```

Manual smoke:
1. `dewebix sweep` populates `.dewebix/index.db`.
2. `dewebix analyze wrappers` reads L-classifications from DB.
3. `dewebix watch` runs `sweep --incremental` on file change.
4. `dewebix parity --emit-stubs` reads `entities` when an index exists.
5. `dewebix help --format json` includes schemas for all newly wired commands.

## Acceptance criteria

- [ ] `dewebix sweep` populates the index end-to-end on the corpus fixture.
- [ ] `dewebix watch` re-runs sweep on file change.
- [ ] `dewebix parity --emit-stubs` uses index when present; falls back to regex when absent.
- [ ] `dewebix analyze jet` reads from index when present.
- [ ] `experimental-layout-skeleton --write` reads `WX-LAYOUT` when `ctx` provided.
- [ ] `dewebix help --format json` enumerates all new commands.
- [ ] `npm test` green; carry-forward hazards from `.okf/workflows/phase5-css-cache-findings.md` are not regressed (CSS findings still stored alongside hash entries).

## Commit guidance

```
feat(sweep): sync sweep command (walk → cache-aware → visitors → DB write)
feat(watch): incremental sweep on file change
feat(parity): index-aware stub generation with regex fallback
feat(analyzers/jet): index-aware wrapper around existing regex
feat(codemods): experimental-layout-skeleton reads WX-LAYOUT when ctx present
feat(help): JSON output covers new commands
feat(bin): register sweep; help-json includes new schemas
```
