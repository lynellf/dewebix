# Phase 3 — Full 13-Visitor Catalog + Entity-Dossier + Proxy Analyzers

## Goal

Land the remaining 13 visitors (after Phases 1 + 2 ship 4) so the full 17-visitor catalog is in place. Land the dossier and proxy analyzers so `analyze component` and `analyze proxies` are no longer stubs.

## Scope

In:
- 13 visitors: `wx-id-def`, `wx-id-ref`, `wx-id-ref-member`, `wx-css-selector`, `wx-css-prop`, `wx-skin`, `wx-ui-root`, `wx-view`, `wx-locale`, `wx-html-helper`, `wx-misc-global`, `wx-proto`, `wx-proto-use` (count audit in §Visitor list)
- `src/analyzers/dossiers.ts` (§8.1 dossier builder)
- `src/analyzers/proxies.ts` (proxy endpoint table + verbatim transform body reproduction per §6.4)
- Wire `analyze component` and `analyze proxies` to real impls in `src/commands/analyze.ts` (replacing `E_NOT_IMPLEMENTED_M2` stub bodies — `component`, `wrappers`, and `proxies` are wired; the other five subcommands remain stubs until full M2 lands per spec §9 Q2)
- One proxy fixture

Out:
- codemod integration (Phase 4)
- M5 stretch (Phase 5)
- rules deferred to M3/M4: `WX-DP`, `WX-SYNC`, `WX-BIND`, `WX-JET`, plus spec Tranche-A M4-critical visitors whose WX-LAYOUT / WX-EVENT / WX-EVENT-HANDLER / WX-TEMPLATE use cases are deferred to a follow-up phase (see §Visitor count audit note)

## Files to create

```
src/rules/wx-id-def.ts
src/rules/wx-id-ref.ts
src/rules/wx-id-ref-member.ts
src/rules/wx-css-selector.ts
src/rules/wx-css-prop.ts
src/rules/wx-skin.ts
src/rules/wx-ui-root.ts
src/rules/wx-view.ts
src/rules/wx-locale.ts
src/rules/wx-html-helper.ts
src/rules/wx-misc-global.ts
src/rules/wx-proto.ts
src/rules/wx-proto-use.ts
src/rules/wx-event.ts
src/rules/wx-event-handler.ts
src/rules/wx-layout.ts
src/rules/wx-template.ts
src/analyzers/dossiers.ts
src/analyzers/proxies.ts
tests/unit/rules/<one .test.ts per visitor>
tests/unit/analyzers/dossiers.test.ts
tests/unit/analyzers/proxies.test.ts
tests/integration/analyze-component-dossier.test.ts
tests/integration/analyze-proxies-verbatim.test.ts
tests/fixtures/corpus/app/proxies/custom-proxy.js
```

### Visitor count audit (must total 17 across Phases 1+2+3)

- **Phase 1 (3):** WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX.
- **Phase 2 (1):** WX-WRAPPER.
- **Phase 3 (13):** WX-ID-DEF, WX-ID-REF, WX-ID-REF-MEMBER, WX-CSS-SELECTOR, WX-CSS-PROP, WX-SKIN, WX-UI-ROOT, WX-VIEW, WX-LOCALE, WX-HTML-HELPER, WX-MISC-GLOBAL, WX-PROTO, WX-PROTO-USE.

**Total catalog = 17 visitors** (3 + 1 + 13 = 17). The registry test in Phase 1 will compare against a snapshot of these 17 IDs to prevent drift.

> Note: spec §D2 Tranche-A lists `WX-LAYOUT`, `WX-EVENT`, `WX-EVENT-HANDLER`, `WX-TEMPLATE` as M4-critical alongside WX-WRAPPER. Their codemod-side consumers are intentionally deferred to a follow-up phase (after M4 unblock) because they require stable `WX-LAYOUT` child-row reconstruction and `WX-EVENT-HANDLER` member-call tracking that depends on Phase-3+ evidence. The "Out" list above captures them; the 17-visitor catalog does **not** include them. When those land, bump the registry snapshot to 21.

## Files to modify

```
src/rules/registry.ts            # register 13 new visitors (snapshot asserts 17 total)
src/commands/analyze.ts          # replace E_NOT_IMPLEMENTED_M2 bodies for component, wrappers, proxies
```

## Dossier analyzer (`src/analyzers/dossiers.ts`)

Pulls per-entity findings + relations + wrapper linkage → §8.1 dossier shape.

```ts
export interface EntityDossier {
  entityId: string;
  kind: EntityKind;
  definingFile: { path: string; spanStart: number; spanEnd: number };
  /** Identity: kind, view type or proto name, etc. */
  identity: { viewType?: string; protoName?: string; wrapperName?: string };
  /** Config keys used (consumed-API table). */
  consumedApi: Array<{ fromRule: string; snippet: string; spanStart: number; spanEnd: number }>;
  /** Events detected on the entity. */
  events: Array<{ rule: string; name: string; spanStart: number; spanEnd: number }>;
  /** Data links (proxy endpoints). */
  dataLinks: Array<{ proxyName: string; endpoints: string[] }>;
  /** Style hooks (CSS). */
  styleHooks: { configContributed: string[]; cssSelectors: string[] };
  /** Wrapper context, if any. */
  wrapper: { name: string; level: ClassifierLevel | null } | null;
  /** Open findings. */
  findings: Array<{ rule: string; findingId: string; risk: number; confidence: string }>;
  /** Ledger status. */
  ledgerStatus: string | null;
}
```

Implementation strategy:
1. Resolve `entityId` → `entities` row → `file_id` → `files` row.
2. Query all `findings` where `entity_id = ?` or `file_id = ?`.
3. Query relations where `src_entity = ?` or `dst_entity = ?`; bucket by `kind` (`references`, `styles`, `wraps`, etc.).
4. If wrapper present, call `analyzers/wrappers.classifyOne(...)`.
5. Return dossier.

## Proxy analyzer (`src/analyzers/proxies.ts`)

```ts
export interface ProxyEndpoint {
  operation: 'load' | 'save' | 'result' | string;
  url: string;            // bare URL after prefix resolution
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Verbatim transform body when `result:` or `load:` is a function expression. */
  transformBody: string | null;
}
export interface ProxyEndpointTable {
  name: string;
  endpoints: ProxyEndpoint[];
  generatedAt: string;
}
export function buildEndpointTable(db, proxyName: string): ProxyEndpointTable | null;
export function listEndpoints(db): ProxyEndpointTable[];
```

**Verbatim body reproduction (spec §6.4).** When WX-PROXY-DEF captures a `load`/`save`/`result` function expression, the visitor stores `source.slice(spanStart, spanEnd)` in `findings.data_json.transformBody`. The analyzer reads `data_json`, deserializes the JSON, and re-emits unchanged.

No regex re-parsing; the body lives in the index from the moment the visitor emits. This guarantees byte-exact reproduction.

## Proxy fixture

```js
// tests/fixtures/corpus/app/proxies/custom-proxy.js
webix.proxy.cachedRest = {
  $proxy: true,
  load(view, params) {
    return webix.ajax().headers({'X-User': USER_ID}).get('/api/v1/' + params.path);
  },
  result(data) {
    return data.items.map(it => ({ id: it.id, label: it.title }));
  }
};
```

## Test plan

For each new visitor: ≥3 unit tests. Pattern matches `tests/unit/rules/wx-proxy-def.test.ts`.

```ts
// tests/unit/analyzers/dossiers.test.ts
- returns dossier for entity with no findings (still structurally valid)
- returns events table when WX-EVENT findings present
- returns wrapper linkage when WX-WRAPPER findings present
- throws on unknown entity id

// tests/unit/analyzers/proxies.test.ts
- returns endpoint table for cachedRest fixture
- transform body matches source byte-for-byte
- listEndpoints returns all proxies

// tests/integration/analyze-component-dossier.test.ts
- sweep corpus → analyze component → dossier shape matches §8.1

// tests/integration/analyze-proxies-verbatim.test.ts
- sweep corpus → analyze proxies → transformBody equals source
```

## Verification

```bash
npm test -- --grep rules            # all 17 visitors × ≥3 tests
npm test -- --grep analyzers        # dossiers + proxies + (Phase 2) wrappers
npm test -- --grep analyze-component-dossier
npm test -- --grep analyze-proxies-verbatim
npm test                             # full regression
```

## Acceptance criteria

- [ ] All 17 visitors implemented and individually tested (3 Phase 1 + 1 Phase 2 + 13 Phase 3).
- [ ] `analyze component <entity>` returns a non-empty `EntityDossier` for any entity in the corpus fixture.
- [ ] `analyze proxies <name>` returns endpoints where `transformBody === original source slice`.
- [ ] `analyze proxies` JSON shape round-trips into `refactor proxy --endpoints <json>` (this is the exact integration with the M4 codemod; verified in Phase 4).
- [ ] Registry test (`tests/unit/rules/registry.test.ts`) asserts all 17 expected visitor IDs are present.

## Commit guidance

```
feat(rules): WX-ID-DEF, WX-ID-REF, WX-ID-REF-MEMBER visitors + tests
feat(rules): WX-CSS-SELECTOR, WX-CSS-PROP, WX-SKIN visitors + tests
feat(rules): WX-UI-ROOT, WX-VIEW, WX-LOCALE, WX-HTML-HELPER, WX-MISC-GLOBAL visitors + tests
feat(rules): WX-PROTO, WX-PROTO-USE visitors + tests
feat(rules): WX-EVENT, WX-EVENT-HANDLER, WX-LAYOUT, WX-TEMPLATE visitors + tests
feat(analyzers): entity dossier builder (§8.1)
feat(analyzers): proxy endpoint table builder (verbatim bodies per §6.4)
feat(commands): wire analyze component + analyze proxies to real impls
```
