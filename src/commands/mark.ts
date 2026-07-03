/**
 * dewebix mark command
 * Per m3-plan-ledger-verify.md §5 Task M3.5
 */

import { Command } from 'commander';
import { readLedger, writeLedger, markEntity } from '../ledger/ledger.js';
import type { EntityStatus } from '../ledger/schema.js';

const VALID_STATUSES: EntityStatus[] = [
  'pending',
  'in-progress',
  'migrated',
  'verified',
  'blocked',
  'deferred',
];

export function buildMarkCommand(_program: Command): Command {
  const markCmd = new Command('mark');
  markCmd
    .description('Update an entity status in the ledger')
    .argument('<entity>', 'Entity ID to update')
    .requiredOption('-s, --status <status>', `New status: ${VALID_STATUSES.join(', ')}`)
    .option('--by <author>', 'Author/agent making the change')
    .option('--notes <text>', 'Free-text notes')
    .option('--risks <risks>', 'Comma-separated risk tokens')
    .option('--ledger <path>', 'Path to ledger file', '.dewebix/state.json')
    .action((entity: string, opts: Record<string, unknown>) => {
      try {
        const status = opts.status as EntityStatus;
        if (!VALID_STATUSES.includes(status)) {
          console.error(
            JSON.stringify({
              error: {
                code: 'E_USAGE',
                message: `Invalid status: ${status}. Valid: ${VALID_STATUSES.join(', ')}`,
              },
            }),
          );
          process.exit(2);
        }

        const ledgerPath = (opts.ledger as string) ?? '.dewebix/state.json';
        const ledger = readLedger(ledgerPath);
        if (!ledger) {
          console.error(
            JSON.stringify({
              error: {
                code: 'E_USAGE',
                message: `Ledger not found at ${ledgerPath}. Run 'dewebix init' or 'dewebix plan --refresh' first.`,
              },
            }),
          );
          process.exit(2);
        }

        const risks = opts.risks
          ? String(opts.risks).split(',').map((r: string) => r.trim()).filter(Boolean)
          : undefined;

        const updated = markEntity(ledger, entity, status, {
          by: opts.by as string | undefined,
          notes: opts.notes as string | undefined,
          risks,
        });

        writeLedger(updated, ledgerPath);

        // Idempotent check
        const prev = ledger.entities[entity];
        const idempotent = prev?.status === status && prev?.by === (opts.by as string | undefined);

        const result = {
          entity,
          status,
          updatedAt: updated.entities[entity]?.updatedAt,
          ledgerPath,
          ...(idempotent ? { note: 'No change (idempotent)' } : {}),
        };
        console.log(JSON.stringify(result, null, 2));
        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  return markCmd;
}
