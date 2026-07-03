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
