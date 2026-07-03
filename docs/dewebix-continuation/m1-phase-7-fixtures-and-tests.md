# Phase 7 (M1-finish) — Fixtures & Snapshot Tests

**Goal:** Land the `tests/fixtures/corpus/` M1-lite corpus, the recall-audit integration test, reporter snapshots, and CI coverage gates. By the end, AC-1 … AC-12 from `archive/dewebix-m1/spec.md` §4 are demonstrably green.

**Reuses:** `docs/archive/dewebix-m1/phase-7-fixtures-and-tests.md` is the canonical work breakdown; this file re-states and adapts.

---

## 0. Assumptions

1. **Corpus size: 6 fixtures** for M1 (lite). Full §17 corpus grows across M2-M4.
2. **`expected-findings.json`** is the recall-audit ground truth. Regenerated only via explicit script + review.
3. **Coverage gates** apply to `src/scanners/**`, `src/rules/**`, `src/index/**` from this phase forward. Other modules unrestricted in M1.
4. **CI matrix** in `.github/workflows/ci.yml` already exists per archive §3.1; we extend it with coverage upload.

---

## 1. Scope

### In — fixture corpus (committed)

`tests/fixtures/corpus/`:

```
corpus/
  app/
    src/
      boot.js                 # WX-IMPORT
      layout.js               # WX-UI-ROOT + nested WX-VIEW
      ids.js                  # WX-ID-DEF + WX-ID-REF
      collections.js          # WX-COLLECTION
      dynamic.js              # WX-UI-ROOT with computed config (DYNAMIC_CONFIG warning)
      global_dollar.js        # window.$$ usage (WX-ID-REF w/ low confidence)
    styles/
      overrides.css           # WX-CSS-SELECTOR
    legacy/
      old.min.js              # intentionally non-parseable
  README.md                   # lists which §17 nice-to-haves each file exercises
  expected-findings.json      # ground truth (counts per file per rule)
```

### In — integration tests

- `tests/integration/recall-audit.test.ts` — for each `{file, rule}`, grep-generated candidates must be a subset of `dewebix sweep --full --format json` findings for that file+rule.
- `tests/integration/store-scan-roundtrip.test.ts` — sweep + open another handle + verify byte-equal index contents.
- `tests/integration/cli/cli-smoke.test.ts` — full happy-path: init → sweep → inventory → cache clear.

### In — coverage gates

- `vitest.config.ts` already declares thresholds (per current `vitest.config.ts`). This phase verifies they hold once the modules land.
- CI uploads `coverage/` artifact for review.

### In — documentation

- `README.md` updated with: install, `dewebix init && dewebix sweep`, full M1 usage section, troubleshooting (`better-sqlite3` build errors).
- `examples/dewebix.config.json` — sample.

---

## 2. File-level decomposition

```
tests/
  fixtures/
    corpus/
      app/
        src/
          boot.js
          layout.js
          ids.js
          collections.js
          dynamic.js
          global_dollar.js
        styles/
          overrides.css
        legacy/
          old.min.js
      README.md
      expected-findings.json
  integration/
    recall-audit.test.ts
    store-scan-roundtrip.test.ts
    cli/cli-smoke.test.ts
examples/
  dewebix.config.json
.github/
  workflows/
    ci.yml                   # verify coverage upload step + matrix
README.md                    # usage + troubleshooting
```

---

## 3. Acceptance criteria

Mapped to `archive/dewebix-m1/spec.md` §4:

- [ ] **AC-1** `npm ci && npm run lint && npm test && npm run build` green on Node 20 and 22 (CI matrix).
- [ ] **AC-2** `dewebix --version` prints; `dewebix --help` lists M1 commands; `dewebix help --format json` emits JSON schemas.
- [ ] **AC-3** Against corpus: `dewebix init` produces a valid config; second `init` is a no-op (already passing; corpus is a fresh dir so the test still passes).
- [ ] **AC-4** `dewebix sweep` (cold) exits 0; summary has nonzero counts for each of the 7 M1 rules; ≥1 entity each of `view` / `widget_id` / `collection` / `style_rule`.
- [ ] **AC-5** `dewebix sweep --incremental` (2nd invocation, unchanged) skips all files; `skipped:` count == file count; finishes ≤ 1s on corpus.
- [ ] **AC-6** `dewebix inventory --kind view --format json` byte-stable.
- [ ] **AC-7** Recall audit green: every grep candidate for the 7 M1 rules is a subset of sweep findings.
- [ ] **AC-8** `legacy/old.min.js` appears in `meta.skippedFiles` with `parse-error` reason; sweep does not crash.
- [ ] **AC-9** `dewebix doctor` exits 0 on corpus; exits 2 if sqlite fails to load.
- [ ] **AC-10** Coverage ≥ 80% lines on `src/scanners`, `src/rules`, `src/index` (enforced by `vitest --coverage`).
- [ ] **AC-11** Two consecutive `dewebix sweep` invocations on unchanged tree produce byte-identical findings + entities JSON.
- [ ] **AC-12** All §16 safety constraints: only writes to `.dewebix/`; `.gitignore` honored; parse-failures → skipped files.

## Verification

```bash
npm ci
npm run lint
npm test
npm run build
node dist/bin/dewebix.js --version
node dist/bin/dewebix.js sweep --help
node dist/bin/dewebix.js sweep
node dist/bin/dewebix.js inventory --kind view --format json
```

---

## 4. Tasks

### Task 7.1 — Fixture corpus

**Description:** Create the 6-fixture corpus. Each file exercises one or two M1 rules; `README.md` enumerates the coverage.

**Acceptance:**
- [ ] All listed files exist.
- [ ] `expected-findings.json` contains expected counts per file per rule.
- [ ] `legacy/old.min.js` is intentionally non-parseable.

**Files touched:** `tests/fixtures/corpus/...` (whole tree), `README.md` corpus.

### Task 7.2 — Recall-audit test

**Description:** For each rule, grep the corpus for known good sites using deterministic regexes. For each grep site, assert that `sweep --full --format json` reports at least one finding within ±2 line numbers of the grep hit. Use a per-rule grep manifest committed to the test file (not external — self-contained).

**Acceptance:**
- [ ] Test passes on corpus.
- [ ] Test fails if a rule is silently removed (negative sanity test).

**Files touched:** `tests/integration/recall-audit.test.ts`.

### Task 7.3 — End-to-end integration tests

**Description:** Three commits. Each one a separate test file. They cover: store+scan roundtrip; CLI init→sweep→inventory→cache clear; sweep → handle-reopen sees same data.

**Acceptance:**
- [ ] All three test files green.
- [ ] No real-time dependencies, no shared state.

**Files touched:** `tests/integration/{store-scan-roundtrip,cli/cli-smoke}.test.ts`.

### Task 7.4 — Coverage gate enforcement

**Description:** `vitest.config.ts` already declares thresholds; this phase verifies they hold. Adjust thresholds only if justified by `coverage/html/index.html` inspection.

**Acceptance:**
- [ ] `npm test --coverage` exits 0.
- [ ] CI fails when a covered module crosses below threshold.

**Files touched:** `vitest.config.ts`, `.github/workflows/ci.yml` (add coverage upload step).

### Task 7.5 — Documentation

**Description:** Update `README.md` with usage examples + troubleshooting. Add `examples/dewebix.config.json`.

**Acceptance:**
- [ ] README has `Usage` section + `Troubleshooting` section.
- [ ] `examples/dewebix.config.json` is a valid copy of the corpus's committed config.

**Files touched:** `README.md`, `examples/dewebix.config.json`.

---

## 5. Checkpoint (post-Phase-7)

- [ ] All 12 ACs from `archive/dewebix-m1/spec.md` §4 satisfied.
- [ ] CI green on Node 20 + 22.
- [ ] Coverage gates hit.
- [ ] `dewebix sweep && dewebix inventory && dewebix doctor && dewebix cache clear` all exit 0 on a fresh corpus.
- [ ] README has user-facing install + usage + troubleshooting.

## 6. Commit guidance

- Commit 1: `test(fixtures): M1-lite corpus + expected-findings.json`.
- Commit 2: `test(integration): recall-audit test (grep ⊆ sweep)`.
- Commit 3: `test(integration): store-scan-roundtrip + cli-smoke`.
- Commit 4: `chore(coverage): verify vitest config holds; CI upload step`.
- Commit 5: `docs(readme): usage + troubleshooting; add examples/`.

---

## 7. M1-DONE Concluding Checks

- [ ] All M1 commands no longer emit `E_NOT_IMPLEMENTED_M1`.
- [ ] Full `npm ci && npm run lint && npm test && npm run build` runs clean on Node 20 and 22 (CI).
- [ ] Tag `m1-complete` is cut on green main; archive the M1 plan doc references under `docs/archive/dewebix-m1/` (already there).
- [ ] Update top-level `README.md` to mark M1 complete and link forward to `docs/dewebix-continuation/`.
- [ ] Hand off to M2 phase (`m2-analyzers-brief-explain.md`).
