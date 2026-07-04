# Phase 1 — Rule Registry + First Three M4-Critical Visitors

## Goal

Stand up `src/rules/registry.ts` and three visitor skeletons (`WX-PROXY-DEF`, `WX-PROXY-URL`, `WX-AJAX`) that produce stable findings for the proxy analyzer in Phase 3. Unblocks the proxy codemod's `--endpoints` source.

## Scope

In:
- `src/rules/registry.ts`
- `src/rules/types.ts` (visitor signature + finding shape)
- `src/rules/wx-proxy-def.ts`
- `src/rules/wx-proxy-url.ts`
- `src/rules/wx-ajax.ts`
- `src/rules/finding-schemas.ts` (data-json contract)
- 4 unit tests

Out:
- remaining 13 visitors (Phase 3)
- analyzer code (Phases 2 + 3)
- codemod integration (Phase 4)

## Files to create

```
src/rules/types.ts                # Visitor interface, VisitorContext, helpers
src/rules/registry.ts             # runVisitors(file, parseResult, source)
src/rules/wx-proxy-def.ts         # webix.proxy.X = {...}  /  $proxy: true
src/rules/wx-proxy-url.ts         # "prefix->url" string literals
src/rules/wx-ajax.ts              # webix.ajax() chains
src/rules/finding-schemas.ts      # ruleId → data-shape interface registry
tests/unit/rules/registry.test.ts
tests/unit/rules/wx-proxy-def.test.ts
tests/unit/rules/wx-proxy-url.test.ts
tests/unit/rules/wx-ajax.test.ts
```

## Visitor signature

Per spec D2, visitor inputs are `(parseResult, source, ctx)` — source is a
separate explicit parameter so visitors can produce verbatim source slices
(spec §6.4 transform-body reproduction) without re-reading the file.

```ts
// src/rules/types.ts
import type { ParseSuccess } from '../../scanners/parser.js';
import type { FindingInsert } from '../../index/types.js';

export interface VisitorContext {
  /** Repository-relative path to the file (POSIX-slash). */
  repoRelPath: string;
  /** Auto-assigned entity discriminator (e.g. fileId-as-string for single-file visitors). */
  entityId: string;
}

export interface Visitor {
  /** Rule identifier, e.g. 'WX-PROXY-DEF'. */
  ruleId: string;
  /** Per spec D2: (parseResult, source, ctx) → FindingInsert[]. */
  visit(parseResult: ParseSuccess, source: string, ctx: VisitorContext): FindingInsert[];
}

/** Helper: compute full §9.4 finding ID for a visitor emission. */
export function makeFindingId(
  ruleId: string,
  astPath: readonly (string | number)[],
  entityId: string,
  repoRelPath: string,
): string {
  // Re-export buildFindingId with the visitor's rule, path, and entity ID.
  return `${ruleId}:${repoRelPath.replace(/\\/g, '/')}:${pathHash(ruleId, astPath, entityId)}`;
}

function pathHash(
  rule: string,
  astPath: readonly (string | number)[],
  entityId: string,
): string {
  const payload = `${rule}\u0000${astPath.join('.')}\u0000${entityId}`;
  // 8-char hex suffix via SHA1, same algorithm as buildFindingId.
  // Importing directly is preferable; see registry.ts for the link.
  return ''; // filled by buildFindingId below
}
```

> **Note:** use `buildFindingId({ rule, astPath, entityId }, repoRelPath)` from `src/util/hashing.ts` directly — do not duplicate the hashing logic. The signature above is illustrative only; the actual implementation calls `buildFindingId`.

## Registry

```ts
// src/rules/registry.ts
import type { ParseSuccess } from '../scanners/parser.js';
import type { FindingInsert } from '../index/types.js';
import { wxProxyDef } from './wx-proxy-def.js';
import { wxProxyUrl } from './wx-proxy-url.js';
import { wxAjax } from './wx-ajax.js';
import type { Visitor, VisitorContext } from './types.js';

/** All registered visitors. Add new wx-*.ts visitors here in their own commit. */
export const visitors: readonly Visitor[] = [
  wxProxyDef,
  wxProxyUrl,
  wxAjax,
  // Phase 2: wxWrapper.
  // Phase 3 (13): id-def, id-ref, id-ref-member, css-selector, css-prop,
  //               skin, ui-root, view, locale, html-helper, misc-global,
  //               proto, proto-use.
];

/**
 * Run all registered visitors against a parsed file.
 * `source` is passed as a separate parameter (not via ctx) so visitors can
 * emit verbatim source slices for findings (spec §6.4).
 */
export function runVisitors(
  ctx: VisitorContext,
  parseResult: ParseSuccess,
  source: string,
): FindingInsert[] {
  const out: FindingInsert[] = [];
  for (const v of visitors) {
    out.push(...v.visit(parseResult, source, ctx));
  }
  return out;
}
```

## Visitor implementations

### `wx-proxy-def.ts`
- Detect: `webix.proxy.<name> = { ... }`; `webix.proto({ ... $proxy: true ... })`; plain objects with `$proxy: true` (parser-side heuristic: assignment LHS matches `webix\.proxy\.\w+` or property `$proxy: true`).
- Extract: `name` (string after `webix.proxy.`); presence of `load`/`save`/`result` functions; approximate range.
- For function-valued members (`load`/`save`/`result`), capture `source.slice(spanStart, spanEnd)` into `data_json.transformBody` so the proxy analyzer can reproduce it verbatim (spec §6.4).
- `data_json`: `{ name, hasLoad, hasSave, hasResult, spanStart, spanEnd, transformBody? }`.
- Implementation: `visit(parseResult, source, ctx)` uses `source` directly (no `ctx.source` access).

### `wx-proxy-url.ts`
- Detect: string literals matching `"<prefix>-><rest>"` in `url:`, `save:`, `load(`, or `webix.ajax(` arguments.
- Built-in prefixes: `rest`, `json`, `post`, `binary`, `offline`, `custom`, `touch`, `cache`.
- `data_json`: `{ prefix, target, context: 'url'|'save'|'load'|'ajax' }`.

### `wx-ajax.ts`
- Detect: call expressions `webix.ajax(...)` or `webix.ajax.\$\<verb\>(...)` (`.get`, `.post`, `.put`, `.del`).
- Extract: verb, first string URL argument if literal.
- `data_json`: `{ verb, url, sync: boolean }`.

## Test plan

```ts
// tests/unit/rules/wx-proxy-def.test.ts
- detects webix.proxy.foo = {...} assignment
- detects object with $proxy: true
- emits one finding per definition site
- findingId matches ^WX-PROXY-DEF:path:8-hex$
- data_json round-trips JSON
```

Pattern repeats for `wx-proxy-url` and `wx-ajax`.

```ts
// tests/unit/rules/registry.test.ts
- runVisitors returns empty for parseable source with no webix code
- runVisitors emits Findings from all 3 visitors
- runVisitors produces deterministic IDs (same input → same output)
- registry exports all 3 visitors
```

## Verification

```bash
npm test -- --grep rules
npm test                              # full regression
```

## Acceptance criteria

- [ ] `src/rules/registry.ts` exports `runVisitors(...)`.
- [ ] Three visitors implemented; each with ≥3 unit tests.
- [ ] All emitted findings pass `buildFindingId` regex `^WX-[A-Z\-]+:relpath:[a-f0-9]{8}$`.
- [ ] No M4 codemod regressions (existing tests stay green).

## Commit guidance

```
build(rules): registry + types + finding-schemas
feat(rules): WX-PROXY-DEF, WX-PROXY-URL, WX-AJAX visitors + tests
```
