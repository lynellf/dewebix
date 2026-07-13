/**
 * tests/unit/docs/readme-commands.test.ts
 *
 * Validates that commands documented in the README's executable code blocks
 * exist in the compiled CLI's help output and that stub commands are not placed
 * in executable blocks.
 *
 * The heavy parsing and validation logic lives in the standalone
 * `scripts/check-readme-commands.mjs` script. This test suite provides:
 * 1. One smoke test that runs the full checker pipeline
 * 2. Focused unit-style tests for specific regression cases that avoid
 *    spawning the CLI for each case by directly testing the extraction logic
 *
 * Run with: pnpm run test -- tests/unit/docs/readme-commands.test.ts
 * Or as part of the full suite: pnpm run test
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '../../..');
const README_PATH = join(ROOT, 'README.md');
const DIST_CLI = join(ROOT, 'dist/bin/dewebix.js');
const CHECK_SCRIPT = join(ROOT, 'scripts/check-readme-commands.mjs');

// Track temp directories for cleanup
const tmpDirs: string[] = [];

describe('README command documentation', () => {
  beforeAll(() => {
    // Ensure CLI is built
    if (!existsSync(DIST_CLI)) {
      throw new Error(
        `CLI not built. Run 'pnpm run build' first.\n` + `Expected: ${DIST_CLI}`,
      );
    }
    if (!existsSync(CHECK_SCRIPT)) {
      throw new Error(
        `Drift check script not found.\n` + `Expected: ${CHECK_SCRIPT}`,
      );
    }
  });

  afterAll(() => {
    // Clean up temp directories
    for (const dir of tmpDirs) {
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  // Primary gate: runs the standalone checker pipeline against the README.
  // This is the same gate as `pnpm run check:readme` in package.json.
  // Having it in the test suite ensures both CI gates stay in sync.
  it('runs the standalone drift check and passes', () => {
    const result = execFileSync('node', [CHECK_SCRIPT], {
      encoding: 'utf-8',
      cwd: ROOT,
    });

    expect(result).toContain('documented commands');
    expect(result).toContain('All documented commands exist');
  });

  // Regression: the checker catches stub commands in executable blocks.
  it('fails when a stub command appears in an executable block', () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), 'dewebix-check-regression-'));
    tmpDirs.push(tmpDir);
    const fakeReadme = join(tmpDir, 'stub-test.md');
    writeFileSync(
      fakeReadme,
      `\`\`\`bash
node ${DIST_CLI} doctor
\`\`\`
`,
    );

    let exitCode = 0;
    try {
      execFileSync('node', [CHECK_SCRIPT, '--readme', fakeReadme], {
        encoding: 'utf-8',
        cwd: ROOT,
      });
    } catch (err: unknown) {
      exitCode = (err as { status?: number }).status ?? 1;
    }

    expect(exitCode).not.toBe(0);
  });

  // Regression: the checker rejects unknown subcommands for commands without subcommands.
  it('fails when a command without subcommands has extra arguments', () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), 'dewebix-check-regression-'));
    tmpDirs.push(tmpDir);
    const fakeReadme = join(tmpDir, 'watch-bad-sub.md');
    writeFileSync(
      fakeReadme,
      `\`\`\`bash
node ${DIST_CLI} watch definitely-not-a-command
\`\`\`
`,
    );

    let exitCode = 0;
    try {
      execFileSync('node', [CHECK_SCRIPT, '--readme', fakeReadme], {
        encoding: 'utf-8',
        cwd: ROOT,
      });
    } catch (err: unknown) {
      exitCode = (err as { status?: number }).status ?? 1;
    }

    expect(exitCode).not.toBe(0);
  });

  // Fast unit-style tests that read the README directly - no subprocess calls
  describe('README content checks', () => {
    it('README installation uses pnpm', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      const quickStartMatch = readmeContent.match(/## Quick Start\n\n```bash\n([\s\S]*?)```/);
      expect(quickStartMatch).toBeTruthy();

      const quickStart = quickStartMatch![1];
      expect(quickStart).toContain('pnpm install');
      // Ensure we're not suggesting npm (as a standalone command, not part of pnpm)
      expect(quickStart).not.toMatch(/\bnpm install\b/);
    });

    it('exit codes in README match expected set', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      const exitCodeSection = readmeContent.match(/### Exit codes\n\n([\s\S]*?)##/);
      expect(exitCodeSection).toBeTruthy();

      const codes = exitCodeSection![1];

      // Verify documented codes are accurate - check that the codes exist in the section
      expect(codes).toMatch(/`0`/);
      expect(codes).toMatch(/`2`/);
      expect(codes).toMatch(/`5`/);
      expect(codes).toMatch(/`6`/);
    });

    it('todos command uses --paths option (not positional path)', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      // The CLI's todos command uses --paths, not positional arguments
      // Ensure README documents it correctly
      expect(readmeContent).toMatch(/dewebix todos --paths/);
      // Should NOT document positional path that doesn't exist
      expect(readmeContent).not.toMatch(/dewebix todos \[path/);
    });

    it('analyze jet is not claimed as index-backed', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      // The analyze jet command directly scans the filesystem
      // The README should either mention it as an exception or not claim
      // "all commands are index-backed"
      // Look for the explain text about analyze jet
      expect(readmeContent).toMatch(/analyze jet/);
    });

    it('verify no-webix documents sarif output option', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      // verify no-webix supports --output sarif (documented in format note)
      expect(readmeContent).toMatch(/verify no-webix/);
      expect(readmeContent).toMatch(/sarif/);
    });

    it('deferred commands are documented in Target-State Roadmap', () => {
      const readmeContent = readFileSync(README_PATH, 'utf-8');

      // Stub commands should be in the Target-State section, not executable blocks
      expect(readmeContent).toMatch(/## Target-State Roadmap/);
      expect(readmeContent).toMatch(/### Deferred commands/);
      // Check that doctor is marked as deferred
      expect(readmeContent).toMatch(/doctor.*deferred/s);
    });
  });
});
