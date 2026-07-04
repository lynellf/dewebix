# Phase 2b — Dossiers + Proxies Analyzers

**Goal:** Implement `src/analyzers/dossiers.ts` and `src/analyzers/proxies.ts`, plus their fixtures and unit tests. These complete the analyzer layer; the CLI wiring happens in Phase 2c.

**Sequence:** Land after Phase 2a (wrappers analyzer). Land before Phase 2c (CLI wiring). Independent of each other within sub-phase — dossiers and proxies can be implemented in either order.

## Tasks

### Task 2b.1 — Create proxy fixture

**Description:** Land a single proxy fixture with `load`, `save`, and `result` operations containing non-trivial transform bodies (so verbatim-reproduction can be asserted).

**File to create:** `tests/fixtures/corpus/app/proxies/custom-proxy.js`

**Fixture content sketch:**

```js
// tests/fixtures/corpus/app/proxies/custom-proxy.js
webix.proxy.cachedRest = {
  $proxy: true,
  load(view, params) {
    return webix.ajax().headers({ 'X-User': USER_ID }).get('/api/v1/' + params.path);
  },
  save(view, data) {
    return webix.ajax().post('/api/v1/' + view.name, data);
  },
  result(data) {
    return data.items.map(it => ({ id: it.id, label: it.title }));
  }
};
```

The transform bodies include method calls, template literals, and arrow functions — varied enough to expose any byte-corruption in the slice path.

**Acceptance criteria:**
- [ ] Fixture file exists at the path above.
- [ ] Parses successfully with `parseSource(source, '.js')`.
- [ ] `WX-PROXY-DEF` visitor emits a finding with `hasLoad: true`, `hasSave: true`, `hasResult: true`, and `transformBody` containing the concatenated verbatim source slices.

**Verification:**
```bash
npx vitest run tests/unit/rules/wx-proxy-def.test.ts   # existing test should still pass
```

**Estimated scope:** XS (1 file, ~15 LOC)

### Task 2b.2 — Implement `src/analyzers/dossiers.ts`

**Description:** Land the entity dossier builder per spec §8.1 shape. Composes from findings + entities + files + relations.

**File to create:** `src/analyzers/dossiers.ts`

**Implementation outline:**

```ts
import type Database from 'better-sqlite3';
import type { EntityKind } from '../index/types.js';
import { classifyOne, type ClassifierLevel } from './wrappers.js';

export interface EntityDossier {
  entityId: number;
  entityName: string;
  kind: EntityKind;
  definingFile: { path: string; spanStart: number; spanEnd: number };
  identity: { viewType?: string; protoName?: string; wrapperName?: string };
  consumedApi: Array<{ fromRule: string; snippet: string; spanStart: number; spanEnd: number }>;
  events: Array<{ rule: string; name: string; spanStart: number; spanEnd: number }>;
  dataLinks: Array<{ proxyName: string; endpoints: string[] }>;
  styleHooks: { configContributed: string[]; cssSelectors: string[] };
  wrapper: { name: string; level: ClassifierLevel | null } | null;
  findings: Array<{ rule: string; findingId: string; risk: number; confidence: string }>;
  ledgerStatus: string | null;
}

/**
 * Build a dossier for a single entity by integer ID.
 *
 * @param db - SQLite database handle (from openStore).
 * @param entityId - Integer entity ID (from `entities` table).
 * @returns Dossier or null if entity does not exist.
 */
export function buildDossier(
  db: Database.Database,
  entityId: number,
): EntityDossier | null;
```

**Composition strategy:**

```ts
export function buildDossier(db: Database.Database, entityId: number): EntityDossier | null {
  // 1. Resolve entity row
  const entity = db.prepare('SELECT * FROM entities WHERE id = ?').get(entityId) as EntityRow | undefined;
  if (!entity) return null;

  // 2. Resolve file path
  const file = db.prepare('SELECT path FROM files WHERE id = ?').get(entity.file_id) as { path: string } | undefined;
  if (!file) return null;

  // 3. Query all findings for the entity's file
  const findings = db.prepare('SELECT * FROM findings WHERE file_id = ?').all(entity.file_id) as FindingRow[];

  // 4. Compose sections from findings:
  //    - identity: derive viewType from WX-VIEW, protoName from WX-PROTO/WX-PROTO-USE,
  //      wrapperName from WX-WRAPPER
  //    - consumedApi: WX-* findings with rule + snippet + spans
  //    - events: WX-EVENT findings (eventName)
  //    - dataLinks: WX-PROXY-DEF (proxyName) + WX-PROXY-URL (endpoints)
  //    - styleHooks: WX-CSS-PROP (configContributed) + WX-CSS-SELECTOR (cssSelectors)

  // 5. Wrapper linkage via classifyOne
  let wrapper: EntityDossier['wrapper'] = null;
  const wrapperFinding = findings.find((f) => f.rule === 'WX-WRAPPER');
  if (wrapperFinding) {
    const cls = classifyOne(db, entityId);
    if (cls) {
      const wrapperData = JSON.parse(wrapperFinding.data_json);
      wrapper = {
        name: wrapperData.componentName ?? 'unknown',
        level: cls.level,
      };
    }
  }

  // 6. Assemble + return.
  return {
    entityId: entity.id,
    entityName: entity.name,
    kind: entity.kind,
    definingFile: { path: file.path, spanStart: entity.span_start, spanEnd: entity.span_end },
    // ... identity, consumedApi, events, dataLinks, styleHooks, findings, ledgerStatus
    wrapper,
  };
}
```

**Shape divergence from `CodemodContext.getDossier`:** documented in the header comment per spec §3. `buildDossier` is additive; codemods continue using `getDossier`.

**`ledgerStatus`:** query `meta` table for `key='last-verify'`; null if absent.

**Acceptance criteria:**
- [ ] `buildDossier` returns `null` for unknown entity IDs.
- [ ] `buildDossier` returns the full §8.1 shape for valid entities.
- [ ] `wrapper.level` reflects `classifyOne(...)` output when `WX-WRAPPER` finding present.
- [ ] `dataLinks` populates from `WX-PROXY-DEF` + `WX-PROXY-URL` findings.
- [ ] `events` populates from `WX-EVENT` findings.
- [ ] No new third-party dependencies.

**Verification:**
```bash
npm run build
npx vitest run tests/unit/analyzers/dossiers.test.ts
```

**Estimated scope:** M (1 file, ~200 LOC)

### Task 2b.3 — Implement `src/analyzers/proxies.ts`

**Description:** Land the endpoint table builder with verbatim `transformBody` reproduction.

**File to create:** `src/analyzers/proxies.ts`

**Implementation outline:**

```ts
import type Database from 'better-sqlite3';

export interface ProxyEndpoint {
  operation: 'load' | 'save' | 'result' | string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Verbatim source slice from WX-PROXY-DEF data_json (§6.4 contract). */
  transformBody: string | null;
}

export interface ProxyEndpointTable {
  name: string;
  endpoints: ProxyEndpoint[];
  generatedAt: string;
}

/**
 * Build an endpoint table for a single proxy by name.
 *
 * @param db - SQLite database handle.
 * @param proxyName - Proxy name (e.g. 'cachedRest').
 * @returns Endpoint table or null if no WX-PROXY-DEF findings match.
 */
export function buildEndpointTable(
  db: Database.Database,
  proxyName: string,
): ProxyEndpointTable | null;

/**
 * List endpoint tables for all proxies in the index.
 *
 * @param db - SQLite database handle.
 * @returns Array of endpoint tables; empty if no proxies exist.
 */
export function listEndpoints(
  db: Database.Database,
): ProxyEndpointTable[];
```

**Verbatim body reproduction (spec §6.4):**

```ts
function readTransformBody(finding: FindingRow): string | null {
  try {
    const data = JSON.parse(finding.data_json);
    return typeof data.transformBody === 'string' ? data.transformBody : null;
  } catch {
    return null;
  }
}
```

No regex, no re-parsing. The slice is read from `data_json.transformBody` and emitted unchanged. **The byte-exact guarantee is preserved as long as the visitor stores the slice at emit time and the analyzer reads it unmodified.**

**URL resolution:**

```ts
function buildEndpointTable(db: Database.Database, proxyName: string): ProxyEndpointTable | null {
  // 1. Find WX-PROXY-DEF findings matching this proxy
  //    `proxyName` is bound as a parameter (not interpolated) because it originates from CLI
  //    `--name` input; an interpolated value like `--name '%` would otherwise escape the LIKE
  //    wildcards and match any proxy. Uses SQLite string concatenation for the literal quotes.
  const defFindings = db.prepare(`
    SELECT * FROM findings WHERE rule = 'WX-PROXY-DEF' AND data_json LIKE '%"name":"' || ? || '"%'
  `).all(proxyName) as FindingRow[];

  if (defFindings.length === 0) return null;

  // 2. Find WX-PROXY-URL findings matching this proxy
  //    Same parameterization rationale as the WX-PROXY-DEF query above.
  const urlFindings = db.prepare(`
    SELECT * FROM findings WHERE rule = 'WX-PROXY-URL' AND data_json LIKE '%"name":"' || ? || '"%'
  `).all(proxyName) as FindingRow[];

  // 3. Map URL findings by operation
  const urlByOp = new Map<string, string>();
  for (const url of urlFindings) {
    try {
      const data = JSON.parse(url.data_json);
      const op = data.context ?? 'load';
      if (typeof data.url === 'string') urlByOp.set(op, data.url);
    } catch { /* skip */ }
  }

  // 4. Compose endpoints from def + url findings
  const endpoints: ProxyEndpoint[] = defFindings.map((f) => {
    const data = JSON.parse(f.data_json);
    const operations: string[] = [];
    if (data.hasLoad) operations.push('load');
    if (data.hasSave) operations.push('save');
    if (data.hasResult) operations.push('result');

    return operations.map((op) => ({
      operation: op,
      url: urlByOp.get(op) ?? '',
      method: op === 'save' ? 'POST' : 'GET',
      transformBody: readTransformBody(f),
    }));
  }).flat();

  return {
    name: proxyName,
    endpoints,
    generatedAt: new Date().toISOString(),
  };
}
```

**Note:** WX-PROXY-DEF emits one finding per proxy definition (not per operation), so `defFindings.length` is typically 1, with `data.hasLoad/hasSave/hasResult` flags. The transformBody is stored as a concatenated slice of all three function bodies. The unit test asserts byte-equality against the fixture's source.

**Acceptance criteria:**
- [ ] `buildEndpointTable` returns `null` for unknown proxy names.
- [ ] `listEndpoints` returns `[]` when no proxies exist.
- [ ] For the `custom-proxy.js` fixture, `buildEndpointTable('cachedRest')` returns endpoints where `transformBody` byte-exactly equals the source slice captured by `WX-PROXY-DEF`.
- [ ] `url` is correctly resolved from `WX-PROXY-URL` findings when present.
- [ ] No regex re-parsing of the transform body.

**Verification:**
```bash
npm run build
npx vitest run tests/unit/analyzers/proxies.test.ts
```

**Estimated scope:** M (1 file, ~150 LOC)

### Task 2b.4 — Write `tests/unit/analyzers/dossiers.test.ts`

**Description:** Unit tests for the dossier builder. In-memory SQLite, no sweep.

**File to create:** `tests/unit/analyzers/dossiers.test.ts`

**Test categories:**

1. **Positive cases (2):**
   - Build dossier for an entity with WX-VIEW + WX-PROXY-DEF + WX-EVENT findings → all sections populate.
   - Wrapper dossier: WX-WRAPPER + WX-ID-DEF + WX-ID-REF findings → `wrapper.level === 'L0'` (or appropriate level).

2. **Negative cases (2):**
   - Unknown entity ID → returns `null`.
   - Entity with no findings → returns dossier with empty arrays / null wrapper.

**Acceptance criteria:**
- [ ] All 4 tests pass.
- [ ] Schema mirror matches `0001-init.sql` exactly.

**Verification:**
```bash
npx vitest run tests/unit/analyzers/dossiers.test.ts
npm test -- --grep analyzers/dossiers
```

**Estimated scope:** S (1 file, ~150 LOC)

### Task 2b.5 — Write `tests/unit/analyzers/proxies.test.ts`

**Description:** Unit tests for the proxies analyzer. The verbatim body assertion is the critical test.

**File to create:** `tests/unit/analyzers/proxies.test.ts`

**Test categories:**

1. **Positive cases (2):**
   - Build endpoint table for `cachedRest` fixture with WX-PROXY-DEF + WX-PROXY-URL findings → 3 endpoints (load, save, result), each with non-null `transformBody`.
   - List all proxies → 1 entry (`cachedRest`).

2. **Negative cases (2):**
   - Unknown proxy name → returns `null`.
   - Empty index → returns `[]`.

**Critical assertion (positive case 1):**

```ts
it('preserves transformBody verbatim (spec §6.4)', () => {
  const fixtureSource = readFileSync(join(fixturesDir, 'app/proxies/custom-proxy.js'), 'utf-8');
  const table = buildEndpointTable(db, 'cachedRest');
  expect(table).not.toBeNull();
  for (const ep of table!.endpoints) {
    expect(ep.transformBody).not.toBeNull();
    expect(fixtureSource).toContain(ep.transformBody!);  // byte-exact substring
  }
});
```

**Acceptance criteria:**
- [ ] All 4 tests pass.
- [ ] Verbatim body test passes (fixture substring found in `transformBody`).

**Verification:**
```bash
npx vitest run tests/unit/analyzers/proxies.test.ts
npm test -- --grep analyzers/proxies
```

**Estimated scope:** S (1 file, ~150 LOC)

## Checkpoint — End of Sub-phase 2b

```bash
# All Phase 2b tests pass:
npx vitest run tests/unit/analyzers/{dossiers,proxies}.test.ts

# No regressions:
npm test

# CLI still emits E_NOT_IMPLEMENTED_M2 for analyze {component, proxies} (sub-phase 2c wires them):
dewebix analyze component foo
dewebix analyze proxies
```

**After this sub-phase:**
- 1 proxy fixture exists on disk.
- `src/analyzers/dossiers.ts` and `src/analyzers/proxies.ts` are implemented + tested.
- The CLI still emits `E_NOT_IMPLEMENTED_M2` for `analyze component` and `analyze proxies` (sub-phase 2c wires them).
- 8 new tests pass (4 dossiers + 4 proxies); total ≥558.

## Risks & mitigations

- **Risk:** Verbatim body test depends on fixture content matching what the visitor captures. *Mitigation:* use `readFileSync` to read the fixture at test time and assert `fixtureSource.includes(transformBody)`. If the visitor's slice boundaries change, the test fails loudly.
- **Risk:** `WX-PROXY-URL` URL findings may not exist for fixtures (the proxy fixture above has `webix.ajax().get(...)` not `url:` properties). *Mitigation:* assert `url === ''` in the absence of `WX-PROXY-URL` findings; the URL field is optional.
- **Risk:** `dossiers.ts` shape is large; risk of drift from spec §8.1. *Mitigation:* explicit per-field test assertions; reviewer validates the shape against the spec.

## Commit guidance

```
test(fixtures): cachedRest proxy fixture
feat(analyzers): entity dossier builder (buildDossier, spec §8.1 shape)
feat(analyzers): proxy endpoint table builder + verbatim transform body
test(analyzers): dossiers unit tests
test(analyzers): proxies unit tests (incl. byte-equality)
```

(Five atomic commits. Dossiers and proxies can be implemented in either order; tests can land after each implementation.)