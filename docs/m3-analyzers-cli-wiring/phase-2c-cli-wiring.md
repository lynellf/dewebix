# Phase 2c — `analyze` CLI Wiring + Round-Trip Integration

**Goal:** Wire `analyze {component, wrappers, proxies}` CLI subcommands to the analyzers from Phases 2a/2b. Land end-to-end integration tests that pin the full sweep → analyze pipeline.

**Sequence:** Land after Phase 2b. This is the final sub-phase of Phase 2.

## Tasks

### Task 2c.1 — Modify `src/commands/analyze.ts`

**Description:** Replace the `E_NOT_IMPLEMENTED_M2` bodies for `component`, `wrappers`, and `proxies`. Keep the other 5 subcommands as stubs (per spec §3).

**File to modify:** `src/commands/analyze.ts`

**Implementation outline (each subcommand):**

```ts
function runAnalyzeComponent(entityRef: string, format: 'json' | 'table'): number {
  const cwd = process.cwd();
  const dbPath = join(cwd, '.dewebix', 'index.db');

  if (!existsSync(dbPath)) {
    console.error(JSON.stringify({
      error: {
        code: 'E_NO_INDEX',
        message: 'No index found. Run `dewebix sweep` first.',
        hint: `Expected index at ${dbPath}`,
      },
    }));
    return 5;
  }

  const db = openStore(dbPath);
  try {
    // Resolve entityRef → entityId (kind:name format)
    const [kind, name] = entityRef.split(':');
    const entity = db.prepare(
      'SELECT id FROM entities WHERE kind = ? AND name = ?',
    ).get(kind, name) as { id: number } | undefined;

    if (!entity) {
      console.error(JSON.stringify({
        error: {
          code: 'E_NOT_FOUND',
          message: `Entity '${entityRef}' not in index.`,
          hint: 'Run `dewebix sweep` or check entity spelling.',
        },
      }));
      return 6;
    }

    const dossier = buildDossier(db, entity.id);
    if (!dossier) {
      console.error(JSON.stringify({
        error: {
          code: 'E_NOT_FOUND',
          message: `Dossier unavailable for '${entityRef}'.`,
        },
      }));
      return 6;
    }

    if (format === 'json') {
      console.log(JSON.stringify(dossier, null, 2));
    } else {
      console.log(formatDossierTable(dossier));
    }
    return 0;
  } catch (err) {
    console.error(JSON.stringify({
      error: { code: 'E_INTERNAL', message: String(err) },
    }));
    return 4;
  } finally {
    db.close();
  }
}
```

For `analyze wrappers`:

```ts
function runAnalyzeWrappers(format: 'json' | 'table'): number {
  // ... E_NO_INDEX check ...
  const classifications = classifyAll(db);
  if (format === 'json') {
    console.log(JSON.stringify(classifications, null, 2));
  } else {
    console.log(formatWrappersTable(classifications));
  }
  return 0;
}
```

For `analyze proxies`:

```ts
function runAnalyzeProxies(nameArg: string | undefined, format: 'json' | 'table'): number {
  // ... E_NO_INDEX check ...
  if (nameArg) {
    const table = buildEndpointTable(db, nameArg);
    if (!table) {
      console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', ... } }));
      return 6;
    }
    // print single table
  } else {
    const tables = listEndpoints(db);
    if (format === 'json') {
      console.log(JSON.stringify(tables, null, 2));
    } else {
      console.log(formatProxiesTable(tables));
    }
  }
  return 0;
}
```

**Format helpers (`formatDossierTable`, `formatWrappersTable`, `formatProxiesTable`):**

- `formatWrappersTable(classifications)`: tab-separated text: `LEVEL  ENTITY  BLAST_RADIUS  HAZARDS`. Each wrapper on its own row. Empty input → "No wrappers found."
- `formatProxiesTable(tables)`: tab-separated text: `PROXY  OPERATION  METHOD  URL`. One row per endpoint.
- `formatDossierTable(dossier)`: pretty-print key sections (identity, events, dataLinks, styleHooks, wrapper).

**Commander integration (modify existing `analyze` builder):**

```ts
// ── component ──
const component = new Command('component');
component
  .description('[M2] Analyze a component for Webix usage')
  .argument('<entity>', 'Component entity ID (kind:name format)')
  .option('--format <fmt>', 'Output format: json, table', 'table')
  .action((entity: string, opts: Record<string, unknown>) => {
    const format = (opts.format as 'json' | 'table') ?? 'table';
    process.exit(runAnalyzeComponent(entity, format));
  });

// ── wrappers ──
const wrappers = new Command('wrappers');
wrappers
  .description('[M2] Analyze wrapper components and L-classify them')
  .option('--format <fmt>', 'Output format: json, table', 'table')
  .action((opts: Record<string, unknown>) => {
    const format = (opts.format as 'json' | 'table') ?? 'table';
    process.exit(runAnalyzeWrappers(format));
  });

// ── proxies ──
const proxies = new Command('proxies');
proxies
  .description('[M2] Analyze proxy endpoint patterns')
  .option('--name <name>', 'Show only this proxy')
  .option('--format <fmt>', 'Output format: json, table', 'table')
  .action((opts: Record<string, unknown>) => {
    const format = (opts.format as 'json' | 'table') ?? 'table';
    const name = opts.name as string | undefined;
    process.exit(runAnalyzeProxies(name, format));
  });
```

**Back-compat:** the other 5 subcommands (`blast-radius`, `layout`, `styles`, `graph`, `risk`) remain unchanged. `analyze jet` (M5) remains untouched.

**Acceptance criteria:**
- [ ] `analyze wrappers` prints L-classification table/JSON instead of `E_NOT_IMPLEMENTED_M2`.
- [ ] `analyze component <entity>` prints dossier or `E_NOT_FOUND` (exit 6).
- [ ] `analyze proxies` prints endpoint table or `E_NOT_FOUND`.
- [ ] `analyze proxies --name foo` shows only the named proxy.
- [ ] No index → `E_NO_INDEX` (exit 5).
- [ ] DB error → `E_INTERNAL` (exit 4).
- [ ] The other 5 subcommands still emit `E_NOT_IMPLEMENTED_M2` (regression check).
- [ ] `analyze jet` still works (regression check).

**Verification:**
```bash
npm run build
dewebix init
dewebix sweep
dewebix analyze wrappers                       # table output
dewebix analyze wrappers --format json
dewebix analyze component view:orders
dewebix analyze proxies
dewebix analyze proxies --name cachedRest
dewebix analyze blast-radius X                 # still E_NOT_IMPLEMENTED_M2
dewebix analyze jet                            # still works
```

**Estimated scope:** M (1 file, ~200 LOC)

### Task 2c.2 — Write `tests/integration/analyze-wrappers-lclass.test.ts`

**Description:** End-to-end test: `runSweep` on a corpus fixture → `classifyAll` → assert L-classifications match expectations.

**File to create:** `tests/integration/analyze-wrappers-lclass.test.ts`

**Test categories:**

1. **Sweep → classifyAll on corpus fixture:**
   - Copy L0/L1/L2/L3 fixtures + sibling consumer into tmp dir.
   - Run `runSweep({ cwd: tmpDir })`.
   - Open the resulting DB.
   - Call `classifyAll(db)` → expect 4 entries (one per fixture) with `L0`, `L1`, `L2`, `'unknown'`.

2. **CLI subprocess (optional):**
   - Spawn `node bin/dewebix.js analyze wrappers --format json` on the same tmp dir.
   - Parse stdout JSON → assert classifications.

**Acceptance criteria:**
- [ ] Test passes on corpus fixture.
- [ ] All 4 L-levels verified.

**Verification:**
```bash
npx vitest run tests/integration/analyze-wrappers-lclass.test.ts
```

**Estimated scope:** S (1 file, ~150 LOC)

### Task 2c.3 — Write `tests/integration/analyze-component-dossier.test.ts`

**Description:** End-to-end test: `runSweep` on corpus → `buildDossier` → assert dossier shape.

**File to create:** `tests/integration/analyze-component-dossier.test.ts`

**Test categories:**

1. **Positive case:**
   - Seed corpus with `view:orders` entity (via fixture + WX-VIEW finding).
   - Run `runSweep`.
   - Call `buildDossier(db, entityId)` → assert `entityName === 'orders'`, `kind === 'view'`, `identity.viewType` matches fixture.

2. **Negative case:**
   - `buildDossier(db, 999999)` (unknown ID) → returns `null`.

**Acceptance criteria:**
- [ ] Test passes; dossier sections populate correctly.

**Verification:**
```bash
npx vitest run tests/integration/analyze-component-dossier.test.ts
```

**Estimated scope:** S (1 file, ~120 LOC)

### Task 2c.4 — Write `tests/integration/analyze-proxies-verbatim.test.ts`

**Description:** End-to-end test: `runSweep` on corpus → `buildEndpointTable` → assert verbatim `transformBody` reproduction.

**File to create:** `tests/integration/analyze-proxies-verbatim.test.ts`

**Test categories:**

1. **Verbatim assertion (positive case):**
   - Copy `custom-proxy.js` fixture into tmp dir.
   - Run `runSweep`.
   - Call `buildEndpointTable(db, 'cachedRest')` → expect 3 endpoints (load/save/result).
   - Read the fixture source from disk; assert `fixtureSource.includes(endpoint.transformBody)` for each endpoint.

2. **List-all case:**
   - Call `listEndpoints(db)` → expect 1 entry (`cachedRest`).

**Acceptance criteria:**
- [ ] Verbatim body byte-exactly preserved.
- [ ] All 3 endpoints present with correct URLs (or `''` if no WX-PROXY-URL finding).

**Verification:**
```bash
npx vitest run tests/integration/analyze-proxies-verbatim.test.ts
```

**Estimated scope:** S (1 file, ~120 LOC)

### Task 2c.5 — Write `tests/integration/sweep-to-analyze-roundtrip.test.ts`

**Description:** End-to-end test: full pipeline (`sweep` → `analyze` → `refactor gate`).

**File to create:** `tests/integration/sweep-to-analyze-roundtrip.test.ts`

**Test sketch:**

```ts
describe('sweep → analyze → refactor round-trip', () => {
  it('L2 wrapper without --force refuses; with --force prints blast radius', async () => {
    // 1. Seed tmp repo with L2 fixture (registry-leaky + sibling consumer).
    // 2. runSweep → expect WX-WRAPPER + WX-ID-DEF + WX-ID-REF findings in DB.
    // 3. classifyAll → expect L2 with non-empty blastRadius.
    // 4. refactorWrapper({ level: 'L2', force: false }) → expect refused: true.
    // 5. refactorWrapper({ level: 'L2', force: true }) → expect refused: false.
  });

  it('proxy endpoint derivation round-trips into codemod', () => {
    // 1. Seed tmp repo with custom-proxy.js fixture.
    // 2. runSweep → expect WX-PROXY-DEF + WX-PROXY-URL findings.
    // 3. buildEndpointTable → expect 3 endpoints.
    // 4. generateProxyModule({ endpoints: [], ctx }) → expect endpoints from ctx used.
    // 5. Assert generated TS contains /api/v1/, load, save, result operations.
  });
});
```

**Acceptance criteria:**
- [ ] L2 round-trip test passes.
- [ ] Proxy round-trip test passes.
- [ ] End-to-end pipeline verified.

**Verification:**
```bash
npx vitest run tests/integration/sweep-to-analyze-roundtrip.test.ts
```

**Estimated scope:** S (1 file, ~200 LOC)

### Task 2c.6 — Extend `tests/integration/sweep-end-to-end.test.ts`

**Description:** Add 1 test asserting that `runSweep` writes findings for at least one M2 visitor (e.g., `WX-WRAPPER`) from a fixture.

**File to modify:** `tests/integration/sweep-end-to-end.test.ts`

**New test:**

```ts
it('writes M2 visitor findings (WX-WRAPPER) for a wrapper fixture', () => {
  writeFileSync(
    join(repoDir, 'src', 'Wrapper.jsx'),
    `function WebixView() { const ref = useRef(null); useEffect(() => webix.ui({}, ref.current), []); return null; }`,
    'utf-8',
  );

  rmSync(join(repoDir, '.dewebix', 'index.db'), { force: true });
  rmSync(join(repoDir, '.dewebix', 'hash-cache.json'), { force: true });

  const summary = runSweep({ cwd: repoDir, verbose: false });
  expect(summary.findingsWritten).toBeGreaterThan(0);

  const dbVerify = openStoreTest(join(repoDir, '.dewebix', 'index.db'));
  const rows = dbVerify.prepare("SELECT rule FROM findings WHERE rule = 'WX-WRAPPER'").all() as Array<{ rule: string }>;
  dbVerify.close();

  expect(rows.length).toBeGreaterThan(0);
});
```

**Acceptance criteria:**
- [ ] New test passes; verifies M2 visitors run during sweep.

**Verification:**
```bash
npx vitest run tests/integration/sweep-end-to-end.test.ts
```

**Estimated scope:** XS (add 1 test, ~30 LOC)

## Checkpoint — End of Sub-phase 2c

```bash
# All Phase 2c tests pass:
npx vitest run tests/integration/{analyze-*,sweep-to-analyze-*}.test.ts
npx vitest run tests/integration/sweep-end-to-end.test.ts

# Full regression:
npm test

# Manual smoke:
dewebix init
dewebix sweep
dewebix analyze wrappers
dewebix analyze component view:foo
dewebix analyze proxies --format json | jq '.endpoints'
dewebix analyze blast-radius X   # still E_NOT_IMPLEMENTED_M2 (regression check)
dewebix analyze jet              # still works (regression check)
```

**After this sub-phase:**
- 3 CLI subcommands wired to real analyzers.
- 4 integration tests + 1 sweep-end-to-end extension green.
- Total tests: 544 (existing) + 6 (Phase 2a) + 8 (Phase 2b) + 5 (Phase 2c) = 563 passing.
- Full M4 unblock closed: `sweep → analyze → refactor gate` round-trip verified.

## Risks & mitigations

- **Risk:** DB open failures in CLI bodies cause leaks. *Mitigation:* strict `try/finally` pattern; every CLI body has `db.close()` in the `finally` block.
- **Risk:** Format helpers (`formatWrappersTable`, etc.) get out of sync with analyzer output. *Mitigation:* helpers live in the same file as the CLI bodies; visual review ensures consistency.
- **Risk:** Integration tests share the same fixture directory and might collide. *Mitigation:* each test uses its own `mkdtempSync` directory; no shared state.

## Commit guidance

```
feat(commands): wire analyze component / wrappers / proxies to real impls
test(integration): analyze-wrappers-lclass on corpus fixture
test(integration): analyze-component-dossier on corpus fixture
test(integration): analyze-proxies-verbatim on corpus fixture
test(integration): sweep-to-analyze round-trip
test(integration): extend sweep-end-to-end to assert M2 visitor writes
```

(Six atomic commits. The CLI wiring commit lands first; integration tests can land in any order after.)