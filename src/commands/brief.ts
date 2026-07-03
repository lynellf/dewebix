/**
 * dewebix brief command — generate migration brief (M2)
 * Per m2-analyzers-brief-explain.md
 */

import { Command } from 'commander';

export function buildBriefCommand(_program: Command): Command {
  const brief = new Command('brief');
  brief
    .description('[not implemented in M2] Generate a 10-section migration brief')
    .option('--check-sections', 'Verify all 10 sections are present')
    .option('--format <fmt>', 'Output format: json, md', 'md')
    .action((_opts: Record<string, unknown>) => {
      console.error(
        JSON.stringify({
          error: {
            code: 'E_NOT_IMPLEMENTED_M2',
            message: 'brief command not yet fully implemented',
            hint: 'Run dewebix plan --waves to see a basic migration plan',
            note: 'M2 brief requires the full analyzer suite from m2-analyzers-brief-explain.md',
          },
        }),
      );
      process.exit(1);
    });
  return brief;
}
