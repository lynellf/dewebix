# Phase 3b — `layout` Analyzer + Skin Constants

**Goal:** Land `src/analyzers/layout.ts` and `src/analyzers/skin-constants.ts`. Wire `dewebix analyze layout` to the new implementation. Numeric skin constants resolved for known skins (`material`, `compact`, `web`, `air`, `mini`); fallback defaults + warning for others.

**Sequence:** Second sub-phase. Reuses `target-resolver.ts` from 3a. Independent of 3c–3e (does depend on 3a helpers).

## Tasks

### Task 3b.1 — Skin-constants table (`src/analyzers/skin-constants.ts`)

**Description:** Small lookup table for §6.3 numeric resolutions. Documents the source of each constant.

**File to create:** `src/analyzers/skin-constants.ts` (≈ 60 LOC):

```ts
/**
 * In-repo lookup of Webix skin constants for §6.3 numeric layout resolution.
 *
 * Numbers are sourced from Webix's public `skins.js` exports (open-source
 * distribution). Per Webix documentation:
 *   inputHeight: control height in pixels
 *   paddingY/paddingX: standard layout padding inside controls
 *
 * When a skin is requested that is not in the documented set
 * ('flat', 'contrast', 'willow', 'dark'), we fall back to 'material' defaults
 * and emit a warning (`numericResolution: 'fallback-defaults'`).
 */

export type KnownSkin = 'material' | 'mini' | 'flat' | 'compact' | 'contrast' | 'willow' | 'dark' | 'air' | 'web';

export interface SkinNumeric {
  inputHeight: number;
  paddingY: number;
  paddingX: number;
}

export const SKIN_NUMERICS: Record<KnownSkin, SkinNumeric> = {
  material: { inputHeight: 34, paddingY: 8, paddingX: 10 },
  compact:  { inputHeight: 24, paddingY: 4, paddingX: 8 },
  web:      { inputHeight: 28, paddingY: 6, paddingX: 8 },
  air:      { inputHeight: 42, paddingY: 12, paddingX: 14 },
  mini:     { inputHeight: 22, paddingY: 2, paddingX: 6 },
  flat:     { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  contrast: { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  willow:   { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
  dark:     { inputHeight: 34, paddingY: 8, paddingX: 10 },  // fallback-defaults
};

export const DOC_SOURCE = 'Webix public skins.js constants (https://docs.webix.com/skins/)';
```

The fallback-defaults skin values all match `material` by design; the `numericResolution` flag in the result distinguishes a true `material` from a fallback.

**Acceptance:**
- [ ] File exists.
- [ ] `SKIN_NUMERICS.material.inputHeight === 34`.
- [ ] `tests/unit/analyzers/skin-constants.test.ts` covers: every documented skin returns numbers; unknown skin falls back to material defaults.

**Files touched:** `src/analyzers/skin-constants.ts`, `tests/unit/analyzers/skin-constants.test.ts`.

**Estimated scope:** XS.

### Task 3b.2 — `src/analyzers/layout.ts`

**Description:** Build the normalized layout model per §6.3. Reads `WX-LAYOUT` and `WX-SKIN` findings; resolves numeric padding from the active skin; detects hazards (`resizer`, `autoheight`, `adjust`); emits CSS flex/grid suggestions.

**File to create:** `src/analyzers/layout.ts`

**Implementation outline:**

```ts
import { readFileSync } from 'node:fs';
import type Database from 'better-sqlite3';
import { resolveTarget, type ResolvedTarget } from './target-resolver.js';
import { SKIN_NUMERICS, type KnownSkin } from './skin-constants.js';

export type LayoutKind = 'rows' | 'cols' | 'view' | 'resizer' | 'template' | 'multiview' | 'tabview' | 'accordion' | 'spacer';
export type LayoutHazard = 'resizer' | 'measured-size' | 'adjust' | 'autoheight';

export interface LayoutNode {
  kind: LayoutKind;
  childCount: number;
  spans: { start: number; end: number };
  numeric?: { inputHeight?: number; padding?: { x: number; y: number }; margin?: { x: number; y: number } };
  suggestion: string;
  hazards: LayoutHazard[];
  sourceRule: string;
  sourceSnippet: string;
}

export interface LayoutModel {
  file: string;
  entity: string | null;
  skin: KnownSkin | null;
  numericResolution: 'native' | 'fallback-defaults';
  nodes: LayoutNode[];
  computed: { treeDepth: number; viewNodeCount: number; viewTypesPresent: string[] };
  warnings: Array<{ code: string; message: string }>;
}

export function buildLayoutModel(
  db: Database.Database,
  target: ResolvedTarget,
): LayoutModel | null { /* … */ }
```

**Algorithm:**
1. Resolve target → file(s).
2. Pull `WX-LAYOUT` findings in the file (rows/cols/cells/body).
3. Pull `WX-SKIN` findings to determine active skin (most recent `webix.skin.set(name)` wins; default to `material`, `numericResolution: 'fallback-defaults'`).
4. Pull `WX-VIEW` findings in the file to identify view-type nodes and inspect sibling props for hazards (`autoheight`, `adjust`, `resizer`).
5. For each layout container, emit a `LayoutNode`. Detect `resizer` hazards by searching for sibling `{ view: 'resizer' }` patterns in the file (string scan; matches `WX-VIEW` findings).
6. Compute `treeDepth` from the `parent_path` of layout nodes (recurse into WX-LAYOUT children using span nesting).
7. Compose per-model aggregates.
8. Suggestion strings: `rows → "display: flex; flex-direction: row;"`, `cols → "display: flex; flex-direction: column;"`, `cells → "<TabView> or <MultiView>"`, `body → "single child wrapper"`, `resizer → "pointer-event splitter (recipe:layout)"`.

**Acceptance criteria:**
- [ ] `buildLayoutModel(db, <with-skin-constants.jsx>)` returns `skin: 'material'`, `numericResolution: 'native'`, numeric padding values matching `SKIN_NUMERICS.material`.
- [ ] `buildLayoutModel(db, <resizer-layout.jsx>)` returns at least one node with `hazards.includes('reszier')`.
- [ ] `buildLayoutModel(db, <file with NO WX-SKIN>)` returns `skin: 'material'` + `numericResolution: 'fallback-defaults'` + warning `{ code:'NO_SKIN_DECLARED', message:'…' }`.
- [ ] `buildLayoutModel(db, <unknown entity>)` returns `null`.
- [ ] View-type nodes count and `viewTypesPresent` match the file's actual WX-VIEW findings.

**Files touched:** `src/analyzers/layout.ts`.

**Estimated scope:** M (≈ 200 LOC).

### Task 3b.3 — Tests (`layout.test.ts`, `skin-constants.test.ts`, `analyze-layout-skin-numeric.test.ts`)

**Description:** Unit tests (in-memory SQLite + fixtures) + one integration test on the corpus fixture.

**Files to create:**

`tests/unit/analyzers/skin-constants.test.ts` (≈ 6 tests): every documented skin returns numbers; unknowns fall back to `material` defaults; `DOC_SOURCE` is a non-empty string.

`tests/unit/analyzers/layout.test.ts` (≈ 5 tests):
- `material` skin fixture returns numerics + `numericResolution: 'native'`.
- Resizer fixture: ≥1 node with `resizer` hazard.
- No-skin file: fallback to material + warning.
- Unknown entity: returns `null`.
- View-node count + viewTypesPresent correctness.

`tests/integration/analyze-layout-skin-numeric.test.ts` (≈ 1 test): sweep on corpus (with `with-skin-constants.jsx`) → `buildLayoutModel` invocation → numeric values present and `numericResolution: 'native'`.

**Fixtures (`tests/fixtures/corpus/app/layout/`):**

`with-skin-constants.jsx`:
```jsx
import { webix } from 'webix';

webix.skin.set('material');

const layoutConfig = {
  rows: [
    { view: 'text', id: 'searchInput', label: 'Search', labelWidth: 80 },
    { view: 'button', id: 'submitBtn', value: 'Submit' },
    { view: 'resizer' },
    { id: 'contentArea', rows: [
      { view: 'datatable', id: 'dataGrid' },
      { view: 'pager', id: 'dataPager' },
    ]}
  ]
};
```
- 1 `WX-SKIN` finding (`kind: 'api'`, `data.skinName: 'material'`).
- 2 `WX-LAYOUT` findings (`rows` outer + `rows` inner).
- ≥4 `WX-VIEW` findings including a `resizer`.
- Active skin resolved → numerics present.

`resizer-layout.jsx`:
```jsx
const cfg = {
  rows: [
    { view: 'resizer' },
    { view: 'template', template: '#content#', autoheight: true },
  ],
};
```
- Force the resizer hazard detection path with `autoheight: true` on a sibling.

**Acceptance:**
- [ ] Both fixture files exist.
- [ ] `WX-LAYOUT` and `WX-VIEW` visitors emit findings on each fixture as expected.
- [ ] All 12 unit tests + 1 integration test green.

**Files touched:** 2 fixture files + 3 test files.

**Estimated scope:** S.

### Task 3b.4 — CLI wiring (`src/commands/analyze.ts`)

**Description:** Replace the `E_NOT_IMPLEMENTED_M2` body for the `layout` subcommand.

**Modification sketch:**

```ts
const layout = new Command('layout');
layout
  .description('[M2] Analyze layout structure (numeric skin resolution + hazards)')
  .argument('<target>', 'Target: file:<path> | entity:<id> | bare path/int')
  .option('--cwd <dir>', 'Working directory', process.cwd())
  .option('--format <fmt>', 'Output format: json | table', defaultFormat())
  .action((target: string, opts: Record<string, unknown>) => { /* buildLayoutModel path */ });
analyze.addCommand(layout);
```

**Acceptance:**
- [ ] `dewebix analyze layout tests/fixtures/corpus/app/layout/with-skin-constants.jsx --format json` exits 0 with `numeric.padding` non-null.
- [ ] `dewebix analyze layout id:nonexistent` prints `E_NOT_FOUND` (exit 6).
- [ ] Other four subcommands still stubbed (regression check).

**Files touched:** `src/commands/analyze.ts` (≈ 40 LOC).

**Estimated scope:** S.

## Verification

```bash
npm test -- --grep analyzers/layout
npm test -- --grep analyzers/skin-constants
npm test -- --grep analyze-layout-skin-numeric
npm test
```

Manual smoke:
```bash
dewebix sweep
dewebix analyze layout tests/fixtures/corpus/app/layout/with-skin-constants.jsx --format json | jq '.nodes[0].numeric'
dewebix analyze layout tests/fixtures/corpus/app/layout/resizer-layout.jsx --format json | jq '.nodes[].hazards'
```

## Final exit conditions (3b)

- `dewebix analyze layout` exits 0 on the with-skin-constants fixture with `numericResolution: 'native'`.
- Resizer hazard exposed for the resizer fixture.
- 12 new unit tests + 1 integration test green.
- `skin-constants.ts` documents its source.
- Total now ≥ 593 tests.
