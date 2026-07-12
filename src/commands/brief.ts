/**
 * dewebix brief command — generate migration brief (M2)
 * Per m2-analyzers-brief-explain.md
 */

import { Command } from 'commander';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildAgentBrief } from '../analyzers/agent-workflow.js';
import { initStore, openStore } from '../index/store.js';

export function buildBriefCommand(_program: Command): Command {
  const brief = new Command('brief');
  brief
    .description('Generate an index-backed migration orientation brief')
    .option('--cwd <dir>', 'Working directory')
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
          console.log(JSON.stringify(buildAgentBrief(db), null, 2));
          process.exit(0);
        } finally {
          db.close();
        }
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });
  return brief;
}
