# Phase 2 — Configuration & `init`

**Goal:** Implement the `dewebix.config.json` schema (per spec §15, M1 subset), the typed loader, and the `dewebix init` command that probes the repo and writes a valid config (idempotent, refuses to clobber without `--force`).

## Scope

In:

- `src/config/schema.ts` — TypeScript types matching §15 schema + manual runtime validator.
- `src/config/loader.ts` — finds `dewebix.config.json` walking up from `-C`/cwd; honors `--config <path>`.
- `src/config/defaults.ts` — the default values from §15 (vanilla-first targets; `react.version: 18`; known wrapper names from spec §15; `webix.version: "auto"`; `aliases: "auto"`).
- `src/config/probe.ts` — repo probing: detect Webix entry style (`import` / `require` / `window.webix` global), scan JS/TS files for wrapper-name candidates, suggest `wrapperHints` and `knownReactWrapperNames`.
- `src/commands/init.ts` — implements `dewebix init`. Refuses to overwrite unless `--force`. Skips files that have a top-of-file `// managed by dewebix init` marker.
- Tests: schema validation (positive + negative), loader precedence (CLI `--config` > `DEWEBIX_CONFIG` env > cwd walk-up), probe correctness against mini-fixtures, `init` idempotence, `init --force` overwrite behavior, `init` exit code 2 on bad existing config.

Out (deferred):

- `aliases: "auto"` reading `tsconfig.json` `paths` (M2 — needs alias resolution we don't need yet).
- `webix.version` dist-banner detection (M2).
- Live-edit, hot reload (never).

## Acceptance criteria

- [ ] `dewebix init` in an empty directory creates `dewebix.config.json` with the §15 defaults.
- [ ] `dewebix init` in a directory that *already has* a `dewebix.config.json` exits 0 with a message (`config already exists, use --force to overwrite`); the file is unmodified (byte-identical).
- [ ] `dewebix init --force` rewrites the file.
- [ ] `--config /path/to/anywhere.json` reads from that path; `--config` with a missing file exits 2 (`E_CONFIG`).
- [ ] An environment variable `DEWEBIX_CONFIG=<path>` is honored if `--config` is not given (this is a small but useful ergonomic — confirm in spec §15 or raise during plan-review).
- [ ] Unknown keys produce `E_CONFIG` exit code 2 with a JSON error envelope (§9.3).
- [ ] Probe produces non-empty `wrapperHints` when the temp repo contains a file matching `**/*Wrapper*.{js,jsx,ts,tsx}`.
- [ ] Probe produces non-empty `webixGlobals` whenever `package.json` lists `webix` (already lists by default) or any `.js` file references `window.webix`.
- [ ] Loader precedence test: `--config A` beats `DEWEBIX_CONFIG=B` beats cwd-discovered `dewebix.config.json`.
- [ ] Probe correctly detects entry style: produces `{"entry": "module"}` if `import webix from 'webix'` exists; `{"entry": "global"}` if `window.webix` exists.

## Verification

Unit + integration:

```bash
npm test -- --grep 'config'
```

Integration test script (committed under `tests/integration/config.test.ts`):

1. Create a temp dir with a stub `package.json` and one JS file containing `import 'webix'`.
2. Spawn `node dist/bin/dewebix.js init` with that temp dir as cwd.
3. Read the resulting `dewebix.config.json`; assert shape matches schema; assert `webixGlobals` includes `webix` and `$$`.
4. Re-run `init`; assert exit 0 and file byte-identity.
5. Re-run `init --force`; assert exit 0 and the file's mtime is updated.

## Tasks

### Task 2.1 — Config schema + defaults

**Description:** TypeScript types and a manual validator that matches spec §15. Anything extra is `E_CONFIG`.

**Acceptance:**
- [ ] `src/config/schema.ts` exports `DewebixConfig`, plus a `validate(obj): { ok: true } | { ok: false, errors: string[] }` validator.
- [ ] Tests: positive case (default object), negative cases (unknown key, wrong type, missing required field).
- [ ] `src/config/defaults.ts` exports the M1 default config — copy verbatim from spec §15 except for `wrapperHints` (empty by default; filled by probe in `init`).

**Files touched:** `src/config/schema.ts`, `src/config/defaults.ts`, `tests/unit/config/schema.test.ts`.

### Task 2.2 — Loader with precedence

**Description:** `loadConfig(opts)` resolves a config from `--config` flag, then `DEWEBIX_CONFIG` env, then walks up from cwd (or `-C` dir) looking for `dewebix.config.json`. Validates and returns the parsed config or throws `ConfigError` (which the CLI converts to exit 2 with JSON envelope).

**Acceptance:**
- [ ] Precedence test passes.
- [ ] Missing-file cases produce `ConfigError` with `code: "E_CONFIG"`.

**Files touched:** `src/config/loader.ts`, `src/config/errors.ts`, `tests/unit/config/loader.test.ts`.

### Task 2.3 — Probe

**Description:** `probeRepo(cwd)` returns `{ entryStyle, webixGlobals, wrapperHints, knownReactWrapperNames }` from parsing the repo's JS/TS files (with a *tiny* regex pass — not the full scanner yet) and reading `package.json`. The pass must be safe to run on any repo; never throws. Records a `warnings` array for files it couldn't read.

**Acceptance:**
- [ ] Probe against a temp repo containing `boot.js` with `import webix from 'webix'` reports `entryStyle: 'module'`, `webixGlobals: ['webix', '$$']`.
- [ ] Probe against a temp repo containing `app.js` with `window.webix; $$('x')` reports `entryStyle: 'global'`.
- [ ] Probe against a temp repo containing `OrdersWrapper.tsx` and `webix` in deps reports at least one `wrapperHints` suggestion.
- [ ] Probe is read-only and never throws — a temp dir with a permission-denied subdir returns partial results + warnings.

**Files touched:** `src/config/probe.ts`, `tests/unit/config/probe.test.ts`.

### Task 2.4 — `init` command

**Description:** `src/commands/init.ts` accepts `--force`. Behavior:

1. Look for existing `dewebix.config.json` in cwd (or `-C`).
2. If found, exit 0 unless `--force` then proceed.
3. Probe the repo.
4. Merge probe results into defaults.
5. Write JSON with 2-space indent + trailing newline + leading comment `# managed by dewebix init — see docs/initial-spec.md §15`.
6. Print absolute path + a 1-line summary to stderr.

**Acceptance:**
- [ ] Idempotent (exit 0, file unmodified).
- [ ] `--force` works.
- [ ] `--config` flags are *ignored* by `init` (init writes its own file, errors if you also pass `--config`, per UX).
- [ ] Bad existing config (invalid JSON) exits 2 with a clear message.

**Files touched:** `src/commands/init.ts`, `tests/unit/commands/init.test.ts`, `tests/integration/cli/init.test.ts`.

### Task 2.5 — Wire `init` into the CLI

**Description:** `src/bin/dewebix.ts` registers `init` as a subcommand via commander.

**Acceptance:**
- [ ] `node dist/bin/dewebix.js init --help` works.
- [ ] Unknown command still exits 2.

**Files touched:** `src/bin/dewebix.ts`, `tests/unit/cli/help.test.ts` (extend).

## Checkpoint (post-Phase-2)

- [ ] `dewebix init` produces a valid `dewebix.config.json` from default probe.
- [ ] Idempotent + `--force`.
- [ ] Unit + integration tests green.
- [ ] `npm test` is green overall (including Phase 1 tests still passing).

## Commit guidance

- Commit 1: `feat(config): add dewebix config schema, defaults, validator`.
- Commit 2: `feat(config): loader with --config / env / walk-up precedence`.
- Commit 3: `feat(config): repo probe — entry style + wrapper hints + globals`.
- Commit 4: `feat(cli): init command (idempotent, --force)`.
- Commit 5: `test(integration): init smoke against temp repos`.
