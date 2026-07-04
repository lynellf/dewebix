# `dewebix` — Specification for an Agent-Operated Webix → React Migration CLI

**Status:** Draft for hand-off to an agentic build workflow **Working name:**
`dewebix` (trivial to rename; all schemas key on the `tool` field, not the name)
**Audience:** The agentic coding workflow that will implement this tool, and the
humans reviewing it.

> This spec merges two prior drafts. The backbone — agent-first operating model,
> SQLite fact index, typed relation graph, leakage-classified wrappers, verbatim
> proxy-transform capture, numeric layout reconstruction, diff-first codemods —
> comes from the deeper draft. Two legible artifacts are folded in from the
> second draft: a concrete additive **0–100 file risk score** (§10.2) that sits
> alongside the per-entity/per-path risk model, and a narrative
> **`agent-brief.md`** deliverable (§8.3). Where the two drafts disagreed, the
> more rigorous mechanism wins and the simpler one is kept as a presentation
> layer.

---

## 1. Purpose

`dewebix` is a command-line tool that lets an AI agent assess and refactor a
proprietary codebase away from **Webix (v6 through current)** toward **React
plus vanilla ES6 JavaScript**, preferring dependency-light output wherever
practical.

The tool exists because ad-hoc agent exploration (grep, file-by-file reading) is
slow, token-expensive, and blind to Webix's implicit coupling mechanisms. Webix
is not just a widget library — it is a DOM-manipulation framework
(jQuery-adjacent) with a global ID registry (`$$("someId")`) that creates
invisible cross-module coupling, a prototype-based custom widget API
(`webix.protoUI`) with lifecycle and layout-math overrides, a pixel-computing
layout engine (rows/cols/gravity) whose behavior cannot be inferred from markup,
a proxy/data layer (`webix.proxy`, `webix.ajax`, DataProcessor,
`sync()`/`bind()`) that hides client-server contracts inside string prefixes and
callback transforms, and skin/CSS coupling where app stylesheets reach into
`.webix_*` internals and skin constants feed the layout math.

A migration tool must therefore _index semantics, not just text_. `dewebix`
sweeps the codebase once, builds a queryable fact index, and exposes analysis,
planning, refactoring, and verification commands whose outputs are designed for
machine consumption first — and, where a human or agent wants a narrative
overview, a generated brief.

The tool is not expected to fully automate every migration. Its primary job is
to make the agent more efficient, safer, and more consistent by surfacing blast
radius, migration categories, risk, API contracts, data-fetching behavior,
styling dependencies, and React-integration traps.

## 2. Operating Model (Agent-First)

The primary user is an agent. Every design decision follows from that:

1. **The tool sweeps; the agent decides.** The agent should never need raw
   `grep`. Any question the agent would answer with grep must be answerable with
   a single `dewebix` command against the index.
2. **Structured output by default.** All commands emit a stable JSON envelope
   (CSV/Markdown/table on request). Output ordering is deterministic. Finding
   IDs are stable across re-runs so the agent can reference them across turns
   and sessions.
3. **Token-budget aware.** Commands default to summaries with counts; `--full`,
   `--fields`, `--max-results`, and cursor pagination provide drill-down without
   flooding context.
4. **Read-only unless told otherwise.** Analysis commands never mutate. Refactor
   commands default to `--dry-run` (unified diff to stdout) and only touch disk
   with `--write`.
5. **Resumable.** A migration ledger (`.dewebix/state.json`) tracks per-unit
   status so a fresh agent session can resume with `dewebix status` instead of
   re-deriving the world.
6. **Just-in-time knowledge.** `dewebix explain <rule|recipe>` serves migration
   recipes (Webix pattern → React/ES6 pattern) from a built-in cookbook, so
   domain knowledge ships versioned with the tool rather than living only in a
   prompt or skill document.

### 2.1 Canonical agent loop

```text
dewebix sweep                          # build/refresh the index; get inventory summary
dewebix brief                          # narrative agent-brief.md: first targets, hazards, avoid-list
dewebix status                         # what's done, what's pending, suggested next unit
dewebix plan --waves                   # ordered migration waves (leaf-first)
# ── per migration unit ──────────────────────────────────────────────
dewebix analyze component ordersGrid            # dossier: config, events, data, styles
dewebix analyze blast-radius ordersGrid --csv   # who breaks if this changes
dewebix explain recipe:datatable                # target-pattern recipe with code sketch
dewebix refactor scaffold ordersGrid --out src/orders/   # React skeleton + mapping notes
# … agent implements, guided by structured DEWEBIX-TODO markers …
dewebix todos src/orders/                       # remaining structured TODOs
dewebix verify contract OrdersGridWrapper       # external prop/callback API unchanged
dewebix verify no-webix src/orders/             # zero webix references remain
dewebix mark ordersGrid --status migrated
```

## 3. Goals

- **G1.** One-command codebase sweep producing a persistent, queryable index of
  all Webix usage (imports, views, IDs, Proto-UI widgets, proxies, events,
  styles, wrappers, data links).
- **G2.** Blast-radius analysis for any entity (widget ID, Proto-UI name, file,
  proxy, collection), exportable as CSV with a documented column schema.
- **G3.** Layout reconstruction: turn Webix rows/cols/gravity trees into a
  normalized layout model with suggested CSS flex/grid mappings and explicit
  hazards, with skin constants resolved to numeric pixels.
- **G4.** Data-path analysis: enumerate every client-server pathway (proxies,
  prefixed URLs, `webix.ajax`, DataProcessor, `sync`/`bind` chains) and map each
  to a fetch-based equivalent, preserving transform bodies verbatim.
- **G5.** Wrapper analysis: detect the existing React-hosts-Webix scaffolding,
  classify each wrapper's leakage level (L0–L3), and treat leaky wrappers as
  first-class risk (the trap called out in the project brief).
- **G6.** Assisted refactor codemods: scaffold generation, `$$()` decoupling,
  proxy → fetch-module generation, template → JSX conversion, wrapper innards
  swap — all diff-first, never silently destructive.
- **G7.** Verification: contract diffing for wrappers, `no-webix` lint for
  migrated paths (CI-friendly exit codes, optional SARIF), and optional
  pass-through of the project's own typecheck/lint/test commands.
- **G8.** Planning and progress: dependency-ordered migration waves, a
  persistent ledger, and a narrative agent brief.

## 4. Non-Goals

- **N1.** Fully automatic, pixel-perfect conversion. Webix widgets (especially
  `datatable`, editors, resizers) have behavior that must be re-implemented
  deliberately. The tool produces _skeletons plus exhaustive mapping notes_, not
  finished components. Large `webix.ui(...)` layout objects are never converted
  wholesale except under an explicit experimental mode.
- **N2.** Running the application, rendering screenshots, or visual diffing. The
  tool is static-analysis only; it may _emit_ test stubs or layout expectations
  for an external harness, but executing them is out of scope.
- **N3.** General jQuery-era migration. Only Webix APIs are in scope; unrelated
  legacy patterns are ignored.
- **N4.** Webix Jet application-framework migration (routing, JetView). The
  sweep _detects and reports_ Jet usage (rule `WX-JET`) so it isn't a surprise,
  but Jet-specific codemods are future work.
- **N5.** Network access of any kind. The tool never phones home, fetches
  package metadata, or calls remote services. Proprietary source never leaves
  the local machine.
- **N6.** Deleting Webix code. No destructive removal happens without an
  explicit destructive flag, and never on a wrapper the tool cannot prove is
  sealed.

## 5. Assumptions and How They're Made Safe

Stated so the build agent doesn't guess; each has a config escape hatch (§15).

| #  | Assumption                                                                                                                                                            | Escape hatch                                                             |
| -- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A1 | Codebase is JS/JSX/TS/TSX parseable by `@babel/parser` with standard plugins; styles are CSS/SCSS/LESS.                                                               | `include`/`exclude` globs; `parser.plugins` config                       |
| A2 | Webix enters via npm import, `require`, or a script-tag global (`window.webix`, `$$`).                                                                                | `webixGlobals` config lists the global identifiers                       |
| A3 | `$$` refers to Webix when a Webix import/global is in scope. Some codebases alias other libs to `$$`.                                                                 | `webixGlobals` + per-path overrides                                      |
| A4 | Target output prefers **vanilla ES6 + React** (per project brief): `fetch` over axios, hand-rolled components over UI kits, module-scope stores over state libraries. | `targets` config selects opt-in libraries per category (§15)             |
| A5 | React 17+ with function components and hooks as the target idiom.                                                                                                     | `react.version`, `react.style` config                                    |
| A6 | Repo may be a monorepo; path aliases may exist (tsconfig `paths`, bundler aliases).                                                                                   | `roots`, `aliases` config; `aliases: "auto"` reads tsconfig/webpack/vite |
| A7 | Webix version is 6.x–latest. Version is auto-detected from `package.json` or dist banner and recorded in the index; rules that vary by version gate on it.            | `webix.version` override                                                 |

---

## 6. What Must Be Detected — the Webix Surface Area

This section is the domain heart of the tool. Each detection is a **rule** with
a stable ID; findings reference rules; `dewebix explain <rule>` documents each
one with examples and its migration recipe. The build agent should implement
rules as independent, unit-testable visitors over the AST/CSS trees.

### 6.1 Rule catalog

| Rule ID           | Detects                                                                                                                                | Key extracted facts                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WX-IMPORT`       | `import`/`require` of webix, script-tag global usage                                                                                   | entry style (module vs global), version if resolvable                                                                                                                                                                     |
| `WX-UI-ROOT`      | `webix.ui({...})` instantiation                                                                                                        | mount style: document root, `container:` element/ref, inside wrapper; full config object AST captured                                                                                                                     |
| `WX-VIEW`         | every `view: "<type>"` occurrence (incl. nested in layouts)                                                                            | view type, config keys used, parent chain, `id` if present                                                                                                                                                                |
| `WX-ID-DEF`       | `id:` in view configs                                                                                                                  | id string, defining file/span, view type                                                                                                                                                                                  |
| `WX-ID-REF`       | `$$("x")`, `webix.$$("x")`, dynamic `$$(expr)`                                                                                         | id (or `dynamic:true`), member accessed on the result (`.getValues()`, `.show()` …) — the member list defines the widget's _externally consumed API_                                                                      |
| `WX-PROTO`        | `webix.protoUI({name:...}, base…, mixins…)`                                                                                            | widget name, inheritance chain to a Webix base, mixins (`EventSystem`, `AtomDataLoader`, `MouseEvents`, …), overridden lifecycle members (`$init`, `$cssName`, `defaults`, `$setSize`, `$getSize`, `render`, `$onLoad` …) |
| `WX-PROTO-USE`    | usages of each custom view name                                                                                                        | count and sites per custom widget                                                                                                                                                                                         |
| `WX-PROXY-DEF`    | `webix.proxy.X = {...}`, objects with `$proxy: true`                                                                                   | proxy name, presence of `load`/`save`/`result` transforms, endpoints referenced inside                                                                                                                                    |
| `WX-PROXY-URL`    | string URLs of the form `"prefix->rest-of-url"` in `url:`/`save:`/`load(...)`                                                          | prefix, target URL, whether prefix is built-in (`rest`, `json`, `post`, `binary`, `offline`, …) or custom (must match a `WX-PROXY-DEF` or be flagged unresolved)                                                          |
| `WX-AJAX`         | `webix.ajax()...` chains                                                                                                               | verb, URL, sync/async, response handling style                                                                                                                                                                            |
| `WX-DP`           | `webix.dp(...)`, `new webix.DataProcessor(...)`, `save:` on data views                                                                 | which view/collection it autosaves, endpoint, operations implied (insert/update/delete)                                                                                                                                   |
| `WX-COLLECTION`   | `new webix.DataCollection/TreeCollection`                                                                                              | id/variable, initial url/proxy, consumers                                                                                                                                                                                 |
| `WX-SYNC`         | `a.sync(b)` chains                                                                                                                     | source → sink edges (collection→view, view→view), filter functions                                                                                                                                                        |
| `WX-BIND`         | `a.bind(b)`                                                                                                                            | master/slave form-data binding edges                                                                                                                                                                                      |
| `WX-EVENT`        | `attachEvent`, `on:{}` blocks, `onClick`/`onChange` config, `callEvent`, global `webix.attachEvent`, `webix.event(node, …)` DOM events | event name, handler location, whether handler reaches other widgets via `$$`                                                                                                                                              |
| `WX-TEMPLATE`     | `template:` strings with `#prop#` placeholders, template functions, `type:` item templates                                             | placeholder list, embedded HTML, embedded `onclick`-style handlers (common Webix idiom, high-risk)                                                                                                                        |
| `WX-CSS-PROP`     | `css:` in configs (string class vs object of inline styles)                                                                            | class names contributed; object-style css flagged (becomes inline style)                                                                                                                                                  |
| `WX-CSS-SELECTOR` | any `.webix_*` selector in app stylesheets                                                                                             | selector, file, which detected view types it plausibly targets, specificity                                                                                                                                               |
| `WX-SKIN`         | `webix.skin.$active` mutation, skin CSS imports (`material`, `mini`, `flat`, `compact`, `contrast`, `willow`, `dark`)                  | active skin(s); skin constants matter because control heights/paddings feed layout math                                                                                                                                   |
| `WX-HTML-HELPER`  | `webix.html.*`, `.getNode()`, `.$view` direct DOM access                                                                               | what raw DOM is being touched — the jQuery-style escape hatches, must be re-homed to refs                                                                                                                                 |
| `WX-LOCALE`       | `webix.i18n` usage                                                                                                                     | locales configured, which formats (date/number/price) are consumed                                                                                                                                                        |
| `WX-WRAPPER`      | React components that host Webix (see §6.2)                                                                                            | wrapper name, leakage class L0–L3, external prop/callback contract                                                                                                                                                        |
| `WX-JET`          | `JetView` subclasses, `webix-jet` imports                                                                                              | present-or-absent flag plus inventory (reported, not migrated — N4)                                                                                                                                                       |
| `WX-LAYOUT`       | `rows:`/`cols:` containers and their sizing semantics (see §6.3)                                                                       | normalized layout tree with gravity/fixed sizes/resizers/batches                                                                                                                                                          |
| `WX-MISC-GLOBAL`  | `webix.message`, `webix.confirm/alert/modalbox`, `webix.storage.*`, `webix.rules.*`, `webix.copy/extend/clone/uid/delay`               | utility usage that needs vanilla/React replacements                                                                                                                                                                       |

Every finding carries: `findingId` (stable hash — see §9.3), `rule`, `file`,
`span`, `entity` link(s), extracted `data`, computed `risk` (§10), `confidence`
(`low`/`medium`/`high`), a `suggestedAction` string, and a short `snippet`.

### 6.2 The wrapper trap (first-class concern)

The codebase already contains scaffolding that mounts Webix widgets inside React
components (typically: a component that renders a `<div ref>`, calls
`webix.ui({ container: ref.current, ... })` in an effect, and destroys on
unmount). The project brief correctly flags this as a trap: the _props contract_
looks migration-ready, but nothing else is.

**Detection heuristics** (any one triggers `WX-WRAPPER`; combination raises
confidence):

1. A React component whose effect/`componentDidMount` calls
   `webix.ui`/`webix.protoUI` with a `container:` bound to a ref or DOM node
   from that component.
2. A component matching user-supplied `wrapperHints`/`knownReactWrapperNames` in
   config (shared scaffolding base classes/HOCs should be listed there).
3. A component that stores a Webix instance in a ref/state and forwards it via
   `useImperativeHandle` or a callback prop.
4. A component that calls `.destructor()` in cleanup, or imports both Webix and
   React in the same file with a container ref.

**Canonical pattern:**

```jsx
useEffect(() => {
  const view = webix.ui(config, containerRef.current);
  return () => view.destructor();
}, []);
```

Flag this as **both helpful and risky** — helpful because it may create an API
boundary; risky because the Webix layout may still own rendering, sizing,
events, and data loading behind that boundary.

**Leakage classification** — the crux of the trap. Each wrapper instance is
classified:

| Class                 | Meaning                                                                                     | Migration implication                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **L0 sealed**         | Data in via props, events out via callback props; no Webix object or ID escapes             | Innards can be swapped behind the same contract (`refactor wrapper`); _layout parity still not guaranteed_ — see hazards below                |
| **L1 instance-leaky** | Webix instance exposed via ref/imperative handle/callback; parents call Webix methods on it | External call sites must be inventoried (`WX-ID-REF`-style member extraction on the ref) and folded into the new contract first               |
| **L2 registry-leaky** | Widget registers an `id` and _other modules_ reach in via `$$("id")`                        | Blast radius extends beyond the React tree; `refactor wrapper` refuses to run without `--force` and prints the blast-radius summary           |
| **L3 data-entangled** | Widget participates in `sync`/`bind`/DataProcessor chains crossing the wrapper boundary     | Highest risk; data layer must be migrated with or before the widget; plan generator keeps L3 wrappers in the same wave as their data partners |

**Layout hazard (applies even to L0):** Webix wrappers usually let the Webix
layout engine size the widget _inside_ the host div (or worse, the host div
participates in a parent Webix layout). Replacing the innards with DOM-flow
React content changes sizing behavior. Therefore `analyze component` and
`refactor wrapper` must always attach the §6.3 layout model of the widget and of
its _parent context_, and the scaffold output must state explicitly which
element previously received computed pixel sizes.

### 6.3 Layout semantics that must be captured

Webix computes explicit pixel sizes top-down. To propose faithful CSS, the sweep
normalizes every layout into a tree of nodes with:

- `kind`: `rows` | `cols` | `view` | `resizer` | `spacer` | `template` |
  `multiview` | `tabview` | `accordion`
- sizing: `width`/`height` (fixed px), `gravity` (relative share, default 1),
  `minWidth/maxWidth/minHeight/maxHeight`, `autoheight/autowidth`, `adjust`
- visibility: `hidden`, `batch` membership (`showBatch` usage sites),
  `multiview` cell switching
- chrome: `borderless`, `padding`, `margin`, `type:"space"|"wide"|"clean"`
  (these map to skin constants)

Computed per layout: tree depth, view-node count, view types present, named ids,
dynamic expressions, embedded event handlers, embedded data sources.

**Mapping guidance the tool must emit** (as `suggestions` on the layout model,
and in `explain recipe:layout`):

- `cols`/`rows` → flex row/column (or grid when a matrix is detected);
  `gravity: n` → `flex-grow: n; flex-basis: 0`; fixed `width/height` →
  `flex: 0 0 <px>`.
- `resizer` → no CSS equivalent; recipe offers a small vanilla pointer-event
  splitter component (shipped in scaffolds) — flagged `hazard:resizer`.
- `autoheight`/`adjust` → content-driven sizing differs subtly from Webix's
  measured sizing — flagged `hazard:measured-size`.
- `multiview`/`tabview` cells → conditional render or route switch; `batches` →
  derived visibility state.
- `padding/margin/type` → concrete px values resolved _from the active skin's
  constants_ so the CSS suggestion is numeric, not symbolic.

### 6.4 Data-path semantics

Every data pathway is normalized into: **source** (endpoint or proxy) →
**transform(s)** → **owner** (collection or view) → **sync/bind fan-out** →
**consumers**, plus the **write path** (`save:`/DataProcessor → endpoint, or
manual `webix.ajax` calls). The proxy analyzer must:

- resolve `"prefix->url"` strings against built-in and custom proxies;
  unresolved prefixes are findings of severity `error`;
- extract `load`/`save`/`result` transform bodies **verbatim** (these hide
  response-shape munging — the "unconventional use" the brief expects) and
  include them in the dossier so the agent can port logic, not guess it;
- infer the HTTP contract per endpoint (verb, params, expected shape where
  literal) into an **endpoint table** reused by `refactor proxy` to generate a
  plain-`fetch` ES6 module with one exported function per operation and JSDoc
  types;
- map DataProcessor semantics (auto-save on edit, operation types,
  `updateFromResponse`) to explicit mutation functions — the recipe emphasizes
  that autosave-on-edit becomes an explicit call site in React.

Config fields treated as server-integration signals include: `url`, `save`,
`proxy`, `datatype`, `dataFeed`, `data`, `scheme`, `rules`, `ready`,
`onBeforeLoad`, `onAfterLoad`, `onBeforeSave`, `onAfterSave`, `onBeforeAjax`.

### 6.5 Styling coupling

Two directions, both indexed: **config → CSS** (`css:` values contributing
classes; object-form `css:` becoming inline styles) and **CSS → internals** (app
stylesheets selecting `.webix_*`). For each `.webix_*` selector the analyzer
records which internal structure it assumes (e.g. `.webix_hcell` assumes
datatable header cells) so `analyze styles` can output, per migrated widget,
exactly which app CSS will silently stop applying. Skin detection feeds the
numeric constants used in §6.3 and gives the theme-token starting point
(`refactor styles` emits a `tokens.css` of custom properties harvested from the
active skin: control height, border color, primary color, paddings).

Global skin mutation (e.g. `webix.skin.$active.inputHeight = 50`) is flagged as
**global styling behavior** and raised to high risk whenever a single-component
migration is in progress, since it changes sizing app-wide.

---

## 7. Architecture

```text
┌───────────┐   ┌──────────────┐   ┌──────────────────────────────┐
│  CLI      │──▶│  Orchestrator │──▶│  Index store (SQLite)        │
│ (cmd tree)│   │ auto-sweep    │   │  entities / relations /      │
└───────────┘   │ staleness mgr │   │  findings / file-hash cache  │
                └──────┬───────┘   └──────────────▲───────────────┘
                       │                          │
        ┌──────────────┼──────────────┐           │
        ▼              ▼              ▼           │
  ┌──────────┐  ┌────────────┐  ┌───────────┐    │
  │ Scanners │  │ Analyzers  │  │ Codemods  │────┘ (read index,
  │ JS/TS AST│  │ blast-rad. │  │ diff-first│      write files
  │ CSS, HTML│  │ layout,    │  │ scaffold, │      only w/ --write)
  │ (rules   │  │ proxies,   │  │ ids, proxy│
  │  §6.1)   │  │ styles,    │  │ wrapper…  │
  └──────────┘  │ wrappers,  │  └───────────┘
                │ graph, plan│  ┌───────────┐   ┌────────────────┐
                └────────────┘  │ Reporters │   │ Ledger         │
                                │ json/csv/ │   │ .dewebix/      │
                                │ md/table/ │   │ state.json     │
                                │ sarif     │   └────────────────┘
                                └───────────┘
```

- **Scanners** run rule visitors (§6.1) over parsed files and write _facts_
  (entities, relations, findings) to the index. Scanning is incremental: files
  are keyed by content hash; unchanged files are skipped. CSS/templates/legacy
  non-parseable files may use a supplemental regex scanner, recorded at
  `confidence:"low"`.
- **Analyzers** are pure queries/graph algorithms over the index (no
  re-parsing). Blast radius = transitive closure over typed relations with
  per-edge risk weights.
- **Codemods** read the index for targeting but re-parse the target files at
  mutation time (never trust a stale index for writes) and produce
  recast-preserving diffs.
- **Orchestrator** auto-runs an incremental sweep before any analyze/refactor
  command when the index is stale (overridable with `--no-auto-index`, which
  instead exits code `3` if stale).

### 7.1 Index schema (SQLite)

Tables (columns abridged; build agent defines full DDL):

- `files(id, path, hash, lang, loc, scanned_at)`
- `entities(id, kind, name, file_id, span, data_json)` — `kind` ∈
  `view | widget_id | proto_widget | proxy | endpoint | collection | wrapper | style_rule | template | jet_view | event_handler`
- `relations(src_entity, dst_entity, kind, file_id, span, data_json)` — `kind` ∈
  `defines | references | contains(parent-layout) | syncs_with | binds | saves_to | loads_from | styles | wraps | leaks(instance/registry/data) | uses_proxy`
- `findings(finding_id, rule, file_id, span, entity_id, risk, confidence, data_json, snippet)`
- `meta(key, value)` — tool version, webix version, config hash, git commit at
  scan

**Entity IDs** are human-usable strings, e.g. `id:ordersGrid`,
`proto:kanbanBoard`, `proxy:cachedRest`,
`wrapper:src/shared/WebixHost.jsx#WebixHost`, `file:src/app/orders/grid.js`.
Every command that takes `<entity>` accepts these forms plus a bare file path.

## 8. CLI Surface

Global flags: `--format json|csv|md|table|sarif` (default: `table` on a TTY,
`json` otherwise), `--fields a,b,c`, `--max-results N`, `--cursor <token>`,
`--full`, `--config <path>`, `--no-auto-index`, `--quiet`, `-C <dir>` (run as if
in dir).

| Command                                                                                                  | Purpose (one line)                                                                                                        |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `dewebix init`                                                                                           | Write starter `dewebix.config.json` after probing the repo (detects webix entry style, aliases, wrapper hints candidates) |
| `dewebix sweep [--incremental]`                                                                          | Build/refresh the index; print inventory summary (counts per rule, per view type, top hotspots)                           |
| `dewebix inventory [--kind …]`                                                                           | Dump entity inventory (the sweep's detail view)                                                                           |
| `dewebix brief`                                                                                          | Generate `agent-brief.md`: narrative summary, best first targets, avoid-list, hazards (§8.3)                              |
| `dewebix analyze component <entity>`                                                                     | Full dossier for one widget/view/proto/wrapper (§8.1)                                                                     |
| `dewebix analyze blast-radius <entity> [--depth N] [--csv <path>]`                                       | Transitive impact set with risk (§8.2)                                                                                    |
| `dewebix analyze layout <entity\|file>`                                                                  | Normalized layout tree + CSS suggestions + hazards (§6.3)                                                                 |
| `dewebix analyze proxies`                                                                                | All data pathways, endpoint table, transform bodies (§6.4)                                                                |
| `dewebix analyze styles [--for <entity>]`                                                                | Style-coupling report (§6.5)                                                                                              |
| `dewebix analyze wrappers`                                                                               | All wrappers with leakage class and contracts (§6.2)                                                                      |
| `dewebix graph [--around <entity>] [--format dot\|mermaid\|json]`                                        | Typed dependency graph export                                                                                             |
| `dewebix plan [--waves] [--unit <entity>] [--strategy strangler]`                                        | Ordered migration plan (§11)                                                                                              |
| `dewebix explain <ruleId\|findingId\|recipe:name>`                                                       | Rule documentation / finding context / migration recipe with code sketch                                                  |
| `dewebix inspect <file>`                                                                                 | Single-file dossier (convenience wrapper over `analyze component` for every entity in a file) (§8.4)                      |
| `dewebix suggest <file>`                                                                                 | Non-mutating migration approach for one file: boundaries, state model, data/CSS extraction, sequence, risks               |
| `dewebix refactor scaffold <entity> --out <dir>`                                                         | Generate React skeleton + sidecars (§12.1)                                                                                |
| `dewebix refactor ids <path…> [--mode shim\|registry]`                                                   | Decouple `$$()` cross-references (§12.2)                                                                                  |
| `dewebix refactor proxy <proxyName> --out <dir>`                                                         | Generate fetch-based ES6 data module from a proxy's endpoint table (§12.3)                                                |
| `dewebix refactor template <entity>`                                                                     | Convert `#prop#` templates to JSX render functions (§12.4)                                                                |
| `dewebix refactor wrapper <entity>`                                                                      | Swap wrapper innards preserving external contract; guarded by leakage class (§12.5)                                       |
| `dewebix verify contract <wrapper> [--baseline <file>]`                                                  | Snapshot/diff a wrapper's external prop+callback API                                                                      |
| `dewebix verify no-webix <path…> [--allow <ruleId,…>]`                                                   | Assert zero Webix findings in given paths; exit 1 on findings                                                             |
| `dewebix verify project`                                                                                 | Run configured `typecheckCommand`/`lintCommand`/`testCommand`; report Webix-usage delta since last scan                   |
| `dewebix todos [path…]`                                                                                  | List structured `DEWEBIX-TODO[RULE]` markers left by scaffolds                                                            |
| `dewebix mark <entity> --status pending\|in-progress\|migrated\|verified\|blocked\|deferred [--notes s]` | Update ledger                                                                                                             |
| `dewebix status`                                                                                         | Ledger + coverage: % entities migrated, remaining per wave, suggested next unit                                           |
| `dewebix doctor` / `dewebix cache clear`                                                                 | Environment sanity / index reset                                                                                          |

### 8.1 `analyze component` — dossier contents

For the given entity: identity (kind, defining file/span, view type or proto
chain); full captured config (normalized JSON, functions as source snippets);
**consumed-API table** (every member other code calls on it via `$$`/refs — this
defines what the React replacement must expose); events in/out; data links
(proxies, collections, sync/bind edges, DataProcessor); style hooks (both
directions, §6.5); layout context (own node + parent chain from §6.3); wrapper
linkage and leakage class if hosted; open findings; ledger status. This one
command should make file-reading unnecessary for planning a unit.

### 8.2 `analyze blast-radius` — semantics and CSV schema

Impact set = transitive closure from the target over relation kinds
`{references, syncs_with, binds, saves_to, loads_from, styles, wraps, leaks, contains¹}`
(¹ `contains` traversed one level up and down: parent layout siblings are
impacted because Webix re-computes sibling sizes). Each impacted entity gets a
per-path risk (§10) and the relation chain that reached it.

CSV columns (exact header, in order):

```csv
target_id,target_type,impacted_id,impacted_type,relation_path,file,start_line,end_line,risk,risk_factors,suggested_wave,notes
```

- `relation_path`: `->`-joined edge kinds, e.g.
  `wraps->leaks(registry)->references`
- `risk`: integer 0–5 (§10.1); `risk_factors`: `;`-joined factor tokens (e.g.
  `leaky-wrapper;sync-chain;css-internal`)
- `suggested_wave`: the plan wave this impacted entity belongs to (blank if
  unplanned)
- Rows sorted by `risk` desc, then `impacted_id` — deterministic.

`inventory --format csv` uses:

```csv
entity_id,entity_type,name,view_type,file,start_line,end_line,parent_entity,refs_in,refs_out,risk,ledger_status
```

The **risk matrix CSV** (`sweep --risk` / `analyze risk --format csv`), one row
per file (§10.2):

```csv
file_path,total_findings,file_risk_score,file_risk_level,proto_ui_count,webix_ui_count,wrapper_count,layout_depth,data_proxy_count,style_hook_count,event_count,recommended_strategy
```

### 8.3 `dewebix brief` — narrative agent brief

Emits `.dewebix/agent-brief.md`, a human- and agent-readable narrative derived
entirely from the index (no new analysis). Required sections:

1. Executive summary (counts, webix version, overall risk distribution)
2. Highest-risk files (from §10.2 file scores)
3. Best first migration candidates (low file-risk, sealed/no wrapper, no
   proto-UI, no proxy)
4. Custom Webix widgets (`WX-PROTO` inventory)
5. React/Webix wrapper components with leakage class
6. Data-loading/proxy risks
7. Styling risks
8. Suggested migration order (mirrors `plan --waves`)
9. Files requiring human review (dynamic config, unresolved proxies, L2/L3
   wrappers)
10. Commands to continue investigation

Illustrative shape:

```md
# Webix Migration Agent Brief

## Recommended First Target

`src/components/LegacyFilterPanel.tsx` Reason: low layout depth · no custom
protoUI · no data proxy · sealed (L0) wrapper · two event handlers

## Avoid Starting With

`src/views/TradeBlotter.tsx` Reason: custom protoUI · Webix datatable · REST
save behavior · CSS skin overrides · 23 global $$ calls (L2)
```

The brief is a _presentation_ of index facts; it never contradicts
`analyze`/`plan` output. Same underlying risk model, two views: CSV for
machines, brief for orientation.

### 8.4 `inspect <file>` vs `analyze component <entity>`

`inspect` is file-scoped and lists a Webix-usage summary, per-entity dossiers,
layout-tree summary, data behavior, event handlers, styling hooks, the file risk
score (§10.2), suggested strategy, and agent notes. `analyze component` is
entity-scoped and authoritative. `inspect` calls into `analyze component` per
entity — it exists so an agent handed a bare filename has a one-command entry
point.

## 9. Output Contracts

### 9.1 JSON envelope (every command)

```json
{
  "tool": "dewebix", "toolVersion": "1.0.0", "schemaVersion": 1,
  "command": "analyze.blast-radius",
  "target": "id:ordersGrid",
  "generatedAt": "2026-07-03T16:20:00Z",
  "index": { "commit": "abc123", "files": 1412, "scannedAt": "…", "stale": false },
  "summary": { "impacted": 23, "maxRisk": 5, "byType": { "view": 9, "style_rule": 6 } },
  "results": [ … ],
  "cursor": null,
  "warnings": [ { "code": "DYNAMIC_ID", "message": "$$(expr) with non-literal id at src/x.js:41 — impact set may be incomplete" } ]
}
```

`summary` always present and small; `results` capped by `--max-results`
(default 100) with `cursor` continuation. Errors:
`{ "error": { "code": "E_CONFIG|E_USAGE|E_STALE_INDEX|E_PARSE|E_INTERNAL", "message": "…", "hint": "…" } }`
on stderr as JSON when `--format json`.

### 9.2 Finding model

```ts
type Finding = {
  id: string; // §9.3 stable hash
  rule: string; // §6.1 rule ID
  filePath: string;
  span: { start: number; end: number }; // line-independent AST path drives the hash
  entityId?: string;
  symbol?: string;
  snippet: string;
  confidence: "low" | "medium" | "high";
  risk: 0 | 1 | 2 | 3 | 4 | 5; // §10.1 entity/path risk
  suggestedAction: string;
  data?: Record<string, unknown>;
};
```

### 9.3 Exit codes

`0` success (and, for `verify`, no findings) · `1` verify/sweep found violations
(only for commands documented as gate-style, incl. `--fail-on <risk>` sweeps) ·
`2` usage/config error · `3` stale index with `--no-auto-index` · `4` internal
error. Never exit 0 with a partially written `--write`.

### 9.4 Finding-ID stability

`findingId = <rule>:<repo-relative-path>:<sha1(rule + normalized-AST-path + entity)>[:8]`.
Line numbers are excluded from the hash so unrelated edits above a finding don't
change its ID; moving/renaming a file does (documented behavior). The ledger
stores entity IDs, not finding IDs, so progress survives re-sweeps.

### 9.5 SARIF (optional, `--format sarif`)

`sweep` and `verify no-webix` can emit SARIF 2.1.0 (rules = §6.1 catalog) so CI
code-scanning UIs and agent harnesses that speak SARIF get annotations for free.
Low implementation cost, listed in M3.

---

## 10. Risk Model

Two complementary scores, computed from the same underlying factors. The
**entity/path risk** (§10.1, 0–5) drives sort order, blast-radius weighting, and
gates. The **file risk** (§10.2, 0–100) is a legible roll-up for the brief, the
risk matrix, and "where do I start" triage. They must never disagree in
_direction_: a file whose worst entity is risk-5 cannot land in the file-risk
"low" band.

### 10.1 Entity / path risk (0–5, authoritative)

Integer 0–5 per entity (and per blast-radius path) from additive factors,
clamped:

| Factor token                                           | +Risk                                            | Rationale                                                               |
| ------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------- |
| `proto-lifecycle`                                      | +2                                               | Proto-UI overriding `$setSize`/`$getSize`/`render` = custom layout math |
| `leaky-wrapper` (L1/L2/L3)                             | +1/+2/+3                                         | Escaped instance / global-registry reach-in / cross-boundary data       |
| `registry-fanout`                                      | +1 if ≥3 external `$$` referrer files, +2 if ≥8  | Invisible coupling breadth                                              |
| `sync-chain`                                           | +1 per chain crossing a module boundary (cap +2) | Reactive links break silently                                           |
| `custom-proxy-transform`                               | +1                                               | Response munging must be ported verbatim                                |
| `css-internal`                                         | +1                                               | App CSS targets `.webix_*` internals                                    |
| `layout-hazard` (`resizer`, `measured-size`, `adjust`) | +1                                               | Sizing parity not achievable by CSS alone                               |
| `dynamic-id`                                           | +1                                               | `$$(expr)` — analysis is under-approximate                              |
| `template-embedded-handlers`                           | +1                                               | HTML strings with inline event hooks                                    |

The rubric lives in one module with tests; `explain risk` prints it. Risk drives
sort order everywhere and the `--fail-on <n>` gate.

### 10.2 File risk (0–100, presentation roll-up)

An additive per-file score for triage and the brief. Signals and points:

| Signal                                                   | Points |
| -------------------------------------------------------- | ------ |
| Direct `webix.ui(...)` layout                            | +15    |
| Nested rows/cols/cells layout                            | +10    |
| `webix.protoUI(...)` custom widget                       | +25    |
| Global `$$` usage                                        | +10    |
| Webix event API usage                                    | +8     |
| Data loading via `url`/`save`/`proxy`/REST/DataProcessor | +15    |
| CSS targeting `.webix_*` classes                         | +12    |
| React wrapper around Webix                               | +10    |
| Imperative DOM mutation near Webix code                  | +10    |
| Unknown/dynamic config                                   | +10    |
| File has tests                                           | −10    |
| Webix isolated behind one component boundary             | −10    |
| Data fetching already abstracted                         | −8     |
| Styling already externalized                             | −5     |

Bands: `0–20 low` · `21–45 medium` · `46–70 high` · `71–100 critical`. Clamped
to 0–100. `explain risk --file` prints this table. The file score is derived,
per file, as a monotonic function of its entity risks plus the file-level
signals above; the build agent must include a test asserting the two scores
never contradict in direction (§17).

---

## 11. Planning: `dewebix plan`

Builds migration **units** (a unit = a widget/wrapper plus anything inseparable
from it: its Proto-UI definition, its templates, its dedicated styles) and
orders them into **waves**:

1. Topological order over the typed graph, leaves first (nothing depends on them
   via `references`/`syncs_with`/`leaks`).
2. L3 wrappers are clustered into the same wave as their entangled
   collections/proxies (§6.2).
3. Cross-cutting prerequisites are emitted as wave 0 when present: the `$$` shim
   (§12.2), the theme tokens file (§6.5), shared proxy modules used by ≥N units.
4. Cycles (mutual `$$` reach-in) are reported as a cluster with a note to break
   the cycle via the shim first.

With `--strategy strangler`, the wave ordering is additionally annotated with
the coarse phase labels many teams expect — low-risk utility cleanup,
wrapper-boundary stabilization, data-fetch extraction, styling extraction,
simple-widget replacement, custom-widget replacement, complex-layout
replacement, Webix-dependency removal — mapped onto the computed waves rather
than replacing them.

Output: JSON (and `--format md` checklist) of waves → units → per-unit `steps`
referencing the exact commands to run (dossier, blast-radius, recipes, scaffold,
verifies) and `acceptance`: `verify contract` clean (if wrapped),
`verify no-webix` clean on the unit's paths, ledger marked. A "do not start
here" section lists high-coupling files (L2/L3 wrappers, proto-lifecycle
widgets, global skin mutation).

## 12. Refactor Codemods

Shared behavior: default `--dry-run` printing unified diffs; `--write` applies;
every run emits a machine-readable **change manifest** (`files[]`, per-file
hunks, generated files, TODO markers created) to stdout/`--manifest <path>`;
formatting preserved via recast; generated code targets ES2020+, function
components, no new dependencies unless the `targets` config opts in; refuse to
touch files with uncommitted changes unless `--allow-dirty`.

Supported modes span the two prior drafts: `scaffold`, `ids`, `proxy`,
`template`, `wrapper` (below), plus conservative helpers `annotate-webix-usage`
(comment-only handoff aid), `extract-data-fetch` (hoist static endpoint strings
to named consts + TODO), `extract-event-handlers`, `remove-dead-webix-imports`,
and `experimental-layout-skeleton` (generates `<name>.react-skeleton.tsx` beside
the original, never production-ready, never deletes the source).

### 12.1 `refactor scaffold <entity> --out <dir>`

From the index dossier, generate: `<name>.jsx` (props derived from config
values; callback props derived from `on:{}`/attachEvent events; the
**consumed-API table** (§8.1) rendered as either props/callbacks or an
`useImperativeHandle` block, chosen by flag `--api props|handle`),
`<name>.module.css` (from §6.3 CSS suggestions with resolved skin constants),
`<name>.data.js` when data links exist (delegating to §12.3 modules), and
`<name>.MIGRATION.md` (mapping table: every config key/event/style hook → its
destination or an open TODO). Unmappable items become structured comments in
code:
`// DEWEBIX-TODO[WX-TEMPLATE:ab12cd34] port item template — see explain recipe:template`.
`dewebix todos` lists them; `verify no-webix --allow-todos=false` gates on them.

### 12.2 `refactor ids` — breaking the global registry

Two modes. `--mode shim` (default, wave-0 friendly): rewrite `$$("x")` →
`getWidget("x")` importing a generated `webix-registry.js` shim that delegates
to `webix.$$` while Webix remains, and to a plain `Map` of migrated React
handles afterward — this makes every reach-in explicit, importable, and
greppable-by-index, without changing behavior. `--mode registry`: for fully
migrated subtrees, rewrite to a typed context/registry module and delete shim
usage. Dynamic `$$(expr)` sites are never rewritten automatically; they're
emitted as TODO findings.

### 12.3 `refactor proxy <name> --out <dir>`

From the proxy's endpoint table (§6.4): an ES6 module exporting one `async`
function per operation using bare `fetch` (unless `targets.data` opts into a
library), with the original `load/save/result` transform bodies ported into
named pure functions and the original snippet preserved in a comment for
verification. DataProcessor autosave semantics become explicit `save<Entity>()`
calls documented in the module header.

### 12.4 `refactor template <entity>`

`#prop#` string templates → JSX render functions (`(item) => …`), HTML parsed
and converted; embedded inline handlers become TODO-marked callback props.
Template _functions_ are wrapped, not rewritten (their bodies are arbitrary JS)
— flagged for manual port.

### 12.5 `refactor wrapper <entity>`

Preconditions enforced: leakage class computed; **L2/L3 refuse without
`--force`** and print the blast-radius summary inline; a
`verify contract --baseline` snapshot is taken automatically before writing. The
codemod replaces the Webix-mounting effect with a rendered call to the
scaffolded component (generating it first if absent), maps props 1:1 per the
contract, and leaves the wrapper file's exported signature untouched. Post-write
it re-runs `verify contract` against the baseline and fails (rolling back with
instructions) on any drift.

## 13. Ledger and Resumability

`.dewebix/state.json` (committed to the repo): per-entity
`{ status, updatedAt, notes, by, remainingRisks }`, plan hash it was generated
against, and a log of verify results. `status` ∈
`pending | in-progress | migrated | verified | blocked | deferred`. `status`
recomputes coverage; if the plan hash is stale (graph changed), it warns and
suggests `plan --refresh`. The ledger is plain JSON precisely so agents and
humans can read/diff it in review.

## 14. Recipe Cookbook (served by `explain recipe:<name>`)

Ships inside the tool (markdown + code sketches), keyed by recipe name;
scaffolds and TODO markers reference these names. Minimum set for v1, each
stating the vanilla-first default and the config-gated library alternative:

| Recipe                                                            | Vanilla-first target (default)                                                                                                                                                                                       |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`                                                          | flex/grid mappings per §6.3 + the shipped splitter component for `resizer`                                                                                                                                           |
| `datatable` / `treetable`                                         | semantic `<table>` + hooks for sort/filter/selection; column `template`s → cell render fns; editors → controlled inputs. (`targets.table:"tanstack"` swaps the recipe)                                               |
| `tree` / `list`                                                   | recursive/plain components with keyboard handling notes                                                                                                                                                              |
| `form`                                                            | controlled components; `getValues/setValues` → state object; `rules` → validate fn (`targets.forms` may opt into a lib)                                                                                              |
| `window`/`popup`/`context`                                        | portal + focus-trap sketch; position math from Webix `position:` options                                                                                                                                             |
| `tabview`/`multiview`/`accordion`                                 | state- or route-driven conditional rendering; `batches` → derived flags                                                                                                                                              |
| `select-family` (`richselect`, `combo`, `multiselect`, `suggest`) | native `<select>`/datalist first; combobox sketch when features exceed native                                                                                                                                        |
| `template`                                                        | JSX conversion rules incl. `#prop#`, `common.*`, inline handlers                                                                                                                                                     |
| `collection` / `sync` / `bind`                                    | module-scope store with subscribe(), or React context; sync edges → explicit selectors/effects                                                                                                                       |
| `proxy` / `ajax` / `dataprocessor`                                | fetch module pattern of §12.3; error/abort/retry sketch                                                                                                                                                              |
| `protoUI`                                                         | mixin mapping (AtomDataLoader→data hook, EventSystem→callback props/emitter, MouseEvents→handlers); lifecycle table (`$init`→ construction/effect, `$setSize`→ ResizeObserver _only if truly needed_, `render`→ JSX) |
| `dom-helpers`                                                     | `webix.html.*`, `getNode()`, `webix.event` → refs + `addEventListener`                                                                                                                                               |
| `misc-globals`                                                    | `webix.message/confirm` → app toast/dialog primitives (scaffolded once, reused); `webix.storage` → `localStorage` wrapper; `uid/copy/extend/delay` → ES6 equivalents                                                 |
| `styles`                                                          | tokens.css generation, replacing `.webix_*` hooks with component-owned classes                                                                                                                                       |

## 15. Configuration (`dewebix.config.json`)

```json
{
  "roots": ["."],
  "include": ["src/**/*.{js,jsx,ts,tsx}", "styles/**/*.{css,scss,less}"],
  "exclude": ["**/node_modules/**", "**/vendor/**", "**/*.min.js"],
  "webixGlobals": ["webix", "$$"],
  "webix": { "version": "auto" },
  "aliases": "auto",
  "customProxyPrefixes": [],
  "wrapperHints": ["src/shared/WebixHost.jsx"],
  "knownReactWrapperNames": ["WebixView", "WebixWidget", "WebixHost"],
  "targets": {
    "table": "vanilla",
    "data": "fetch",
    "state": "module",
    "forms": "vanilla",
    "styles": "css-modules"
  },
  "react": { "version": 18, "style": "function-components" },
  "verify": {
    "allowTodos": true,
    "typecheckCommand": "npm run typecheck",
    "lintCommand": "npm run lint",
    "testCommand": "npm test"
  },
  "ledger": ".dewebix/state.json"
}
```

`init` generates this by probing; unknown keys are errors (`E_CONFIG`) to keep
agent feedback crisp. The `verify.*Command` fields are optional and consumed
only by `verify project`; absent commands are skipped, not failed.

## 16. Implementation Guidance (for the build agent)

- **Language/runtime:** TypeScript on Node ≥ 20; ship as an npm package with a
  `dewebix` bin. No native deps except `better-sqlite3`.
- **Parsing:** `@babel/parser` (plugins: jsx, typescript, decorators as
  configured) for both scan and codemods; `recast` for format-preserving prints;
  `postcss` (+scss/less syntaxes) for styles; `parse5` only if HTML entry files
  are configured. Module/alias resolution via `enhanced-resolve` fed from
  tsconfig/webpack/vite when `aliases:"auto"`. A lightweight regex fallback
  scanner handles CSS, string templates, and non-parseable legacy files, always
  at `confidence:"low"`.
- **Config-object capture:** Webix configs are plain object literals, but real
  code computes them (spreads, factory functions, ternaries). Scanners must
  handle: literal, spread of resolvable literal, identifier resolvable in-file;
  anything else records `data.partial: true` and a `DYNAMIC_CONFIG` warning
  rather than failing.
- **Determinism:** stable sorts everywhere; no timestamps inside `results`;
  snapshot tests compare byte-exact JSON.
- **Performance target:** cold sweep of a 5k-file repo ≤ 60 s, incremental ≤ 5
  s, `analyze` commands ≤ 2 s (index queries only). Parallelize file scanning
  with a worker pool.
- **Safety:** never write outside the repo root; respect `.gitignore` for
  scanning by default; `--write` requires a clean file (see §12); all generated
  files carry a `@generated by dewebix <version>` header; parse failures are
  reported as skipped files, never crash the sweep.

## 17. Testing & Acceptance

- **Fixture corpus** (checked into the tool repo): small Webix apps exercising
  every rule in §6.1, deliberately including the nasty cases — Proto-UI with
  `$setSize`, custom proxy with `result` transform + `"cachedRest->"` URLs, an
  L2 wrapper reached via `$$` from a sibling module, a `sync` chain crossing
  files, app CSS on `.webix_hcell`, `#prop#` templates with inline `onclick`,
  dynamic `$$(expr)`, a resizer layout, a Jet view, a global skin mutation, a TS
  component mixing Webix and React state, and a non-parseable legacy JS file.
- **Golden outputs:** JSON/CSV snapshots per command per fixture; codemod tests
  assert both the diff and that the _result re-parses_ and `verify no-webix`
  passes on it (minus allowed TODOs).
- **Risk-consistency test:** for every fixture file, assert the §10.2 file band
  is not "lower" than the band implied by its highest §10.1 entity risk (the two
  scores never contradict in direction).
- **Acceptance criteria (definition of done per milestone):**
  - M1: `sweep` + `inventory` produce complete, deterministic facts on the
    corpus; recall audit — a scripted grep list of known corpus sites must be a
    strict subset of findings. `init` writes a valid config; parse failures are
    reported as skipped, not fatal.
  - M2: `analyze blast-radius` CSV matches §8.2 schema; the L2 fixture's hidden
    referrer appears with `leaks(registry)` in `relation_path`; `analyze layout`
    resolves skin constants to numbers; `analyze proxies` reproduces transform
    bodies verbatim; `brief` emits all ten §8.3 sections and its first-target
    pick matches the lowest-file-risk sealed candidate.
  - M3: `plan` orders the corpus leaf-first with the L3 cluster intact;
    `verify no-webix` exit codes correct; SARIF validates against schema; ledger
    round-trips; `verify project` runs configured commands and reports the usage
    delta.
  - M4: each codemod's dry-run/write parity holds (applying the printed diff =
    `--write` result); `refactor wrapper` on the L2 fixture refuses without
    `--force`; contract baseline/post diff is empty on the L0 fixture.

## 18. Milestones

| M            | Scope                                                                                                                                                   | Exit          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| M1           | Config, scanner framework, index, `init/sweep/inventory/doctor/cache`, JSON/CSV/table reporters                                                         | Acceptance M1 |
| M2           | Analyzers: component dossier, blast-radius, layout, proxies, styles, wrappers, graph; file-risk roll-up + risk matrix; `brief`; `explain` + cookbook v1 | Acceptance M2 |
| M3           | `plan`, ledger (`mark/status/todos`), `verify` family (`no-webix`/`contract`/`project`), SARIF                                                          | Acceptance M3 |
| M4           | Codemods: scaffold, ids, proxy, template, wrapper, plus conservative helpers                                                                            | Acceptance M4 |
| M5 (stretch) | `experimental-layout-skeleton`, parity-test stub generation (Playwright skeletons from dossiers), Jet inventory deep-dive, watch mode                   | —             |

## 19. Deliverables

1. Source for `dewebix` (npm package with `dewebix` bin).
2. README with usage examples and the §2.1 canonical loop.
3. Example `dewebix.config.json`.
4. Fixture test suite (§17 corpus).
5. Unit tests per scanner rule; snapshot tests for reporters and codemod
   patches.
6. Generated sample reports and a sample `agent-brief.md` from fixtures.
7. Notes describing unsupported Webix patterns.
8. A short "how agents should use this tool" guide (thin — the tool
   self-documents via `explain` and `help --format json`).

## 20. Future Work — Companion Skill

> ✅ Checked off 2026-07-04. M5 stretch shipped per `docs/dewebix-continuation/m5-stretch.md` §6; all in-scope items resolved or deferred with rationale.

The brief floats an accompanying skill. Recommended split: **recipes and
mechanics live in the tool** (`explain`, cookbook — versioned with the code that
emits the findings), while a thin skill later documents the _workflow_ (the §2.1
loop, when to trust `--force`, how to interpret risk factors, ledger etiquette).
Because the tool self-documents via `explain` and `--help` emits JSON command
schemas (`dewebix help --format json`), the skill can be short and stable. **Deferred** — v1 ships `dewebix explain` for self-documentation; a companion skill can be added later.

Other adjacent future features (all explicitly out of scope for v1, all
requiring app-specific bootstrapping the static tool avoids):

| Item | Status | Rationale |
|---|---|---|
| Screenshot capture/compare | **Deferred** | Static-analysis tool; runtime behavior outside scope. |
| Playwright test generation from detected ids/labels | **Partially shipped (M5)** | `dewebix parity` generates Playwright skeleton stubs from dossier data. Full test generation requires runtime access and is app-specific. |
| `map-api-contracts` inventory | **Deferred** | Requires app-specific API schema inference. |
| CSS codemod | **Deferred** | Skin-constant resolution shipped (analyzers/skin-constants.ts); full CSS rewriting requires app-specific bootstrapping. |
| Datatable-specific migration assistant | **Deferred** | Layout analyzer + scaffold codemod provide foundations; datatable-specific helpers are a future v1.x addition. |

## 21. Open Questions (answer via config or before M2)

1. Are there additional Webix globals/aliases beyond `webix`/`$$` (e.g.
   re-exports from an internal `ui-lib` package)? → `webixGlobals`, `include`.
2. Which files constitute the known wrapper scaffolding? Listing them in
   `wrapperHints`/`knownReactWrapperNames` materially improves L-classification
   precision.
3. Are any target libraries pre-approved (table/data/forms), or is vanilla-first
   (A4) firm? Defaults assume vanilla-first.
4. Is the codebase TS, JS, or mixed? (Scanner handles both; affects whether
   scaffolds emit `.tsx` — add `emit.language` to config if TS is desired.)
5. Monorepo layout and whether `.dewebix/state.json` should live per-package or
   at the root.
