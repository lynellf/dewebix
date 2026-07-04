# Phase 3c — `styles` Analyzer + CSS Fixture + Specificity

**Goal:** Land `src/analyzers/styles.ts`. Wire `dewebix analyze styles` to the new implementation. Implement the §6.5 style-coupling report (global selector mapping + per-entity scoping).

**Sequence:** Third sub-phase. Independent of 3a/3b beyond reuse of the `target-resolver` (Phase 3a artifact).

## Tasks

### Task 3c.1 — CSS selector ↔ view-type lookup table (in `styles.ts`)

**Description:** First deliverable inside `styles.ts`. Tiny lookup table mapping Webix internal CSS class names to the view types they plausibly target — mirrors the §6.1 WX-CSS-SELECTOR heuristic.

```ts
const SELECTOR_TO_VIEWS: Readonly<Record<string, readonly string[]>> = {
  webix_hcell:        ['datatable', 'treetable'],
  webix_cell:         ['datatable', 'treetable', 'tree'],
  webix_list_item:    ['list', 'dataview', 'grouplist'],
  webix_tree_branch:  ['tree'],
  webix_tree_leaf:    ['tree'],
  webix_button:       ['button', 'icon', 'segmented'],
  webix_input:        ['text', 'textarea', 'search'],
  webix_form:         ['form'],
  webix_window:       ['window'],
  webix_modal:        ['window', 'popup'],
  webix_tab:          ['tabview', 'tabbar'],
  webix_toolbar:      ['toolbar'],
  webix_pager:        ['pager'],
  webix_layout:       ['rows', 'cols', 'cells'],
  webix_view:         ['*'],
};
```

### Task 3c.2 — Specificity calculator (in `styles.ts`)

**Description:** Minimal Webix-style selector specificity calculator (ignores `:hover`/pseudo-granularity beyond first-class `:hover` to keep numbers stable across reviewer audits).

```ts
function computeSpecificity(selector: string): number {
  let s = 0;
  const idMatches = selector.match(/#[\w-]+/g);
  const classMatches = selector.match(/\.[\w-]+/g);
  const attrMatches = selector.match(/\[[^\]]+\]/g);
  if (idMatches) s += idMatches.length * 100;
  if (classMatches) s += classMatches.length * 10;
  if (attrMatches) s += attrMatches.length * 10;
  // Element-style tokens (e.g. `webix_hcell.webix_cell`) — no bonus.
  return s;
}
```

Documented in module header: "We do not implement the full CSS3 specificity algorithm (a, b, c) tuple; we return a stable integer rank suitable for sorting. Pseudo-class / pseudo-element granularity is intentionally coarse."

### Task 3c.3 — `src/analyzers/styles.ts`

**Description:** Implements §6.5 — global selectors + per-entity scoping.

**File to create:** `src/analyzers/styles.ts`

**Implementation outline:**

```ts
import type Database from 'better-sqlite3';
import { resolveTarget } from './target-resolver.js';

export interface StyleReportRow {
  selector: string;
  targets: readonly string[];
  files: string[];
  specificity: number;
  findingIds: string[];
}

export interface StyleReportEntityRow {
  file: string;
  viewType: string;
  configClasses: string[];    // from WX-CSS-PROP (skinName fields)
  cssSelectors: string[];     // WX-CSS-SELECTOR with matching targets
}

export interface StylesReport {
  scope: 'all' | { entity: string };
  globalSelectors: StyleReportRow[];
  entityRows: StyleReportEntityRow[];
  warnings: Array<{ code: string; message: string }>;
}

export function buildStylesReport(
  db: Database.Database,
  opts?: { forEntity?: string },
): StylesReport { /* … */ }
```

**Algorithm:**
1. Pull all `WX-CSS-SELECTOR` findings from `findings WHERE rule='WX-CSS-SELECTOR'`.
2. For each finding, read `data_json.selector` and look up targets via `SELECTOR_TO_VIEWS`.
3. Aggregate by selector: distinct files, specificity (computed once), finding IDs.
4. Sort `globalSelectors` by `specificity desc, selector asc`.
5. If `--for` is supplied: resolve the entity; pull all `WX-CSS-PROP` + `WX-VIEW` findings in the entity's file; for each view type filter `globalSelectors` whose `targets` includes that view type; emit `entityRows`.
6. Warnings: selector without a mapping emits `{ code:'UNMAPPED_SELECTOR', message:'…' }`.

**Acceptance:**
- [ ] `buildStylesReport(db)` returns ≥1 row with `specificity > 0`.
- [ ] `buildStylesReport(db, { forEntity: '<L2 wrapper>' })` returns ≥1 `entityRow` with non-empty `cssSelectors`.
- [ ] Output `globalSelectors` sorted by `specificity desc` (deterministic).
- [ ] Unmapped selectors emit a warning, never crash.

**Files touched:** `src/analyzers/styles.ts`.

**Estimated scope:** M (≈ 200 LOC).

### Task 3c.4 — Tests (`styles.test.ts`, `analyze-styles-coupling.test.ts`)

**Files to create:**

`tests/unit/analyzers/styles.test.ts` (≈ 6 tests):
- Specificity: known selector patterns (`.webix_hcell.webix_cell` == 20, `#webix_x_input` == 110).
- Mapping: `webix_hcell` → `['datatable', 'treetable']`.
- Global report: ≥1 row, sorted by specificity desc.
- For-entity report: at least one cssSelector match.
- Unmapped selector warning.
- Sort order stable across two calls.

`tests/integration/analyze-styles-coupling.test.ts` (≈ 1 test):
- Sweep corpus (incl. `webix-targeting.css`) → `buildStylesReport(db)` → `globalSelectors[0].targets.includes('datatable')` is true.

**Fixtures:**

`tests/fixtures/corpus/styles/webix-targeting.css`:
```css
.webix_view { font-family: sans-serif; }
.webix_hcell { font-weight: bold; }
.webix_cell.webix_cell { padding: 4px; }
.webix_button { background: #f0f0f0; }
.webix_input { border: 1px solid #ccc; }
.webix_layout.webix_layout { display: flex; }
```

`tests/fixtures/corpus/app/styles/style-coupling.jsx`:
```jsx
// couples .webix_hcell + .webix_input via className + css prop
const cfg = {
  view: 'datatable',
  css: { 'my-hcell': true, headerBg: 'red' },
  id: 'orders',
};
```

**Acceptance:**
- [ ] Both fixture files exist.
- [ ] `WX-CSS-SELECTOR` visitor emits findings from `webix-targeting.css` (CSS scanner integration works).
- [ ] All 7 tests green.

**Files touched:** 2 fixture files + 2 test files.

**Estimated scope:** S.

### Task 3c.5 — CLI wiring (`src/commands/analyze.ts`)

Replace the `E_NOT_IMPLEMENTED_M2` body for the `styles` subcommand:

```ts
const styles = new Command('styles');
styles
  .description('[M2] Analyze Webix CSS usage')
  .option('--cwd <dir>', 'Working directory', process.cwd())
  .option('--for <entity>', 'Limit to selectors targeting this entity')
  .option('--format <fmt>', 'Output format: json | table', defaultFormat())
  .action((opts) => { /* buildStylesReport path */ });
analyze.addCommand(styles);
```

**Acceptance:**
- [ ] `dewebix analyze styles --format json` exits 0 with ≥1 globalSelector.
- [ ] `dewebix analyze styles --for wrapper:registry-leaky-wrapper.jsx#RegistryLeakyWrapper` exits 0 with ≥1 entityRow.
- [ ] Other four subcommands still stubbed (regression check).

**Files touched:** `src/commands/analyze.ts` (≈ 40 LOC).

## Verification

```bash
npm test -- --grep analyzers/styles
npm test -- --grep analyze-styles-coupling
npm test
```

Manual smoke:
```bash
dewebix sweep
dewebix analyze styles --format json | jq '.globalSelectors[0]'
dewebix analyze styles --for wrapper:registry-leaky-wrapper.jsx#RegistryLeakyWrapper --format json | head
```

## Final exit conditions (3c)

- `dewebix analyze styles` exits 0 with non-empty `globalSelectors` and stable specificity ordering.
- `dewebix analyze styles --for <entity>` produces `entityRows`.
- 7 new tests green.
- Unmapped selectors emit warnings, never crash.
- Total now ≥ 600 tests.
