/**
 * dewebix plan command
 * Per m3-plan-ledger-verify.md §5 Task M3.3
 */

import { Command } from 'commander';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readLedger, initLedger, refreshPlanHash, writeLedger } from '../ledger/ledger.js';
import { runPlan, formatPlan, computePlanHash } from '../plan/plan.js';
import type { WaveNode } from '../plan/waves.js';
import { loadPlanNodes } from '../analyzers/agent-workflow.js';
import { initStore, openStore } from '../index/store.js';

export function buildPlanCommand(_program: Command, toolVersion: string): Command {
  const planCmd = new Command('plan');
  planCmd
    .description('Generate a topological migration plan with wave ordering')
    .option('--waves', 'Show wave-based migration checklist')
    .option('--strategy <s>', 'Migration strategy: strangler (default), incremental, big-bang')
    .option('--unit <entity>', 'Focus the plan on a specific migration unit')
    .option('--output-format <fmt>', 'Output format: json (default), md', 'json')
    .option('--ledger <path>', 'Path to ledger file', '.dewebix/state.json')
    .option('--refresh', 'Refresh the ledger plan hash after planning')
    .option('--nodes <json>', 'JSON array of nodes to plan (advanced/testing override)')
    .action(async (opts) => {
      try {
        // Explicit nodes are an override; normal operation plans from the sweep index.
        let nodes: WaveNode[] = [];
        if (opts.nodes) {
          try {
            nodes = JSON.parse(opts.nodes);
          } catch {
            console.error(JSON.stringify({ error: { code: 'E_USAGE', message: 'Invalid --nodes JSON' } }));
            process.exit(2);
          }
        } else {
          await initStore();
          const cwd = (opts.cwd as string) ?? process.cwd();
          const dbPath = join(cwd, '.dewebix', 'index.db');
          if (!existsSync(dbPath)) {
            console.error(JSON.stringify({ error: { code: 'E_NO_INDEX', message: `No index found at ${dbPath}. Run 'dewebix sweep' first.` } }));
            process.exit(5);
          }
          const db = openStore(dbPath);
          try {
            nodes = loadPlanNodes(db);
          } finally {
            db.close();
          }
        }

        const strategy = (opts.strategy as 'strangler' | 'incremental' | 'big-bang') ?? 'strangler';
        const outputFormat = (opts['outputFormat'] as 'json' | 'md') ?? 'json';
        const output = runPlan(nodes, {
          waves: opts.waves,
          strategy,
          unit: opts.unit,
          format: outputFormat,
          inputNodes: nodes,
        });

        const formatted = formatPlan(output, outputFormat);
        console.log(formatted);

        // Refresh ledger if requested
        if (opts.refresh) {
          const hash = computePlanHash(nodes);
          const ledger = readLedger(opts.ledger as string) ?? initLedger(hash, toolVersion, opts.ledger as string);
          const updated = refreshPlanHash(ledger, hash);
          writeLedger(updated, opts.ledger as string);
        }

        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  return planCmd;
}
