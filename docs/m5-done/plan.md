# M5-DONE Wrap-up Plan

**Status:** PLAN-READY (initial assessment after `mid-level-planner` handoff)
**Active phase:** M5 stretch (per `docs/dewebix-continuation/m5-stretch.md`).
**Next phase:** M5-DONE — the §8 concluding checks of `m5-stretch.md` (procedural finalization, not new feature work).

---

## 1. Phase verification (user's question)

The user asked which phase the run is in. Verified state:

| Claim | Evidence |
| --- | --- |
| Run is in **M5 stretch**, not M4. | `docs/dewebix-continuation/m5-stretch.md` is the active spec; `.okf/workflows/m5-implementation-status.md` records M5.1–M5.6 as implemented; `spec §18` row `M5 (stretch)` has exit "—". |
| M5 implementation is functionally complete. | 741/741 tests pass, tsc clean (per prior visit 18 report); all M5 commands wired in `src/bin/dewebix.ts`. |
| M5-DONE concluding checks (§8 of `m5-stretch.md`) are **NOT** satisfied. | No `m5-complete` git tag exists; README has no milestone status section; §20 future-work list is unchecked. |
| Both carry-forward items from earlier phases are **already resolved at code level** (R19 + buildFindingId). | See §2. |
| Working tree is dirty. | 40+ untracked files (m4-unblock Phases 1–3 + Phase 5 readiness work) + 8 modified files — none committed. Per `docs/m4-unblock/phases-1-3-plan.md` commit guidance. |

## 2. Carry-forward item resolution (already done in working tree)

### 2.1 `buildFindingId` wiring (`.okf/workflows/phase5-build-finding-id.md`)

- **Resolved.** `src/rules/emit.ts` imports `buildFindingId` from `util/hashing.ts` and produces the full `rule:relative-path:8-hex` form per spec §9.4.
- All rule visitors that emit findings via `emitFinding(...)` automatically satisfy the constraint. No additional rule changes required.
- **`stale_okf_hits`:** `.okf/workflows/phase5-build-finding-id.md` says "src/rules/ contains only a README.md — no rule visitors exist yet." This was true at one point but is now stale; the directory has 26+ visitor files.

### 2.2 CSS findings lost on cache hit / R19 (`.okf/workflows/phase5-css-cache-findings.md`)

- **Resolved.** `src/scanners/cache-aware.ts` populates `disposition.cssFindings` on cache hits; `src/rules/dispatch.ts` and `src/rules/run.ts` thread those findings into `ctx.cssFindings`; `src/rules/wx-css-selector.ts` consumes them.
- Coverage: `tests/unit/scanners/cache-aware.test.ts:141` ("cssFindings is populated for CSS files") + `tests/unit/rules/wx-css-selector.test.ts`.
- R19 closed by code-level evidence; only the commit + tag step remains.

> **No new implementation required for the carry-forwards.** They need verification (regression run) and commit only.

## 3. Open items — what blocks M5-DONE

Mapping each item from the handoff's `open_concerns` to an action:

| # | Item | Disposition | Action |
| --- | --- | --- | --- |
| 1 | `buildFindingId` not wired into rule visitors (per `.okf/workflows/phase5-build-finding-id.md`). | **Resolved at code level** | Verify in regression run; reference in commit message; deprecate the OKF workflow doc to "resolved." |
| 2 | CSS findings lost on cache hit / R19 (per `.okf/workflows/phase5-css-cache-findings.md`). | **Resolved at code level** | Same as #1. |
| 3 | No `m5-complete` git tag. | **Open (procedural)** | Implementer: cut tag after commits land. |
| 4 | README missing milestone status section. | **Open (procedural)** | Implementer: add a "Milestone status" section listing M1–M5. |
| 5 | Missing tests for `watch`, `parity`, `experimental-layout-skeleton`. | **Open (non-blocking)** | Defer. m5-stretch.md §0 marks M5 as no formal acceptance gate; manual smoke + tests are sufficient. |

## 4. Recommended next steps (concrete)

A single `implementer` pass can land everything that's left. Sequence:

1. **Verify carry-forward items resolved** (no new work).
   - `npm run typecheck` (clean).
   - `npm test` (741/741 still green).
   - `npm test -- --grep cssFindings` and `--grep wx-css-selector` — must pass.
   - If any green flips red, stop and re-plan; otherwise proceed.

2. **Commit the working tree** as atomic, well-shaped commits. Use commit guidance from `docs/m4-unblock/plan.md` and `docs/m4-unblock/phases-1-3-plan.md`. Suggested order:
   - Per-rule visitor commits in the order listed in `phases-1-3-plan.md` §"Visitor implementations".
   - `feat(analyzers): wrappers, blast-radius, layout, proxies, styles, graph, dossiers, risk` (single commit if grouped; separate if reviewer prefers).
   - `feat(commands): sweep, watch, parity` and the M5 readiness changes per `phase-5-m5-readiness.md`.
   - `feat(report): help --format json covers M1-M5`.
   - `docs(okf): carry-forwards closed (buildFindingId wired, R19 cssFindings preserved)`.

3. **Update README.md** — add a "Milestone status" section listing M1–M5 with one-line status each (e.g. "M1 ✅ — scanners live", through "M5 ✅ — stretch shipped per `docs/dewebix-continuation/m5-stretch.md` §6"). Keep it short and stable.

4. **Check off `docs/initial-spec.md §20` future-work list** — mark in-scope items as shipped, out-of-scope items as deferred. No functional change; documentation only.

5. **Cut `m5-complete` git tag.**
   - `git tag -a m5-complete -m "M5 stretch shipped: watch, parity, jet, experimental-layout-skeleton, help --format json"` after the README update and final commit land.
   - This satisfies `m5-stretch.md` §8 concluding check #1.

6. **Run `code-reviewer` pass** on the cumulative diff before tagging. If reviewer accepts, proceed to end-of-run.

> The missing tests (#5) are intentionally deferred — M5 has no formal gate per spec §18; the implementer's smoke checks satisfy the §8 manual-smoke requirement.

## 5. Open concerns

- **Budget.** $3.75 of $15.00 remains (~25%). The implementer pass above is small (commit + tag + README edit), well within budget. A code review pass adds ~$0.50–$1.00.
- **Reviewer pass is recommended but optional.** The codebase already passed 741 tests and tsc, and M5 has no formal acceptance gate. A reviewer pass buys confidence on the cumulative diff before the tag.
- **Two OKF workflow docs (`phase5-build-finding-id.md`, `phase5-css-cache-findings.md`) need status flip to "resolved."** The OKF curator will round those up based on the run summary; do not hand-edit them (curator-only edits per role contract).

## 6. Telemetry

- `okf_docs_read`: 5 (m5-implementation-status, phase5-build-finding-id, phase5-css-cache-findings, milestone-ordering, pitfalls/decorators-plugin-encoding).
- `okf_tokens_read`: ~3.5K (estimated).
- `files_scanned_before_okf`: 0.
- `files_scanned_after_okf`: ~25 (initial-spec.md, m5-stretch.md, m4-unblock plan + phases, phases-1-3-plan.md, src/rules/emit.ts, src/util/hashing.ts, src/scanners/cache-aware.ts, src/rules/{types,dispatch,run,wx-css-selector}.ts, tests/integration/scanners/cache-aware.test.ts, tests/unit/scanners/cache-aware.test.ts, README.md, plus git history/status checks).
- `repo_scan_tokens_before_okf`: unknown.
- `repo_scan_tokens_after_okf`: ~12K (estimated).
- `planner_cost_before_okf`: unknown.
- `planner_cost_after_okf`: ~$0.30 (estimated).
- `stale_okf_hits`: 1 (phase5-build-finding-id.md doc says `src/rules/` is empty — stale as of the rule-catalog landing).
- `missing_okf_hits`: 0.
