# Contributing to dewebix

Thanks for your interest in `dewebix`! The project is in early development
and the maintainers welcome bug reports, documentation fixes, and small
patches.

## Reporting bugs

Open an issue at
<https://github.com/lynellf/dewebix/issues> with:

- A short, descriptive title.
- The `dewebix --version` output and the Node.js version (`node -v`).
- The exact command you ran and the output you got.
- A minimal reproduction: a small Webix snippet or a public repo, plus the
  contents of `.dewebix/state.json` and the relevant `findings` or
  `entities` from the index (or attach the `.dewebix/index.db` file).

## Suggesting features

Open a feature request issue at
<https://github.com/lynellf/dewebix/issues> with the use case, the
problem it solves, and the desired CLI surface (commands, flags, output
format). Design discussion belongs in the issue thread, not in a PR.

## Development setup

```bash
# Requires Node.js >= 20 (see .nvmrc)
pnpm install
pnpm build
pnpm test
```

`pnpm` is the de-facto package manager (committed `pnpm-lock.yaml`,
`pnpm-build-approval.json`). The `.npmrc` enables hoisting so packages
with native binaries resolve cleanly.

## Pull requests

- Keep PRs small and focused. One change per PR.
- Run `pnpm lint && pnpm format:check && pnpm build && pnpm check:readme && pnpm test` before pushing.
- Reference the issue the PR closes (`Closes #123`) in the description.
- Do not commit `dist/`, `coverage/`, `.dewebix/`, or `.okf/` —
  `.gitignore` already excludes them; do not force-add.
