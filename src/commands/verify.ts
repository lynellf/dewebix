/**
 * dewebix verify command — no-webix, contract, project subcommands
 * Per m3-plan-ledger-verify.md §5 Tasks M3.6, M3.7, M3.8
 */

import { Command } from 'commander';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { readLedger } from '../ledger/ledger.js';
import { loadConfig } from '../config/loader.js';
import { emitSarif } from '../reporters/sarif.js';

export function buildVerifyCommand(_program: Command): Command {
  const verifyCmd = new Command('verify');

  // ── no-webix ─────────────────────────────────────────────────────────────
  const noWebixCmd = new Command('no-webix');
  noWebixCmd
    .description('Assert that paths have no Webix usage findings')
    .argument('<paths...>', 'Paths or globs to verify')
    .option('--allow <ruleIds>', 'Comma-separated rule IDs to ignore')
    .option('--output <fmt>', 'Output format: json (default), sarif, table', 'json')
    .option('--config <path>', 'Path to config file')
    .action(function (this: import('commander').Command, ...args: unknown[]) {
      const opts: Record<string, unknown> = this.opts();
      const paths = args[0] as string[];
      try {
        const fmt: string = (opts.output as string) ?? 'json';
        const allowed = opts.allow
          ? String(opts.allow).split(',').map((r: string) => r.trim())
          : [];

        // Scan for $$ and webix references (simplified static check)
        const findings: Array<{ file: string; line: number; ruleId: string; message: string }> = [];
        const webixPattern = /\b($$|webix)\s*[.(]/g;
        const scanFiles = collectFiles(paths);

        for (const file of scanFiles) {
          let content: string;
          try {
            content = readFileSync(file, 'utf-8');
          } catch {
            continue;
          }
          const lines = content.split('\n');
          for (let i = 0; i < lines.length; i++) {
            webixPattern.lastIndex = 0;
            if (webixPattern.test(lines[i])) {
              findings.push({
                file,
                line: i + 1,
                ruleId: 'WX-IMPORT',
                message: `Webix usage detected: \`${lines[i].trim().slice(0, 60)}\``,
              });
              webixPattern.lastIndex = 0; // reset for next use
            }
          }
        }

        // Filter by --allow
        const violations = findings.filter((f) => !allowed.includes(f.ruleId));

        const exitCode = violations.length === 0 ? 0 : 1;

        if (fmt === 'sarif') {
          const sarif = emitSarif(violations, { toolVersion: '0.1.0' });
          console.log(JSON.stringify(sarif, null, 2));
        } else {
          console.log(
            JSON.stringify(
              {
                clean: violations.length === 0,
                violations,
                total: violations.length,
                allowed,
                generatedAt: new Date().toISOString(),
              },
              null,
              2,
            ),
          );
        }

        process.exit(exitCode);
      } catch (err) {
        if (String(err).includes('ENOENT') || String(err).includes('EACCES')) {
          console.error(JSON.stringify({ error: { code: 'E_USAGE', message: String(err) } }));
          process.exit(2);
        }
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  // ── contract ───────────────────────────────────────────────────────────────
  const contractCmd = new Command('contract');
  contractCmd
    .description('Snapshot or diff a wrapper external API')
    .argument('<wrapper>', 'Wrapper entity ID (e.g., wrapper:sealed)')
    .option('--baseline <file>', 'Baseline snapshot file path')
    .option('--config <path>', 'Path to config file')
    .action(function (this: import('commander').Command, ...args: unknown[]) {
      const opts: Record<string, unknown> = this.opts();
      const wrapper: string = args[0] as string;
      try {
        const baselinePath = (opts.baseline as string) ?? `${wrapper.replace(/[^a-z0-9]/gi, '_')}.contract.json`;

        // Simplified: emit current contract (no M2 index yet)
        const contract = {
          wrapper,
          props: [],
          callbacks: [],
          note: 'Contract snapshot (M3 baseline — replaced by M2 analysis)',
          generatedAt: new Date().toISOString(),
        };

        if (!existsSync(baselinePath)) {
          // First run: write baseline
          const content = JSON.stringify(contract, null, 2) + '\n';
          import('node:fs').then(({ writeFileSync: w }) => w(baselinePath, content, 'utf-8'));
          console.log(JSON.stringify({ action: 'baseline-written', path: baselinePath, contract }, null, 2));
          process.exit(0);
        }

        // Subsequent runs: compare to baseline
        const baselineContent = readFileSync(baselinePath, 'utf-8');
        const baseline = JSON.parse(baselineContent);
        const diff = computeContractDiff(baseline, contract);

        if (diff.length === 0) {
          console.log(JSON.stringify({ action: 'no-drift', path: baselinePath }, null, 2));
          process.exit(0);
        } else {
          console.log(JSON.stringify({ action: 'drift-detected', diff, baseline, current: contract }, null, 2));
          process.exit(1);
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  // ── project ───────────────────────────────────────────────────────────────
  const projectCmd = new Command('project');
  projectCmd
    .description('Run configured verify commands and report Webix usage delta')
    .option('--config <path>', 'Path to config file')
    .option('--cwd <dir>', 'Working directory')
    .action((opts: Record<string, unknown>) => {
      try {
        const cwd = (opts.cwd as string) ?? process.cwd();
        let config = { verify: { typecheckCommand: '', lintCommand: '', testCommand: '' } };
        try {
          config = loadConfig({ cwd, configPath: opts.config as string | undefined }) as typeof config;
        } catch {
          // Config optional
        }

        const results: Array<{ command: string; exitCode: number | null; output: string }> = [];
        const commands: Array<[string, string]> = [
          ['typecheck', config.verify?.typecheckCommand ?? ''],
          ['lint', config.verify?.lintCommand ?? ''],
          ['test', config.verify?.testCommand ?? ''],
        ];

        for (const [name, cmd] of commands) {
          if (!cmd || cmd.trim() === '') {
            results.push({ command: name, exitCode: null, output: '(skipped — not configured)' });
            continue;
          }
          try {
            const output = execSync(cmd, { cwd, encoding: 'utf-8', timeout: 120_000 });
            results.push({ command: name, exitCode: 0, output: output.slice(0, 500) });
          } catch (err: unknown) {
            const exitCode = (err as { status?: number }).status ?? 4;
            const output = String(err).slice(0, 500);
            results.push({ command: name, exitCode, output });
          }
        }

        // Report usage delta (simplified — full delta from ledger in M3 integration)
        const ledger = readLedger('.dewebix/state.json');
        const usageDelta = { note: 'Webix usage delta requires a prior sweep — run dewebix sweep first' };

        console.log(
          JSON.stringify(
            {
              results,
              usageDelta,
              ledgerStale: ledger ? false : true,
              generatedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
        );

        const allPassed = results.every((r) => r.exitCode === null || r.exitCode === 0);
        process.exit(allPassed ? 0 : 1);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  verifyCmd.addCommand(noWebixCmd).addCommand(contractCmd).addCommand(projectCmd);
  return verifyCmd;
}

/** Collect all files from paths (no glob dependency) */
function collectFiles(paths: string[]): string[] {
  const files: string[] = [];
  for (const p of paths) {
    try {
      const stat = statSync(p);
      if (stat.isFile()) {
        files.push(p);
      } else if (stat.isDirectory()) {
        files.push(...walkDirForFiles(p));
      }
    } catch {
      continue;
    }
  }
  return files;
}

function walkDirForFiles(dir: string): string[] {
  const results: string[] = [];
  const CODE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
    const full = join(dir, entry);
    try {
      const stat = statSync(full);
      if (stat.isFile() && CODE_EXTS.has(entry.slice(entry.lastIndexOf('.')).toLowerCase())) {
        results.push(full);
      } else if (stat.isDirectory()) {
        results.push(...walkDirForFiles(full));
      }
    } catch {
      continue;
    }
  }
  return results;
}

function computeContractDiff(baseline: object, current: object): string[] {
  const diffs: string[] = [];
  const b = baseline as Record<string, unknown>;
  const c = current as Record<string, unknown>;
  for (const key of [...new Set([...Object.keys(b), ...Object.keys(c)])]) {
    if (JSON.stringify(b[key]) !== JSON.stringify(c[key])) {
      diffs.push(`'${key}': baseline=${JSON.stringify(b[key])} current=${JSON.stringify(c[key])}`);
    }
  }
  return diffs;
}
