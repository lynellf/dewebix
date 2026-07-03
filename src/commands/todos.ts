/**
 * dewebix todos command
 * Per m3-plan-ledger-verify.md §5 Task M3.5
 */

import { Command } from 'commander';
import { readFileSync, statSync, readdirSync } from 'node:fs';

/** Match DEWEBIX-TODO[WX-RULE:hash] markers */
const TODO_PATTERN = /DEWEBIX-TODO\[([^\]]+)\]/g;

export interface TodoMarker {
  file: string;
  line: number;
  ruleId: string;
  hash: string;
}

const CODE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

function isCodeFile(file: string): boolean {
  return CODE_EXTS.has(file.slice(file.lastIndexOf('.')).toLowerCase());
}

function* walkDir(dir: string): Generator<string> {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = `${dir}/${entry}`;
    try {
      const stat = statSync(full);
      if (stat.isDirectory()) {
        yield* walkDir(full);
      } else if (stat.isFile() && isCodeFile(entry)) {
        yield full;
      }
    } catch {
      continue;
    }
  }
}

export function scanForTodos(rootPaths: string[]): TodoMarker[] {
  const markers: TodoMarker[] = [];
  const seenFiles = new Set<string>();

  for (const root of rootPaths) {
    let stat: ReturnType<typeof statSync>;
    try {
      stat = statSync(root);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      for (const file of walkDir(root)) {
        if (seenFiles.has(file)) continue;
        seenFiles.add(file);
        collectMarkers(file, markers);
      }
    } else if (stat.isFile() && isCodeFile(root)) {
      if (!seenFiles.has(root)) {
        seenFiles.add(root);
        collectMarkers(root, markers);
      }
    }
  }

  // Sort deterministically
  markers.sort((a, b) => {
    const f = a.file.localeCompare(b.file);
    return f !== 0 ? f : a.line - b.line;
  });

  return markers;
}

function collectMarkers(file: string, markers: TodoMarker[]): void {
  let content: string;
  try {
    content = readFileSync(file, 'utf-8');
  } catch {
    return;
  }

  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match: RegExpExecArray | null;
    TODO_PATTERN.lastIndex = 0;
    while ((match = TODO_PATTERN.exec(line)) !== null) {
      const parts = match[1].split(':');
      markers.push({
        file,
        line: i + 1,
        ruleId: parts[0],
        hash: parts.slice(1).join(':'),
      });
    }
  }
}

export function buildTodosCommand(_program: Command): Command {
  const todosCmd = new Command('todos');
  todosCmd
    .description('List DEWEBIX-TODO markers left by scaffolds')
    .option(
      '--paths <dirs>',
      'Comma-separated directories or file paths to scan (default: src)',
      'src',
    )
    .option('--format <fmt>', 'Output format: json (default), md', 'json')
    .action((opts: Record<string, unknown>) => {
      try {
        const paths = String(opts.paths ?? 'src')
          .split(',')
          .map((p: string) => p.trim())
          .filter(Boolean);

        const markers = scanForTodos(paths);

        if (opts.format === 'md') {
          if (markers.length === 0) {
            console.log('No DEWEBIX-TODO markers found.');
            process.exit(0);
          }
          // Group by rule
          const byRule = new Map<string, TodoMarker[]>();
          for (const m of markers) {
            if (!byRule.has(m.ruleId)) byRule.set(m.ruleId, []);
            byRule.get(m.ruleId)!.push(m);
          }
          const lines: string[] = ['## Migration TODOs', ''];
          for (const [rule, items] of [...byRule.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
            lines.push(`### ${rule} (${items.length})`);
            for (const item of items) {
              lines.push(`- \`${item.file}:${item.line}\` \`${item.hash}\``);
            }
            lines.push('');
          }
          console.log(lines.join('\n'));
        } else {
          console.log(JSON.stringify({ markers, count: markers.length }, null, 2));
        }
        process.exit(0);
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }
    });

  return todosCmd;
}
