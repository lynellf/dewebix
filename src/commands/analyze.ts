/**
 * dewebix analyze command — run analyzer commands (M2/M5)
 * Per m2-analyzers-brief-explain.md / m5-stretch.md Task M5.2
 *
 * Phase 3 additions: blast-radius, layout, styles, graph, risk subcommands
 * wired to their respective analyzer modules.
 */

import { Command } from 'commander';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { analyzeJet, formatJetAnalysis } from '../analyzers/jet.js';
import { openStore, initStore } from '../index/store.js';
import { buildDossier } from '../analyzers/dossiers.js';
import { classifyAll } from '../analyzers/wrappers.js';
import { listEndpoints } from '../analyzers/proxies.js';
import { buildBlastRadius, toBlastRadiusCsv } from '../analyzers/blast-radius.js';
import { buildLayoutModel } from '../analyzers/layout.js';
import { buildStylesReport } from '../analyzers/styles.js';
import { buildGraph } from '../analyzers/graph.js';
import { exportJson } from '../analyzers/exporters/json.js';
import { exportDot } from '../analyzers/exporters/dot.js';
import { exportMermaid } from '../analyzers/exporters/mermaid.js';
import { buildRiskForFile, buildRiskForEntity } from '../analyzers/risk.js';
import { resolveTarget } from '../analyzers/target-resolver.js';

function defaultFormat(): string {
  return process.stdout.isTTY ? 'table' : 'json';
}

export function buildAnalyzeCommand(_program: Command): Command {
  const analyze = new Command('analyze');
  analyze.description('Run analyzer commands');

  // ── component ────────────────────────────────────────────────────────────────
  const component = new Command('component');
  component
    .description('[M2] Analyze a component for Webix usage')
    .argument('<entity>', 'Component entity ID (integer from entities table)')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .action(async (entity: string, opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const entityId = Number(entity);
          if (!Number.isInteger(entityId) || entityId < 1) {
            console.error(JSON.stringify({ error: { code: 'E_INVALID_ENTITY', message: `Invalid entity ID '${entity}'. Expected a positive integer.`, hint: "Look up entity IDs with 'dewebix sweep' output or query the entities table." } }));
            process.exit(3);
          }
          const dossier = buildDossier(db, entityId);
          if (!dossier) {
            console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', message: `No entity found with ID ${entityId}.`, hint: "Run 'dewebix sweep' to populate the index, then check entity IDs in the entities table." } }));
            process.exit(6);
          }
          console.log(JSON.stringify(dossier, null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(component);

  // ── blast-radius ────────────────────────────────────────────────────────────
  const blastRadius = new Command('blast-radius');
  blastRadius
    .description('[M2] Analyze blast radius of an entity/file')
    .argument('<target>', 'Target: id:<name> | file:<path> | wrapper:<path>#<name> | bare path/int')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .option('--depth <n>', 'Max traversal depth (default 3)', '3')
    .option('--csv <path>', 'Write CSV per §8.2 to this path')
    .option('--format <fmt>', 'Output format: json | table', defaultFormat())
    .action(async (target: string, opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const resolved = resolveTarget(db, target);
          if (resolved.kind === 'unresolved') {
            console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', message: `Target '${target}' could not be resolved.`, hint: 'Use id:<name>, file:<path>, or wrapper:<path>#<name>' } }));
            process.exit(6);
          }
          const depth = parseInt(opts['depth'] as string ?? '3', 10);
          const result = buildBlastRadius(db, resolved, { depth });

          if (opts['csv']) {
            const csvPath = opts['csv'] as string;
            writeFileSync(csvPath, toBlastRadiusCsv(result), 'utf-8');
            console.log(JSON.stringify({ wrote: csvPath, rows: result.rows.length }, null, 2));
          } else {
            console.log(JSON.stringify(result, null, 2));
          }
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(blastRadius);

  // ── layout ─────────────────────────────────────────────────────────────────
  const layout = new Command('layout');
  layout
    .description('[M2] Analyze layout structure (numeric skin resolution + hazards)')
    .argument('<target>', 'Target: file:<path> | entity:<id> | bare path/int')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .option('--format <fmt>', 'Output format: json | table', defaultFormat())
    .action(async (target: string, opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const resolved = resolveTarget(db, target);
          if (resolved.kind === 'unresolved') {
            console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', message: `Target '${target}' could not be resolved.`, hint: 'Use file:<path>, id:<name>, or bare path/int' } }));
            process.exit(6);
          }
          const result = buildLayoutModel(db, resolved);
          if (!result) {
            console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', message: `No layout model found for '${target}'.`, hint: 'Ensure the file has WX-LAYOUT findings.' } }));
            process.exit(6);
          }
          console.log(JSON.stringify(result, null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(layout);

  // ── proxies ─────────────────────────────────────────────────────────────────
  const proxies = new Command('proxies');
  proxies
    .description('[M2] List all proxy endpoint tables')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .action(async (opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const results = listEndpoints(db);
          console.log(JSON.stringify(results, null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(proxies);

  // ── styles ─────────────────────────────────────────────────────────────────
  const styles = new Command('styles');
  styles
    .description('[M2] Analyze Webix CSS usage')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .option('--for <entity>', 'Limit to selectors targeting this entity')
    .option('--format <fmt>', 'Output format: json | table', defaultFormat())
    .action(async (opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const result = buildStylesReport(db, { forEntity: opts['for'] as string | undefined });
          console.log(JSON.stringify(result, null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(styles);

  // ── wrappers ───────────────────────────────────────────────────────────────
  const wrappers = new Command('wrappers');
  wrappers
    .description('[M2] Classify all wrapper components (L0–L3)')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .action(async (opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const results = classifyAll(db);
          console.log(JSON.stringify(results, null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(wrappers);

  // ── graph ──────────────────────────────────────────────────────────────────
  const graph = new Command('graph');
  graph
    .description('[M2] Generate typed entity dependency graph')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .option('--around <entity>', 'BFS-limit to this entity id')
    .option('--depth <n>', 'Max depth with --around (default 3)', '3')
    .option('--format <fmt>', 'Output format: json | dot | mermaid', 'json')
    .action(async (opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const around = opts['around'] as string | undefined;
          const depth = parseInt(opts['depth'] as string ?? '3', 10);
          const format = (opts['format'] as string) ?? 'json';

          const graphResult = buildGraph(db, { around, depth });

          let output: string;
          if (format === 'dot') {
            output = exportDot(graphResult);
          } else if (format === 'mermaid') {
            output = exportMermaid(graphResult);
          } else {
            output = exportJson(graphResult);
          }
          console.log(output);
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(graph);

  // ── risk ────────────────────────────────────────────────────────────────────
  const risk = new Command('risk');
  risk
    .description('[M2] Run risk assessment on files / entities')
    .argument('<target>', 'Target: file:<path> | entity:<id> | bare path/int')
    .option('--cwd <dir>', 'Working directory', process.cwd())
    .option('--fail-on <n>', 'Exit 1 when score >= n (0..100)', '0')
    .option('--format <fmt>', 'Output format: json | table', defaultFormat())
    .action(async (target: string, opts: Record<string, unknown>) => {
      try {
        await initStore();
        const cwd = (opts['cwd'] as string) ?? process.cwd();
        const dbPath = join(cwd, '.dewebix', 'index.db');
        if (!existsSync(dbPath)) {
          console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.`, hint: 'dewebix sweep --cwd <dir>' } }));
          process.exit(5);
        }
        const db = openStore(dbPath);
        try {
          const resolved = resolveTarget(db, target);
          let result = null;

          if (resolved.kind === 'file') {
            result = buildRiskForFile(db, resolved.path);
          } else if (resolved.kind === 'entity') {
            result = buildRiskForEntity(db, resolved.entityId);
          }

          if (!result || (result.fileRisk === null && result.entityRisk === null)) {
            console.error(JSON.stringify({ error: { code: 'E_NOT_FOUND', message: `Target '${target}' could not be resolved to a file or entity.`, hint: 'Use file:<path>, entity:<id>, or bare path/int' } }));
            process.exit(6);
          }

          console.log(JSON.stringify(result, null, 2));

          // --fail-on gate: opt-in gate behavior.
          const failOn = parseInt(opts['fail-on'] as string ?? '0', 10);
          if (failOn > 0) {
            const score = result.fileRisk?.fileRiskScore ?? ((result.entityRisk?.score ?? 0) * 20);
            if (score >= failOn) {
              process.exit(1);
            }
          }
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(risk);

  // ── jet (M5) ────────────────────────────────────────────────────────────────
  const jet = new Command('jet');
  jet
    .description('[experimental] Analyze webix-jet JetView subclasses and routes')
    .option('--root <dir>', 'Root directory to scan', 'src')
    .option('--format <fmt>', 'Output format: json (default), md', 'json')
    .action((opts: Record<string, unknown>) => {
      try {
        const rootDir = (opts.root as string) ?? 'src';
        const result = analyzeJet(rootDir);
        if (opts.format === 'md') {
          console.log(formatJetAnalysis(result));
        } else {
          console.log(JSON.stringify(result, null, 2));
        }
        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  analyze.addCommand(jet);

  return analyze;
}
