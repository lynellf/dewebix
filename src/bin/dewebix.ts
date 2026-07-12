#!/usr/bin/env node

/**
 * dewebix - CLI entry point
 * @generated
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { ConfigError } from '../config/errors.js';
import { runInit } from '../commands/init.js';
import { buildPlanCommand } from '../commands/plan.js';
import { buildMarkCommand } from '../commands/mark.js';
import { buildStatusCommand } from '../commands/status.js';
import { buildTodosCommand } from '../commands/todos.js';
import { buildVerifyCommand } from '../commands/verify.js';
import { buildWatchCommand } from '../commands/watch.js';
import { buildParityCommand } from '../commands/parity.js';
import { buildRefactorCommand } from '../commands/refactor.js';
import { buildAnalyzeCommand } from '../commands/analyze.js';
import { buildBriefCommand } from '../commands/brief.js';
import { buildExplainCommand } from '../commands/explain.js';
import { buildHelpJsonCommand } from '../commands/help-json.js';
import { runSweep } from '../commands/sweep.js';
import { initStore } from '../index/store.js';
import { openStore } from '../index/store.js';
import { existsSync } from 'node:fs';
import { listInventory } from '../analyzers/agent-workflow.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf-8'));

const program = new Command();

program
  .name('dewebix')
  .version(packageJson.version)
  .description('CLI tool for assessing and migrating Webix codebases to React')
  .option(
    '-f, --format <fmt>',
    'Output format: json, csv, table (default: table on TTY, json otherwise)',
    'table',
  )
  .option('--config <path>', 'Path to dewebix.config.json')
  .option('-C, --cwd <dir>', 'Run as if dewebix was started in <dir>', process.cwd())
  .option('--no-auto-index', 'Do not auto-run incremental sweep before commands')
  .option('-q, --quiet', 'Suppress non-essential output')
  .option('--fields <list>', 'Comma-separated fields to include in output')
  .option('--max-results <n>', 'Maximum number of results to return', parseInt, undefined)
  .option('--full', 'Include all details in output');

// Commander does not copy global options into subcommand option objects. Change
// process context once so every command, including init, honors `-C`/`--cwd`.
program.hook('preAction', () => {
  const cwd = program.opts<{ cwd: string }>().cwd;
  if (cwd && cwd !== process.cwd()) process.chdir(cwd);
});

// ── M1 commands ─────────────────────────────────────────────────────────────────
program
  .command('init', { isDefault: false })
  .description('Initialize dewebix configuration in the current directory')
  .option('--force', 'Overwrite existing configuration')
  .action(async (opts) => {
    try {
      const result = runInit({ force: opts.force ?? false });
      if (result.action === 'already-exists') {
        console.error(`Config already exists at ${result.configPath}`);
        console.error('Use --force to overwrite, or run dewebix init --force to replace it.');
        process.exit(0);
      } else {
        console.error(`Wrote ${result.configPath}`);
        if (result.warnings && result.warnings.length > 0) {
          console.error(`  Warnings: ${result.warnings.length}`);
        }
        process.exit(0);
      }
    } catch (err) {
      if (err instanceof ConfigError) {
        console.error(JSON.stringify(err.toJSON()));
        process.exit(2);
      }
      throw err;
    }
  });

program
  .command('sweep')
  .description('Build or refresh the Webix usage index')
  .option('--incremental', 'Only scan changed files since last sweep')
  .option('--verbose', 'Print verbose output')
  .action(async (opts: Record<string, unknown>) => {
    try {
      await initStore();
      const cwd = (opts['cwd'] as string | undefined) ?? process.cwd();
      const summary = runSweep({
        cwd,
        incremental: opts['incremental'] as boolean | undefined,
        verbose: opts['verbose'] as boolean | undefined,
      });
      console.log(
        JSON.stringify(
          {
            action: 'sweep-complete',
            filesScanned: summary.filesScanned,
            filesCached: summary.filesCached,
            filesParsed: summary.filesParsed,
            findingsWritten: summary.findingsWritten,
            totalMs: Math.round(summary.totalMs),
            note: 'Index written to .dewebix/index.db',
          },
          null,
          2,
        ),
      );
      process.exit(0);
    } catch (err) {
      console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
      process.exit(4);
    }
  });

program
  .command('inventory')
  .description('List indexed Webix entities')
  .option('--kind <type>', 'Filter by entity kind (view, widget_id, collection, etc.)')
  .action(async (opts: Record<string, unknown>) => {
    try {
      await initStore();
      const cwd = (opts.cwd as string) ?? process.cwd();
      const dbPath = join(cwd, '.dewebix', 'index.db');
      if (!existsSync(dbPath)) {
        console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.` } }));
        process.exit(5);
      }
      const db = openStore(dbPath);
      try {
        console.log(JSON.stringify(listInventory(db, opts.kind as string | undefined), null, 2));
        process.exit(0);
      } finally {
        db.close();
      }
    } catch (err) {
      console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
      process.exit(4);
    }
  });

program
  .command('doctor')
  .description('Check environment and configuration sanity')
  .action(() => {
    console.error(
      JSON.stringify({
        error: {
          code: 'E_NOT_IMPLEMENTED_M1',
          message: 'doctor command not yet implemented',
          hint: 'This command is implemented in Phase 6',
        },
      }),
    );
    process.exit(1);
  });

program
  .command('cache', { isDefault: false })
  .description('Cache management commands')
  .addCommand(
    new Command('clear').description('Clear the dewebix index and hash cache').action(() => {
      console.error(
        JSON.stringify({
          error: {
            code: 'E_NOT_IMPLEMENTED_M1',
            message: 'cache clear command not yet implemented',
            hint: 'This command is implemented in Phase 6',
          },
        }),
      );
      process.exit(1);
    }),
  );

// ── M2 commands ─────────────────────────────────────────────────────────────────
program.addCommand(buildBriefCommand(program));
program.addCommand(buildAnalyzeCommand(program));
program.addCommand(buildExplainCommand(program));

// ── M3 commands ─────────────────────────────────────────────────────────────────
program.addCommand(buildPlanCommand(program, packageJson.version));
program.addCommand(buildMarkCommand(program));
program.addCommand(buildStatusCommand(program));
program.addCommand(buildTodosCommand(program));
program.addCommand(buildVerifyCommand(program));

// ── M4 commands ─────────────────────────────────────────────────────────────────
program.addCommand(buildRefactorCommand(program));

// ── M5 commands ─────────────────────────────────────────────────────────────────
program.addCommand(buildWatchCommand(program));
program.addCommand(buildParityCommand(program));

// ── Global --help --format json ─────────────────────────────────────────────────
program
  .command('help-json')
  .description('[experimental] Emit all command schemas as JSON')
  .action(() => {
    console.log(JSON.stringify(buildHelpJsonCommand(), null, 2));
    process.exit(0);
  });

// ── M5 stubs (analyzers not yet implemented) ──────────────────────────────────────
const stubCommands: Array<[string, string, string]> = [
  ['graph', 'M2', 'graph'],
  ['inspect', 'M2', 'inspect'],
  ['suggest', 'M2', 'suggest'],
  ['cookbook', 'M2', 'cookbook'],
];

for (const [name, milestone, description] of stubCommands) {
  program
    .command(name)
    .description(`[not implemented in ${milestone}] ${description}`)
    .action(() => {
      console.error(
        JSON.stringify({
          error: {
            code: `E_NOT_IMPLEMENTED_${milestone.replace('.', '')}`,
            message: `Command '${name}' is not implemented in ${milestone}`,
            hint: `This command is deferred to a later milestone`,
          },
        }),
      );
      process.exit(1);
    });
}

// Handle unknown commands (must be after all registered commands)
program.command('*', { isDefault: true }).action(() => {
  const unknown = process.argv[2] ?? '';
  console.error(`dewebix: unknown command '${unknown}'`);
  console.error("See 'dewebix --help' for available commands.");
  process.exit(2);
});

// Global error handler
process.on('uncaughtException', (err) => {
  if (err instanceof ConfigError) {
    console.error(JSON.stringify(err.toJSON()));
    process.exit(2);
  }
  console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: err.message } }));
  process.exit(4);
});

program.parse(process.argv);
