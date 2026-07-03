---
title: Decorators Plugin Encoding (Babel Parser)
type: pitfall
status: active
source_files:
  - src/scanners/parser-options.ts
  - tests/unit/scanners/parser-options.test.ts
tags:
  - babel
  - parser
  - decorators
  - plugin-configuration
updated_at: 2026-07-03
---
# Summary

`@babel/parser` 7.x renamed the legacy decorators plugin from `'decorators-legacy'` (used in the spec) to `'decorators'` with the legacy mode encoded as `decoratorsBeforeExport: false` in the options object.

# Durable knowledge

- The encoding `['decorators', { decoratorsBeforeExport: false }]` is semantically equivalent to the spec's `'decorators-legacy'` label.
- Do NOT revert to the literal string `'decorators-legacy'` — `@babel/parser` will throw `Unknown plugin: decorators-legacy`.
- If future maintainers need stage-3 decorators, use `'decorators'` with `decoratorsBeforeExport: true`, or `'decorators-2'` — but that requires a spec-level decision.
- The plugin list in `BABEL_PARSER_OPTIONS` is frozen to prevent accidental mutation.

# Evidence

- `src/scanners/parser-options.ts` contains a maintainer note documenting the rename and the correct encoding.
- Phase 4 plan-reviewer NIT 3 flagged this as a minor pitfall; the resolution is recorded in `docs/dewebix-continuation/phase-4-scanner-framework/phase-4b-walker-and-parser.md` §1.
- The test `tests/unit/scanners/parser-options.test.ts` asserts `'decorators'` is present in the plugin list (not `'decorators-legacy'`).

# Related

- `.okf/workflows/phase5-build-finding-id.md`