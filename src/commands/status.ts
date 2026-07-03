/**
 * dewebix status command
 * Per m3-plan-ledger-verify.md §5 Task M3.5
 */

import { Command } from 'commander';
import { readLedger } from '../ledger/ledger.js';
import { computeCoverage, suggestNextEntity } from '../ledger/schema.js';

export function buildStatusCommand(_program: Command): Command {
  const statusCmd = new Command('status');
  statusCmd
    .description('Show ledger summary and migration coverage')
    .option('--ledger <path>', 'Path to ledger file', '.dewebix/state.json')
    .option('--format <fmt>', 'Output format: json (default), table', 'json')
    .action((opts: Record<string, unknown>) => {
      try {
        const ledgerPath = (opts.ledger as string) ?? '.dewebix/state.json';
        const ledger = readLedger(ledgerPath);
        if (!ledger) {
          console.log(
            JSON.stringify({
              error: { code: 'E_USAGE', message: `Ledger not found at ${ledgerPath}` },
            }),
          );
          process.exit(0);
        }

        const coverage = computeCoverage(ledger);
        const suggested = suggestNextEntity(ledger);
        const stale = ledger.planHash === ''; // will be set after first plan

        const result = {
          coverage,
          suggestedNext: suggested,
          stale,
          entityCount: Object.keys(ledger.entities).length,
          planHash: ledger.planHash,
          lastEvent: ledger.log[ledger.log.length - 1] ?? null,
        };

        if (opts.format === 'table') {
          const lines: string[] = [];
          lines.push(`Plan Hash:   ${ledger.planHash || '(unset)'}`);
          lines.push(`Coverage:    ${coverage.percent}% (${coverage.migrated + coverage.verified}/${coverage.total})`);
          lines.push(`  migrated:     ${coverage.migrated}`);
          lines.push(`  verified:     ${coverage.verified}`);
          lines.push(`  in-progress:  ${coverage.inProgress}`);
          lines.push(`  pending:      ${coverage.pending}`);
          lines.push(`  blocked:      ${coverage.blocked}`);
          lines.push(`  deferred:     ${coverage.deferred}`);
          if (suggested) lines.push(`Next:         ${suggested}`);
          console.log(lines.join('\n'));
        } else {
          console.log(JSON.stringify(result, null, 2));
        }
        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  return statusCmd;
}
