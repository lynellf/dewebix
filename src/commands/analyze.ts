/**
 * dewebix analyze command — run analyzer commands (M2/M5)
 * Per m2-analyzers-brief-explain.md / m5-stretch.md Task M5.2
 */

import { Command } from 'commander';
import { analyzeJet, formatJetAnalysis } from '../analyzers/jet.js';

export function buildAnalyzeCommand(_program: Command): Command {
  const analyze = new Command('analyze');
  analyze.description('Run analyzer commands');

  // ── component ────────────────────────────────────────────────────────────────
  const component = new Command('component');
  component
    .description('[M2] Analyze a component for Webix usage')
    .argument('<entity>', 'Component entity ID')
    .action((entity: string) => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: `analyze component: ${entity} — requires M2 analyzer suite`, hint: 'Implement analyzers per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(component);

  // ── blast-radius ───────────────────────────────────────────────────────────
  const blastRadius = new Command('blast-radius');
  blastRadius
    .description('[M2] Analyze blast radius of a wrapper')
    .argument('<entity>', 'Wrapper entity ID')
    .action((entity: string) => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: `analyze blast-radius: ${entity} — requires M2 analyzer suite`, hint: 'Implement analyzers per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(blastRadius);

  // ── layout ─────────────────────────────────────────────────────────────────
  const layout = new Command('layout');
  layout
    .description('[M2] Analyze layout structure')
    .argument('<entity>', 'Layout entity ID')
    .action((entity: string) => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: `analyze layout: ${entity} — requires M2 analyzer suite`, hint: 'Implement analyzers per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(layout);

  // ── proxies ─────────────────────────────────────────────────────────────────
  const proxies = new Command('proxies');
  proxies
    .description('[M2] Analyze proxy endpoint patterns')
    .action(() => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: 'analyze proxies — requires M2 analyzer suite', hint: 'Implement analyzers per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(proxies);

  // ── styles ─────────────────────────────────────────────────────────────────
  const styles = new Command('styles');
  styles
    .description('[M2] Analyze Webix CSS usage')
    .action(() => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: 'analyze styles — requires M2 analyzer suite', hint: 'Implement analyzers per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(styles);

  // ── wrappers ───────────────────────────────────────────────────────────────
  const wrappers = new Command('wrappers');
  wrappers
    .description('[M2] Analyze wrapper components')
    .action(() => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: 'analyze wrappers — requires M2 analyzer suite + WX-WRAPPER rule', hint: 'Implement WX-WRAPPER per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(wrappers);

  // ── graph ──────────────────────────────────────────────────────────────────
  const graph = new Command('graph');
  graph
    .description('[M2] Generate entity dependency graph')
    .option('--format <fmt>', 'Output format: json, dot', 'json')
    .action((_opts: Record<string, unknown>) => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: 'analyze graph — requires M2 graph module', hint: 'Implement graph module per m2-analyzers-brief-explain.md' } }));
      process.exit(1);
    });
  analyze.addCommand(graph);

  // ── risk ───────────────────────────────────────────────────────────────────
  const risk = new Command('risk');
  risk
    .description('[M2] Run risk assessment on files')
    .argument('<files...>', 'Files to assess')
    .action((_files: string[]) => {
      console.error(JSON.stringify({ error: { code: 'E_NOT_IMPLEMENTED_M2', message: 'analyze risk — requires M2 risk model', hint: 'Implement risk model per m2-analyzers-brief-explain.md §10' } }));
      process.exit(1);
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
