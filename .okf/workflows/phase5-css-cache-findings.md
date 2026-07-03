---
title: Phase 5 — Address CSS Findings Lost on Cache Hit (R19)
type: workflow
status: active
source_files:
  - src/scanners/cache-aware.ts
  - tests/integration/scanners/cache-aware.test.ts
  - docs/dewebix-continuation/phase-4-scanner-framework/phase-4d-orchestration.md
tags:
  - phase-5
  - cache-aware
  - css
  - R19
  - carry-forward
updated_at: 2026-07-03
---
# Summary

The Phase 4 cache-aware scanner never re-scans CSS files on cache hit, meaning CSS findings from those files are effectively lost on subsequent runs. Phase 5 must address this by storing CSS findings alongside hash cache entries.

# Durable knowledge

- The Phase 4 `scanWithCacheSync` implementation returns `status: 'cached'` for unchanged CSS files without re-running the CSS scanner.
- This means CSS findings (`.webix_*` selectors, etc.) are only available on the first scan of a file; on cache hits, `disposition.cssFindings` is undefined and no findings are emitted.
- The Phase 4D plan (R19) documents this as: "CSS findings not preserved across cache hits. Phase 5 stores findings alongside hashes if needed."
- Resolution requires Phase 5 to either (a) store CSS findings in the hash cache alongside the file hash, or (b) always re-scan CSS files even on cache hit (trading performance for correctness).

# Evidence

- `src/scanners/cache-aware.ts` `scanCssFile()` function returns `{ status: 'cached' }` when hash matches, without populating `cssFindings`.
- Integration test `tests/integration/scanners/cache-aware.test.ts` ("CSS files are cached on second run") explicitly asserts `summary.cssScanned === 0` on cache hit and `summary.cached === 1`.
- R19 is documented in `docs/dewebix-continuation/phase-4-scanner-framework/phase-4d-orchestration.md` §2 risk table.

# Related

- `.okf/workflows/phase5-build-finding-id.md`
- `.okf/pitfalls/decorators-plugin-encoding.md`