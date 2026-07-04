# Phase 3e — `risk` Analyzer + Factors + File Roll-up + `--fail-on` Gate

**Goal:** Land `src/risk/{factors,file-rollup}.ts` + `src/analyzers/risk.ts`. Wire `dewebix analyze risk` to the new implementation including the `--fail-on` opt-in gate. Factor model implements §10.1; file roll-up implements §10.2 with bands at 0/21/46/71.

**Sequence:** Fifth and final sub-phase. Standalone — does not depend on 3a/3b/3c/3d. Closes Phase 3.

## Tasks

### Task 3e.1 — `src/risk/factors.ts`

**File to create:** `src/risk/factors.ts`

**Implementation outline (matches the §10.1 additive table byte-for-byte):**

```ts
/**
 * §10.1 Entity/path risk factors. Per-factor increment table (additive, clamped):
 *
 *   factor token                     | increment
 *   ---------------------------------+-----------
 *   proto-lifecycle                  | +2
 *   leaky-wrapper:L1                 | +1
 *   leaky-wrapper:L2                 | +2
 *   leaky-wrapper:L3                 | +3
 *   registry-fanout (3+ refFiles)    | +1
 *   registry-fanout (8+ refFiles)    | +2 (replaces +1, not additive)
 *   sync-chain                       | +1 per chain, capped +2
 *   custom-proxy-transform           | +1
 *   css-internal                     | +1
 *   layout-hazard                    | +1
 *   dynamic-id                       | +1
 *   template-embedded-handlers       | +1
 *
 * Final risk = clamp(sum, 0, 5).
 */

export type RiskFactorToken =
  | 'proto-lifecycle'
  | 'leaky-wrapper'
  | 'registry-fanout'
  | 'sync-chain'
  | 'custom-proxy-transform'
  | 'css-internal'
  | 'layout-hazard'
  | 'dynamic-id'
  | 'template-embedded-handlers';

export interface FactorContext {
  hasProtoLifecycleOverride: boolean;        // WX-PROTO with $setSize/$getSize/render override
  wrapperLevel: 'L0' | 'L1' | 'L2' | 'L3' | 'unknown' | null;
  externalRefFileCount: number;
  syncChainCrossModuleEdges: number;
  hasCustomProxyTransform: boolean;
  hasCssInternalSelector: boolean;
  hasLayoutHazard: boolean;
  hasDynamicIdRef: boolean;
  hasTemplateEmbeddedHandler: boolean;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function computeRisk(ctx: FactorContext): 0 | 1 | 2 | 3 | 4 | 5 {
  let n = 0;

  if (ctx.hasProtoLifecycleOverride) n += 2;

  if (ctx.wrapperLevel === 'L1') n += 1;
  else if (ctx.wrapperLevel === 'L2') n += 2;
  else if (ctx.wrapperLevel === 'L3') n += 3;

  if (ctx.externalRefFileCount >= 8) n += 2;
  else if (ctx.externalRefFileCount >= 3) n += 1;

  n += Math.min(ctx.syncChainCrossModuleEdges, 2);

  if (ctx.hasCustomProxyTransform) n += 1;
  if (ctx.hasCssInternalSelector) n += 1;
  if (ctx.hasLayoutHazard) n += 1;
  if (ctx.hasDynamicIdRef) n += 1;
  if (ctx.hasTemplateEmbeddedHandler) n += 1;

  return clamp(n, 0, 5) as 0 | 1 | 2 | 3 | 4 | 5;
}

export function explainFactors(ctx: FactorContext): RiskFactorToken[] {
  const tokens: RiskFactorToken[] = [];
  if (ctx.hasProtoLifecycleOverride) tokens.push('proto-lifecycle');
  if (ctx.wrapperLevel === 'L1' || ctx.wrapperLevel === 'L2' || ctx.wrapperLevel === 'L3') tokens.push('leaky-wrapper');
  if (ctx.externalRefFileCount >= 3) tokens.push('registry-fanout');
  if (ctx.syncChainCrossModuleEdges > 0) tokens.push('sync-chain');
  if (ctx.hasCustomProxyTransform) tokens.push('custom-proxy-transform');
  if (ctx.hasCssInternalSelector) tokens.push('css-internal');
  if (ctx.hasLayoutHazard) tokens.push('layout-hazard');
  if (ctx.hasDynamicIdRef) tokens.push('dynamic-id');
  if (ctx.hasTemplateEmbeddedHandler) tokens.push('template-embedded-handlers');
  return tokens;
}
```

**Acceptance:**
- [ ] `computeRisk({...zero}) === 0`.
- [ ] `computeRisk({...all maxed}) === 5`.
- [ ] Per-factor unit tests pin each token's increment (e.g., `hasLayoutHazard: true` and everything else false returns `1`).

**Files touched:** `src/risk/factors.ts`.

**Estimated scope:** XS.

### Task 3e.2 — `src/risk/file-rollup.ts`

**File to create:** `src/risk/file-rollup.ts`

**Implementation outline (matches §10.2 additive table):**

```ts
/**
 * §10.2 Per-file risk roll-up.
 *
 * Signals and points:
 *   Direct webix.ui(...) layout          | +15
 *   Nested rows/cols/cells               | +10
 *   webix.protoUI(...)                   | +25
 *   Global $$() usage                    | +10
 *   Webix event API usage                | +8
 *   Data loading (url/save/proxy/REST/DP)| +15
 *   CSS targeting .webix_*               | +12
 *   React wrapper around Webix           | +10
 *   Imperative DOM mutation near Webix   | +10
 *   Unknown/dynamic config               | +10
 *   File has tests                       | -10
 *   Webix isolated behind one boundary   | -10
 *   Data fetching already abstracted     | -8
 *   Styling already externalized         | -5
 *
 * Bands: 0..20 low, 21..45 medium, 46..70 high, 71..100 critical.
 * Final score = clamp(sum, 0, 100).
 */

export type FileRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface FileRollupContext {
  directWebixUiLayout: boolean;
  nestedLayoutContainers: boolean;
  protoUiCount: number;
  globalDollarRefs: number;
  webixEventApiUsage: boolean;
  dataLoadingSignals: boolean;
  cssInternalTargets: number;
  reactWrapperAroundWebix: boolean;
  imperativeDomNearWebix: boolean;
  unknownDynamicConfig: boolean;
  fileHasTests: boolean;
  webixIsolatedBehindBoundary: boolean;
  dataFetchAlreadyAbstracted: boolean;
  stylingAlreadyExternalized: boolean;
}

export interface FileRollup {
  filePath: string;
  totalFindings: number;
  fileRiskScore: number;
  fileRiskLevel: FileRiskLevel;
  signalCounts: {
    protoUiCount: number;
    webixUiCount: number;
    wrapperCount: number;
    layoutDepth: number;
    dataProxyCount: number;
    styleHookCount: number;
    eventCount: number;
  };
  recommendedStrategy: 'strangler' | 'scaffold' | 'replace' | 'inline' | null;
}

export function rollupFileRisk(filePath: string, ctx: FileRollupContext, signalCounts: FileRollup['signalCounts']): FileRollup { /* … */ }

export function classifyBand(score: number): FileRiskLevel {
  if (score <= 20) return 'low';
  if (score <= 45) return 'medium';
  if (score <= 70) return 'high';
  return 'critical';
}
```

Recommended-strategy heuristic (matches §17 acceptance in spec):
- `L2/L3 wrapper present` → `strangler`.
- `protoUiCount >= 1` AND `layoutDepth >= 2` → `inline`.
- `reactWrapperAroundWebix` → `scaffold`.
- else → `replace`.

**Acceptance:**
- [ ] `classifyBand(0) === 'low'`, `classifyBand(20) === 'low'`, `classifyBand(21) === 'medium'`, `classifyBand(45) === 'medium'`, `classifyBand(46) === 'high'`, `classifyBand(70) === 'high'`, `classifyBand(71) === 'critical'`, `classifyBand(100) === 'critical'`.
- [ ] `rollupFileRisk({...}, signalCounts)` with all-positive signals returns `>= 100` (clamped), all-negative returns `0`.
- [ ] Recommended-strategy tests pin each branch.

**Files touched:** `src/risk/file-rollup.ts`.

**Estimated scope:** S.

### Task 3e.3 — `src/analyzers/risk.ts`

**File to create:** `src/analyzers/risk.ts` (≈ 80 LOC)

**Implementation outline:**

```ts
import type Database from 'better-sqlite3';
import { computeRisk, type FactorContext } from '../risk/factors.js';
import { rollupFileRisk, type FileRollup, classifyBand } from '../risk/file-rollup.js';

export interface RiskAnalyzerResult {
  scope: 'file' | 'entity';
  fileRisk: FileRollup | null;
  entityRisk: {
    factorTokens: string[];
    score: 0 | 1 | 2 | 3 | 4 | 5;
    band: 'low' | 'medium' | 'high' | 'critical';
  } | null;
}

export function buildRiskForFile(db: Database.Database, filePath: string): RiskAnalyzerResult { /* … */ }
export function buildRiskForEntity(db: Database.Database, entityId: number): RiskAnalyzerResult | null { /* … */ }
```

**Algorithm:**
1. **File mode:** find file row by path, count findings grouped by rule (`protoUiCount`, `webixUiCount`, `wrapperCount`, etc.); assemble `FactorContext` flags; call `rollupFileRisk(...)`.
2. **Entity mode:** find entity row, collect entity's findings, assemble `FactorContext` (e.g., `wrapperLevel` from `classifyOne(...)`; `hasCssInternalSelector` from any `WX-CSS-SELECTOR` matching `SELECTOR_TO_VIEWS` for the entity's viewType); call `computeRisk(...)` and `classifyBand(...)`.

**Acceptance:**
- [ ] `buildRiskForFile(db, <file-with-L2-wrapper>)` returns `fileRiskScore >= 40` (a non-low score; L2 + many findings).
- [ ] `buildRiskForFile(db, <empty-corpus>)` returns `fileRiskScore === 0` and `fileRiskLevel === 'low'`.
- [ ] `buildRiskForEntity(db, <view entity with css-hook>)` returns entity risk with `css-internal` token present.

**Files touched:** `src/analyzers/risk.ts`.

**Estimated scope:** S.

### Task 3e.4 — Tests (`factors.test.ts`, `file-rollup.test.ts`, `risk.test.ts`, `analyze-risk-fail-on.test.ts`)

**Files to create:**

`tests/unit/risk/factors.test.ts` (≈ 11 tests):
- Zero-input: score `0`.
- Each factor individually: pin the increment.
- Maxed-out: score `5` (clamped).
- `leaky-wrapper:L3` vs `L2` vs `L1` increment.
- `externalRefFileCount` edge cases (2 → no increment; 3 → +1; 8 → +2).
- `syncChainCrossModuleEdges` capped at 2.
- `explainFactors(...)` returns the right token list.

`tests/unit/risk/file-rollup.test.ts` (≈ 6 tests):
- Boundary bands at 0, 20, 21, 45, 46, 70, 71, 100.
- All-negative → 0.
- All-positive → clamped at 100.
- Recommended-strategy each branch.

`tests/unit/analyzers/risk.test.ts` (≈ 4 tests):
- `buildRiskForFile` returns 0 for empty file.
- `buildRiskForFile` non-zero for L2-fixture file.
- `buildRiskForEntity` returns factor tokens (with mock `FactorContext`).
- `buildRiskForEntity` returns null for unknown entity.

`tests/integration/analyze-risk-fail-on.test.ts` (≈ 1 test):
- Sweep corpus (incl. L2 + many-finding fixtures).
- `dewebix analyze risk --file <low-risk empty fixture> --fail-on 1` exits **0**.
- `dewebix analyze risk --file <registry-leaky-wrapper fixture> --fail-on 1` exits **1**.

**Acceptance:**
- [ ] 22 tests green (≈11 + 6 + 4 + 1).
- [ ] Boundary tests pin every band transition (0/21/46/71).
- [ ] `--fail-on` gate exits 1 at threshold.

**Files touched:** 4 test files.

**Estimated scope:** M.

### Task 3e.5 — CLI wiring (`src/commands/analyze.ts`)

Replace the `E_NOT_IMPLEMENTED_M2` body for the `risk` subcommand:

```ts
const risk = new Command('risk');
risk
  .description('[M2] Run risk assessment on files / entities')
  .argument('<target>', 'Target: file:<path> | entity:<id> | bare path/int')
  .option('--cwd <dir>', 'Working directory', process.cwd())
  .option('--fail-on <n>', 'Exit 1 when score >= n (0..100)', '0')
  .option('--format <fmt>', 'Output format: json | table', defaultFormat())
  .action((target, opts) => {
    const db = openStore(/* … */);
    try {
      const resolved = resolveTarget(db, target);
      let result: RiskAnalyzerResult | null = null;
      if (resolved.kind === 'file') result = buildRiskForFile(db, resolved.path);
      else if (resolved.kind === 'entity') result = buildRiskForEntity(db, resolved.entityId);

      if (!result) { /* E_NOT_FOUND */ }
      console.log(JSON.stringify(result, null, 2));

      const failOn = parseInt(opts['fail-on'] ?? '0', 10);
      const score = result.fileRisk?.fileRiskScore ?? (result.entityRisk?.score ?? 0) * 20;  // entity 0..5 → 0..100 via *20
      if (failOn > 0 && score >= failOn) process.exit(1);
    } finally { db.close(); }
  });
analyze.addCommand(risk);
```

**Acceptance:**
- [ ] `dewebix analyze risk --file <empty fixture> --fail-on 1` exits 0.
- [ ] `dewebix analyze risk --file <L2 fixture> --fail-on 1` exits 1.
- [ ] Other four subcommands still stubbed (regression check).

**Files touched:** `src/commands/analyze.ts` (≈ 50 LOC).

## Verification

```bash
npm test -- --grep risk/factors
npm test -- --grep risk/file-rollup
npm test -- --grep analyzers/risk
npm test -- --grep analyze-risk-fail-on
npm test
```

Manual smoke:
```bash
dewebix sweep
dewebix analyze risk --file tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx --format json
dewebix analyze risk --file tests/fixtures/corpus/app/wrappers/registry-leaky-wrapper.jsx --fail-on 1
echo "exit: $?"    # → 1
dewebix analyze risk --file tests/fixtures/corpus/app/wrappers/sealed-wrapper.jsx --fail-on 1
echo "exit: $?"    # → 0
```

## Final exit conditions (Phase 3 close)

- All 5 analyzers live + tested.
- `dewebix analyze {blast-radius,layout,styles,graph,risk}` no longer return `E_NOT_IMPLEMENTED_M2`.
- Factor table unit-tested (each factor pinned).
- File rollup bands tested at 0/20/21/45/46/70/71/100.
- `--fail-on` gate exits 1 at threshold, 0 below.
- All five subcommands honor the established CLI shape (`try/finally`, `openStore`, exit codes 5/6/4/0).
- 577 baseline + ≥ 33 new tests → ≥ 610 tests green.

## Commit guidance (final close)

```
feat(risk): factors.ts (9 tokens; clamped 0..5)
test(risk): factors unit tests (one per token)
feat(risk): file-rollup.ts (§10.2 signals + band function)
test(risk): file-rollup boundary tests at 0/21/46/71
feat(analyzers): risk.ts (file + entity modes)
test(analyzers): risk unit tests
feat(commands): wire analyze risk (--file; --fail-on gate)
test(integration): analyze-risk-fail-on exits at threshold
```
