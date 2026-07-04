# dewebix

[![CI](https://github.com/ezellfrazier/dewebix/actions/workflows/ci.yml/badge.svg)](https://github.com/ezellfrazier/dewebix/actions/workflows/ci.yml)

CLI tool for assessing and migrating Webix codebases to React.

## Quick Start

```bash
npm install
npm run build
./dist/bin/dewebix.js --version
```

## Usage

```bash
# Initialize configuration
./dist/bin/dewebix.js init

# Scan a codebase and build the index
./dist/bin/dewebix.js sweep

# List indexed Webix entities
./dist/bin/dewebix.js inventory

# Check environment sanity
./dist/bin/dewebix.js doctor
```

## Milestone Status

| Milestone | Status | Notes |
|---|---|---|
| **M1** | ✅ Done | Config, scanner framework, index, `init/sweep/inventory/doctor/cache`, JSON/CSV/table reporters. Acceptance M1 gate satisfied. |
| **M2** | ✅ Done | Analyzers: component dossier, blast-radius, layout, proxies, styles, wrappers, graph; file-risk roll-up + risk matrix; `brief`; `explain` + cookbook v1. Acceptance M2 gate satisfied. |
| **M3** | ✅ Done | `plan`, ledger (`mark/status/todos`), `verify` family (`no-webix`/`contract`/`project`), SARIF output. Acceptance M3 gate satisfied. |
| **M4** | ✅ Done | Codemods: scaffold, ids, proxy, template, wrapper + conservative helpers. Acceptance M4 gate satisfied. |
| **M5 stretch** | ✅ Done | `experimental-layout-skeleton`, `parity` (Playwright skeleton generation), Jet inventory deep-dive, `watch` mode, `help --format json` (M1–M5 coverage). No formal acceptance gate per spec §18. |

> **Implementation spec:** [Initial Specification](./docs/initial-spec.md)

## Documentation

- [Initial Specification](./docs/initial-spec.md) — Full project specification
- [M1 Implementation Plan](./docs/dewebix-m1/) — Phase-by-phase implementation plan

## Troubleshooting

### `better-sqlite3` fails to load after `npm install`

`better-sqlite3` includes a native addon that must be compiled against Node.js headers. On some platforms (notably Linux without NDK or Alpine), a rebuild may be required:

```bash
npm rebuild better-sqlite3
```

If you see errors related to `node-gyp` or `node-pre-gyp`, ensure you have:

- **Node.js ≥ 20** (the engine requirement)
- **Python 3** and a C++ compiler (`gcc`/`clang`)
- On Linux: `libsqlite3-dev` (Debian/Ubuntu) or equivalent
- On macOS: Xcode command-line tools
- On Windows: Visual Studio Build Tools with "Desktop development with C++"

See the [official installation docs](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/installation.md) for platform-specific guidance.

## License

MIT
