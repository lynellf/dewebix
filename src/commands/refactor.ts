/**
 * dewebix refactor command — scaffold, ids, proxy, template, wrapper + helpers
 * Per m4-codemods.md §5 Tasks M4.2–M4.7
 */

import { Command } from 'commander';
import { join } from 'node:path';
import { runCodemod, printManifest } from '../codemods/run.js';
import { scaffoldCodemod } from '../codemods/scaffold.js';
import { processIds } from '../codemods/ids.js';
import { generateProxyModule } from '../codemods/proxy.js';
import { processTemplates } from '../codemods/template.js';
import { refactorWrapper } from '../codemods/wrapper.js';
import { annotateFiles } from '../codemods/helpers/annotate-webix-usage.js';
import { extractDataFetch } from '../codemods/helpers/extract-data-fetch.js';
import { extractEventHandlers } from '../codemods/helpers/extract-event-handlers.js';
import { removeDeadWebixImports } from '../codemods/helpers/remove-dead-webix-imports.js';
import { generateLayoutSkeleton } from '../codemods/helpers/experimental-layout-skeleton.js';
import { openStore } from '../index/store.js';
import { CodemodContext } from '../codemods/context.js';

const VERSION = '0.1.0';

/**
 * Build (or pass through) a CodemodContext.
 * Opens an in-memory SQLite DB at `.dewebix/index.db` if no existing context is provided.
 */
function resolveContext(cwd: string): CodemodContext | null {
  try {
    const dbPath = join(cwd, '.dewebix', 'index.db');
    const db = openStore(dbPath);
    const verbose = process.env['DEWEBIX_VERBOSE'] === '1';
    return new CodemodContext(db, cwd, verbose);
  } catch {
    // Index does not exist — fall back to no context (back-compat).
    return null;
  }
}

function makeRefactorCmd(name: string, desc: string, builder: (cmd: Command) => Command): Command {
  const sub = new Command(name);
  sub.description(desc);
  return builder(sub);
}

export function buildRefactorCommand(_program: Command): Command {
  const refactor = new Command('refactor');
  refactor.description('Run codemod refactorings');

  // ── scaffold ────────────────────────────────────────────────────────────────
  const scaffold = makeRefactorCmd('scaffold', 'Generate React skeleton + sidecars', (cmd) => {
    cmd
      .argument('<entity>', "Entity ID (e.g. view:ordersGrid)")
      .option('--out <dir>', 'Output directory', '.')
      .option('--dry-run', 'Show diff without writing', false)
      .option('--write', 'Actually write files')
      .action(async (entity: string, opts: Record<string, unknown>) => {
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const ctx = resolveContext(cwd);
        try {
          const changes = await scaffoldCodemod(
            { entityId: entity, outDir: opts.out as string, ctx: ctx ?? undefined },
            ctx ?? undefined,
            !opts.write,
          );
          const result = await runCodemod(changes, {
            dryRun: !opts.write,
            version: VERSION,
            codemod: 'refactor/scaffold',
            ctx: ctx ?? undefined,
          });
          printManifest(result.manifest);
          process.exit(result.gating?.allowed === false ? 1 : 0);
        } catch (err) {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          process.exit(4);
        } finally {
          if (ctx) {
            try {
              (ctx as unknown as { db: { close: () => void } }).db.close();
            } catch { /* ignore */ }
          }
        }
      });
    return cmd;
  });
  refactor.addCommand(scaffold);

  // ── ids ─────────────────────────────────────────────────────────────────────
  const ids = makeRefactorCmd('ids', 'Decouple $$() cross-references', (cmd) => {
    cmd
      .argument('<paths...>', 'File paths to rewrite')
      .option('--mode <mode>', 'Mode: shim or registry', 'shim')
      .option('--dry-run', 'Show diff without writing', false)
      .option('--write', 'Actually write files')
      .action(async (paths: string[], opts: Record<string, unknown>) => {
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const ctx = resolveContext(cwd);
        try {
          const changes = processIds({
            mode: (opts.mode as 'shim' | 'registry') ?? 'shim',
            filePaths: paths,
            ctx: ctx ?? undefined,
          });
          const result = await runCodemod(changes, {
            dryRun: !opts.write,
            version: VERSION,
            codemod: 'refactor/ids',
            ctx: ctx ?? undefined,
          });
          printManifest(result.manifest);
          process.exit(result.gating?.allowed === false ? 1 : 0);
        } catch (err) {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          process.exit(4);
        } finally {
          if (ctx) {
            try {
              (ctx as unknown as { db: { close: () => void } }).db.close();
            } catch { /* ignore */ }
          }
        }
      });
    return cmd;
  });
  refactor.addCommand(ids);

  // ── proxy ───────────────────────────────────────────────────────────────────
  const proxy = makeRefactorCmd('proxy', 'Generate fetch-based ES6 proxy module', (cmd) => {
    cmd
      .argument('<name>', 'Proxy name')
      .option('--out <dir>', 'Output directory', '.')
      .option('--dry-run', 'Show diff without writing', false)
      .option('--write', 'Actually write files')
      .option('--endpoints <json>', 'JSON array of {operation,url}')
      .action(async (name: string, opts: Record<string, unknown>) => {
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const ctx = resolveContext(cwd);
        try {
          let endpoints: Array<{ operation: string; url: string }> = [];
          if (opts.endpoints) {
            try { endpoints = JSON.parse(opts.endpoints as string); } catch { /* ignore malformed JSON */ }
          }
          const changes = generateProxyModule(
            {
              name,
              entityId: `proxy:${name}`,
              endpoints,
              outDir: opts.out as string,
              ctx: ctx ?? undefined,
            },
            ctx ?? undefined,
          );
          const result = await runCodemod(changes, {
            dryRun: !opts.write,
            version: VERSION,
            codemod: 'refactor/proxy',
            ctx: ctx ?? undefined,
          });
          printManifest(result.manifest);
          process.exit(result.gating?.allowed === false ? 1 : 0);
        } catch (err) {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          process.exit(4);
        } finally {
          if (ctx) {
            try {
              (ctx as unknown as { db: { close: () => void } }).db.close();
            } catch { /* ignore */ }
          }
        }
      });
    return cmd;
  });
  refactor.addCommand(proxy);

  // ── template ───────────────────────────────────────────────────────────────
  const template = makeRefactorCmd('template', 'Convert #prop# templates to JSX render functions', (cmd) => {
    cmd
      .argument('<paths...>', 'File paths to process')
      .option('--dry-run', 'Show diff without writing', false)
      .option('--write', 'Actually write files')
      .action(async (paths: string[], opts: Record<string, unknown>) => {
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const ctx = resolveContext(cwd);
        try {
          const changes = processTemplates(
            { filePaths: paths, ctx: ctx ?? undefined },
            undefined,
            ctx ?? undefined,
          );
          const result = await runCodemod(changes, {
            dryRun: !opts.write,
            version: VERSION,
            codemod: 'refactor/template',
            ctx: ctx ?? undefined,
          });
          printManifest(result.manifest);
          process.exit(result.gating?.allowed === false ? 1 : 0);
        } catch (err) {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          process.exit(4);
        } finally {
          if (ctx) {
            try {
              (ctx as unknown as { db: { close: () => void } }).db.close();
            } catch { /* ignore */ }
          }
        }
      });
    return cmd;
  });
  refactor.addCommand(template);

  // ── wrapper ─────────────────────────────────────────────────────────────────
  const wrapper = makeRefactorCmd('wrapper', 'Replace webix-ui() with React component render', (cmd) => {
    cmd
      .argument('<entity>', 'Wrapper entity ID')
      .option('--level <level>', 'Wrapper level: L0, L1, L2, L3, unknown', 'unknown')
      .option('--component <file>', 'Component file to render')
      .option('--force', 'Override L2/L3 refusal')
      .option('--dry-run', 'Show diff without writing', false)
      .option('--write', 'Actually write files')
      .action(async (entity: string, opts: Record<string, unknown>) => {
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const ctx = resolveContext(cwd);
        try {
          const { parseWrapperLevel } = await import('../codemods/wrapper.js');
          const level = parseWrapperLevel(opts.level as string);
          const { changes, refused, reason } = refactorWrapper({
            entityId: entity,
            level,
            componentFile: opts.component as string | undefined,
            force: opts.force as boolean,
            ctx: ctx ?? undefined,
          });

          if (refused) {
            console.error(JSON.stringify({ error: { code: 'E_GATING', message: reason } }));
            process.exit(2);
          }

          const result = await runCodemod(changes, {
            dryRun: !opts.write,
            version: VERSION,
            codemod: 'refactor/wrapper',
            ctx: ctx ?? undefined,
          });
          printManifest(result.manifest);
          process.exit(result.gating?.allowed === false ? 1 : 0);
        } catch (err) {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          process.exit(4);
        } finally {
          if (ctx) {
            try {
              (ctx as unknown as { db: { close: () => void } }).db.close();
            } catch { /* ignore */ }
          }
        }
      });
    return cmd;
  });
  refactor.addCommand(wrapper);

  // ── helpers ─────────────────────────────────────────────────────────────────
  const annotate = new Command('annotate-webix-usage');
  annotate
    .description('[helper] Add @migration-annotated header to files')
    .argument('<paths...>', 'File paths to annotate')
    .option('--dry-run', 'Show diff without writing', false)
    .option('--write', 'Actually write files')
    .action(async (paths: string[], opts: Record<string, unknown>) => {
      const changes = annotateFiles({ filePaths: paths });
      const result = await runCodemod(changes, { dryRun: !opts.write, version: VERSION, codemod: 'helper/annotate-webix-usage' });
      printManifest(result.manifest);
      process.exit(0);
    });
  refactor.addCommand(annotate);

  const extractFetch = new Command('extract-data-fetch');
  extractFetch
    .description('[helper] Hoist endpoint strings to named consts')
    .argument('<paths...>', 'File paths to process')
    .option('--dry-run', 'Show diff without writing', false)
    .option('--write', 'Actually write files')
    .action(async (paths: string[], opts: Record<string, unknown>) => {
      const changes = extractDataFetch({ filePaths: paths });
      const result = await runCodemod(changes, { dryRun: !opts.write, version: VERSION, codemod: 'helper/extract-data-fetch' });
      printManifest(result.manifest);
      process.exit(0);
    });
  refactor.addCommand(extractFetch);

  const extractHandlers = new Command('extract-event-handlers');
  extractHandlers
    .description('[helper] Hoist inline handlers to named functions')
    .argument('<paths...>', 'File paths to process')
    .option('--dry-run', 'Show diff without writing', false)
    .option('--write', 'Actually write files')
    .action(async (paths: string[], opts: Record<string, unknown>) => {
      const changes = extractEventHandlers({ filePaths: paths });
      const result = await runCodemod(changes, { dryRun: !opts.write, version: VERSION, codemod: 'helper/extract-event-handlers' });
      printManifest(result.manifest);
      process.exit(0);
    });
  refactor.addCommand(extractHandlers);

  const removeDead = new Command('remove-dead-webix-imports');
  removeDead
    .description('[helper] Remove unused webix import lines')
    .argument('<paths...>', 'File paths to process')
    .option('--dry-run', 'Show diff without writing', false)
    .option('--write', 'Actually write files')
    .action(async (paths: string[], opts: Record<string, unknown>) => {
      const changes = removeDeadWebixImports({ filePaths: paths });
      const result = await runCodemod(changes, { dryRun: !opts.write, version: VERSION, codemod: 'helper/remove-dead-webix-imports' });
      printManifest(result.manifest);
      process.exit(0);
    });
  refactor.addCommand(removeDead);

  const layoutSkeleton = new Command('experimental-layout-skeleton');
  layoutSkeleton
    .description('[helper] Generate experimental React layout skeleton')
    .argument('<source>', 'Source layout file')
    .option('--dry-run', 'Show diff without writing', false)
    .option('--write', 'Actually write files')
    .action(async (source: string, opts: Record<string, unknown>) => {
      const changes = generateLayoutSkeleton({ sourceFile: source });
      const result = await runCodemod(changes, { dryRun: !opts.write, version: VERSION, codemod: 'helper/experimental-layout-skeleton' });
      printManifest(result.manifest);
      process.exit(0);
    });
  refactor.addCommand(layoutSkeleton);

  return refactor;
}
