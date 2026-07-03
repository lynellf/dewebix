---
title: Phase 5 — Wire buildFindingId Into Rule Visitors
type: workflow
status: active
source_files:
  - src/util/hashing.ts
  - tests/unit/util/hashing.test.ts
  - docs/dewebix-continuation/m1-phase-5-rule-visitors.md
tags:
  - phase-5
  - rule-visitors
  - finding-id
  - carry-forward
updated_at: 2026-07-03
---
# Summary

Phase 5 rule visitors must use `buildFindingId` (not just `findingIdHash`) to emit stable finding IDs that match the full §9.4 contract.

# Durable knowledge

- `src/util/hashing.ts` exports two functions: `findingIdHash` (returns an 8-char hex suffix) and `buildFindingId` (returns the full `rule:relative-path:8-hex` form per §9.4).
- The Phase 5 spec (task 5.2) references `findingIdHash`, but the §9.4 contract requires the full form with repo-relative path — i.e., `buildFindingId`.
- Rule visitors must construct `FindingIdInputs` (rule, AST path, entity ID) and call `buildFindingId(inputs, repoRelativePath)` to generate the stable finding ID.
- This is a carry-forward requirement from the Phase 4 reviewer; the utility exists and is tested, but no rule visitors yet consume it.

# Evidence

- `src/util/hashing.ts` exports both `findingIdHash` and `buildFindingId` with full JSDoc.
- Phase 5 spec at `docs/dewebix-continuation/m1-phase-5-rule-visitors.md` §5.2 describes Task 5.2 which requires stable IDs using the hashing utility.
- `tests/unit/util/hashing.test.ts` has dedicated test suites for both functions.
- `src/rules/` directory contains only a README.md — no rule visitors exist yet, confirming this is pending.

# Related

- `.okf/pitfalls/decorators-plugin-encoding.md`
- `.okf/workflows/phase5-css-cache-findings.md`