/**
 * dewebix watch command — incremental re-scan on file change
 * Per m5-stretch.md §5 Task M5.1
 *
 * Uses Node's built-in fs.watch (cross-platform; chokidar deferred).
 * On startup: runs full sweep.
 * On change: runs incremental sweep (re-uses existing index).
 */

import { watch as fsWatch } from 'node:fs';
import { statSync, readFileSync } from 'node:fs';
import { setTimeout, clearTimeout } from 'timers';
import { createHash } from 'node:crypto';
import { Command } from 'commander';
import { runSweep } from './sweep.js';

interface WatchEntry {
  path: string;
  mtime: number;
  hash: string;
}

const CODE_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

function isCodeFile(p: string): boolean {
  return CODE_EXTS.has(p.slice(p.lastIndexOf('.')).toLowerCase());
}

function computeHash(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

/** Debounce helper */
function debounce<Args extends unknown[]>(fn: (...args: Args) => void, ms: number): (...args: Args) => void {
  let timer: ReturnType<typeof setTimeout>;
  return (...args: Args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** Watch a directory and emit events on file changes */
export function watchDir(
  dir: string,
  onChange: (changed: string, kind: 'added' | 'modified' | 'deleted') => void,
  _onError: (err: Error) => void,
): { close: () => void } {
  const entries = new Map<string, WatchEntry>();
  let watcher: ReturnType<typeof fsWatch>;

  function scanDir(path: string): void {
    try {
      const files = (process as unknown as { readdirSync: typeof import('node:fs')['readdirSync'] }).readdirSync?.(path) ?? [];
      for (const file of files) {
        const full = `${path}/${file}`;
        try {
          const stat = statSync(full);
          if (stat.isDirectory() && file !== 'node_modules' && file !== '.git' && file !== 'dist') {
            scanDir(full);
          } else if (stat.isFile() && isCodeFile(full)) {
            const content = readFileSync(full, 'utf-8');
            const hash = computeHash(content);
            entries.set(full, { path: full, mtime: stat.mtimeMs, hash });
          }
        } catch {
          continue;
        }
      }
    } catch {
      // Ignore
    }
  }

  scanDir(dir);

  const handleChange = debounce((eventType: string, filename: string | null) => {
    if (!filename) return;
    const full = `${dir}/${filename}`;
    if (!isCodeFile(full)) return;

    try {
      const stat = statSync(full);
      if (eventType === 'rename' || eventType === 'delete') {
        // File deleted
        if (entries.has(full)) {
          entries.delete(full);
          onChange(full, 'deleted');
        }
      } else {
        // File added or modified
        const content = readFileSync(full, 'utf-8');
        const hash = computeHash(content);
        const prev = entries.get(full);
        if (!prev) {
          entries.set(full, { path: full, mtime: stat.mtimeMs, hash });
          onChange(full, 'added');
        } else if (prev.hash !== hash) {
          entries.set(full, { path: full, mtime: stat.mtimeMs, hash });
          onChange(full, 'modified');
        }
      }
    } catch {
      // File may have been deleted
    }
  }, 500);

  watcher = fsWatch(dir, { recursive: true }, (eventType, filename) => {
    handleChange(eventType ?? 'change', filename);
  });

  return {
    close() {
      watcher.close();
    },
  };
}

export function buildWatchCommand(_program: Command): Command {
  const watchCmd = new Command('watch');
  watchCmd
    .description('[experimental] Watch for file changes and incrementally re-scan')
    .option('--dir <path>', 'Directory to watch', 'src')
    .option('--quiet', 'Suppress output except errors')
    .option('--poll <ms>', 'Poll interval in ms (default: 500)', parseInt, 500)
    .action((opts: Record<string, unknown>) => {
      const dir = (opts.dir as string) ?? 'src';
      const quiet = opts.quiet as boolean;
      const cwd = (opts['cwd'] as string | undefined) ?? process.cwd();

      if (quiet) {
        // Suppress all output
      } else {
        console.error(`[dewebix:watch] Watching ${dir} for changes...`);
        console.error(`[dewebix:watch] On change: will run incremental sweep`);
        console.error(`[dewebix:watch] Press Ctrl+C to stop`);
      }

      // Run initial full sweep on startup.
      if (!quiet) console.error('[dewebix:watch] Running initial sweep...');
      try {
        const initial = runSweep({ cwd, incremental: false, verbose: false });
        if (!quiet) {
          console.error(
            `[dewebix:watch] Initial sweep: ${initial.filesScanned} files, ${initial.findingsWritten} findings (${Math.round(initial.totalMs)}ms)`,
          );
        }
        console.log(
          JSON.stringify({
            event: 'sweep-complete',
            filesScanned: initial.filesScanned,
            findingsWritten: initial.findingsWritten,
            totalMs: Math.round(initial.totalMs),
          }),
        );
      } catch (err) {
        console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
        process.exit(4);
      }

      const w = watchDir(
        dir,
        (changed, kind) => {
          if (!quiet) {
            console.error(`[dewebix:watch] ${kind}: ${changed}`);
          }

          // Run incremental sweep on file change.
          try {
            const result = runSweep({ cwd, incremental: true, verbose: false });
            console.log(
              JSON.stringify({
                event: 'sweep-complete',
                kind,
                path: changed,
                filesScanned: result.filesScanned,
                findingsWritten: result.findingsWritten,
                totalMs: Math.round(result.totalMs),
              }),
            );
          } catch (err) {
            console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: String(err) } }));
          }
        },
        (err) => {
          console.error(JSON.stringify({ error: { code: 'E_INTERNAL', message: err.message } }));
          process.exit(4);
        },
      );

      // Handle SIGINT
      process.on('SIGINT', () => {
        w.close();
        if (!quiet) console.error('\n[dewebix:watch] Stopped.');
        process.exit(0);
      });
    });

  return watchCmd;
}
