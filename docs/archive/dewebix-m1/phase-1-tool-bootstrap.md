# Phase 1 — Tool Bootstrap

**Goal:** Stand up the `dewebix` npm package, TypeScript build, test runner, lint, format, and CI. Land a `dewebix --version` / `--help` that proves the wiring works end-to-end. Subsequent phases build on top of this scaffolding.

This is the only phase that doesn't yet know about Webix. It's pure CLI/infra setup.

## Scope

In:

- Repository files: `package.json`, `tsconfig.json`, `.eslintrc` (or eslint.config.js — using the flat-config form per ESLint 9), `.prettierrc`, `.gitignore` additions, `.editorconfig`, `.nvmrc`, `README.md`, `LICENSE` (already present — kept as-is).
- Source tree skeleton: `src/bin/`, `src/cli/`, `src/util/`, with empty `commands/` / `config/` / `index/` / `scanners/` / `rules/` / `reporters/` directories containing `README.md` placeholders.
- `dist/` from `tsc`, plus `prepare` script for `tsc -b`.
- `.github/workflows/ci.yml` running lint + test + build on Node 20 + 22.
- `vitest.config.ts` with `@vitest/coverage-v8`.
- A small test under `tests/unit/cli/version.test.ts` that asserts `dewebix --version` parses and prints the `package.json` version.
- A second test under `tests/unit/cli/help.test.ts` asserting `--help` exits 0 and lists the global flag surface (just `--version`, `--help`, `--format`, `--config`, `-C` for now).

Out (deferred):

- `better-sqlite3` install — lands in Phase 3.
- `@babel/parser` — Phase 4.
- Rule visitors — Phase 5.
- Reporters — Phase 6.
- Fixtures — Phase 7.

## Acceptance criteria

- [ ] `npm install` completes with zero `npm warn deprecated` if avoidable.
- [ ] `npm run build` produces `dist/bin/dewebix.js` executable on Node 20 and 22.
- [ ] `npm run lint` exits 0; `npm run format:check` exits 0; `npm test` exits 0.
- [ ] `node dist/bin/dewebix.js --version` prints the version from `package.json` and exits 0.
- [ ] `node dist/bin/dewebix.js --help` exits 0 and prints the global flag help.
- [ ] `node dist/bin/dewebix.js invalid-command` exits 2 (commander default for unknown subcommand, validated by a test).
- [ ] CI workflow file is valid (workflow yaml passes JSON schema; verified by committing + watching status on a draft PR).
- [ ] `package.json` declares `"engines": { "node": ">=20" }` and `"bin": { "dewebix": "./dist/bin/dewebix.js" }`.

## Verification

```bash
npm install
npm run lint
npm run format:check
npm test
npm run build
node dist/bin/dewebix.js --version
node dist/bin/dewebix.js --help
node dist/bin/dewebix.js whatever && echo "should not reach" || echo "exit was nonzero (expected)"
```

Each runs in the fresh shell with the freshly-built `dist/`.

## Tasks

### Task 1.1 — Repository skeleton + .gitignore

**Description:** Lay down the package layout, all config files, and update `.gitignore` to ignore `dist/`, `node_modules/`, `coverage/`, `.dewebix/`, `*.tsbuildinfo`.

**Acceptance criteria:**
- [ ] `cat package.json | jq .name` prints `dewebix`.
- [ ] `cat package.json | jq .bin.dewebix` prints `./dist/bin/dewebix.js`.
- [ ] `cat tsconfig.json` shows strict mode + target ES2022 + module NodeNext + moduleResolution NodeNext + outDir `./dist` + rootDir `./src`.
- [ ] `cat .gitignore` includes `dist/` and `.dewebix/`.
- [ ] `src/bin/dewebix.ts` exists with a minimal entry that prints "dewebix boot stub".

**Files touched:** `package.json` (new), `tsconfig.json` (new), `.gitignore` (update), `.nvmrc` (new, `20`), `.editorconfig` (new), `src/bin/dewebix.ts` (new), `src/util/README.md`, `src/cli/README.md`, `src/commands/README.md`, `src/config/README.md`, `src/index/README.md`, `src/scanners/README.md`, `src/rules/README.md`, `src/reporters/README.md`.

**Verification:** `cat` checks above; `npm install` succeeds.

### Task 1.2 — TypeScript + vitest wiring

**Description:** Install and configure `tsc` build (strict) + `tsx` for `dev` + `vitest` for tests. Add `npm run` scripts.

**Acceptance criteria:**
- [ ] `npm run build` runs `tsc -b` and produces `dist/bin/dewebix.js`.
- [ ] `npm run dev` runs `tsx src/bin/dewebix.ts`.
- [ ] `npm test` runs `vitest run`; a default passing test ("dewebix boot stub prints") exists at `tests/unit/cli/boot.test.ts`.
- [ ] `npm run test:watch` runs `vitest`.
- [ ] Strict TypeScript: `tsc --noEmit` exits 0.

**Files touched:** `package.json` (devDependencies, scripts), `vitest.config.ts` (new), `src/bin/dewebix.ts` (use `process.argv`), `tests/unit/cli/boot.test.ts` (new).

**Verification:** see `npm run build && npm test` end-to-end.

### Task 1.3 — ESLint + Prettier

**Description:** Add ESLint flat config (typescript-eslint) and Prettier. Wire as `npm run lint` and `npm run format:check`. Both must exit 0 with the current source.

**Acceptance criteria:**
- [ ] `npm run lint` exits 0.
- [ ] `npm run format:check` exits 0 (Prettier reports nothing).
- [ ] `npm run format` writes changes idempotently.

**Files touched:** `eslint.config.js` (new), `.prettierrc` (new), `package.json` (scripts).

**Verification:** Intentionally insert an `var x = 1`; lint should flag it; remove and re-verify.

### Task 1.4 — CLI minimal: --version, --help, and unknown-command handling

**Description:** Implement the CLI using `commander`. Two global flags wired: `--version` (built-in via commander option + linked to `package.json#version`) and `--help` (built-in). Unknown subcommand → exit 2 (commander default) with stderr message.

**Acceptance criteria:**
- [ ] `node dist/bin/dewebix.js --version` prints the package version.
- [ ] `node dist/bin/dewebix.js --help` exits 0 and prints global flag help including `--format <fmt>`, `--config <path>`, `-C <dir>`, `--quiet`, `--no-auto-index`.
- [ ] `node dist/bin/dewebix.js nope` exits 2 and prints a `dewebix: unknown command 'nope'` style message.
- [ ] Tests at `tests/unit/cli/version.test.ts` and `tests/unit/cli/help.test.ts` cover all three cases.

**Files touched:** `src/bin/dewebix.ts` (use commander), `src/cli/flags.ts` (new — global flag typing), `tests/unit/cli/version.test.ts`, `tests/unit/cli/help.test.ts`.

**Verification:** Run the three CLI commands above + `npm test`.

### Task 1.5 — CI workflow

**Description:** Add `.github/workflows/ci.yml` running `npm ci && npm run lint && npm test && npm run build` on Node 20 + 22 (matrix). Cache `~/.npm` keyed on `package-lock.json` hash.

**Acceptance criteria:**
- [ ] Workflow file is valid YAML.
- [ ] Local re-creation: `npm ci && npm run lint && npm test && npm run build` matches what CI will run.
- [ ] A README badge updated with `[![CI](https://github.com/<owner>/dewebix/actions/workflows/ci.yml/badge.svg)]()` (placeholder owner for now — replaced if repo goes public later).

**Files touched:** `.github/workflows/ci.yml` (new), `README.md` (small update with badge and one-liner description expanded).

**Verification:** `cat .github/workflows/ci.yml | yq .jobs` (or `python -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"`) succeeds.

## Checkpoint (post-Phase-1)

- [ ] `npm ci && npm run lint && npm test && npm run build` green on Node 20.
- [ ] `node dist/bin/dewebix.js --version` prints the version.
- [ ] `node dist/bin/dewebix.js --help` lists M1-scope global flags.
- [ ] `.dewebix/` listed in `.gitignore`.
- [ ] Source tree skeleton in place; one passing smoke test per file under `src/`.
- [ ] CI workflow file committed; manual trigger documented in PR template.

## Commit guidance

- Commit 1: `chore: bootstrap dewebix npm package, tsconfig, gitignore` (skeleton + ignore).
- Commit 2: `build(ts): wire tsc + vitest + strict mode`.
- Commit 3: `chore(lint): add eslint flat + prettier`.
- Commit 4: `feat(cli): --version, --help, unknown-command handling`.
- Commit 5: `ci: add GitHub Actions matrix on Node 20+22`.
