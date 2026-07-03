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

## License

MIT
