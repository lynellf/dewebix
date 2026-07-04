/**
 * Run all registered rules against a single file.
 *
 * ## Public API
 *
 * ```ts
 * import { runRulesOnFile } from './run.js';
 *
 * const findings = runRulesOnFile(
 *   { filePath: 'src/boot.js', source: 'import webix from "webix";' },
 *   { ast: parseResult.ast },
 * );
 * ```
 *
 * ## Finding deduplication
 *
 * `runRulesOnFile` guarantees deterministic output: findings are sorted
 * by `findingId` before being returned. Re-running on the same input
 * always produces the same output array (byte-for-byte identical on a
 * single run, stable across runs because finding IDs are content-addressed).
 */

import type { FileDisposition } from '../scanners/cache-aware.js';
import type { Finding, RuleContext, RuleFile } from './types.js';
import { dispatchRules } from './dispatch.js';
import { allRules } from './registry.js';

/**
 * Run all registered rules against a file given its disposition + source.
 *
 * This is the top-level entry point for the Phase 5 rule pipeline.
 *
 * @param disposition - FileDisposition from cache-aware scanner.
 * @param source     - Source text (required for AST-bearing files).
 * @param cssFindings - Cached CSS findings (for CSS files on cache hit).
 * @param webixGlobals - Configured webix globals (default: `['webix', '$$']`).
 * @returns Findings from all applicable rules, sorted by `findingId`.
 */
export function runRulesOnFile(
  disposition: FileDisposition,
  source?: string,
  cssFindings?: import('../scanners/cache-aware.js').CssFinding[],
  webixGlobals?: readonly string[],
): Finding[] {
  const findings = dispatchRules(disposition, source, cssFindings, webixGlobals);
  return sortFindings(findings);
}

/**
 * Run rules against a file given its source text and a pre-built context.
 *
 * Use this overload when you already have the AST parsed and don't need
 * to go through the cache-aware scanner.
 *
 * @param file     - The rule file (path + optional source).
 * @param ctx      - Rule context (must include `ast` for AST-based rules).
 * @returns Findings sorted by `findingId`.
 */
export function runRulesOnSource(
  file: RuleFile,
  ctx: RuleContext,
): Finding[] {
  const findings = runRulesOnSourceInner(file, ctx);
  return sortFindings(findings);
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function runRulesOnSourceInner(
  file: RuleFile,
  ctx: RuleContext,
): Finding[] {
  const cssExts = new Set(['.css', '.scss', '.less', '.sass', '.styl']);
  const ext = filePathExt(file.filePath);

  if (cssExts.has(ext)) {
    // CSS file: only WX-CSS-SELECTOR applies.
    const rule = allRules().find((r) => r.id === 'WX-CSS-SELECTOR');
    if (!rule) return [];
    return safeCall(rule, file, ctx);
  }

  // AST-based file.
  return allRules()
    .filter((r) => r.id !== 'WX-CSS-SELECTOR')
    .flatMap((rule) => safeCall(rule, file, ctx));
}

function safeCall(
  rule: import('./types.js').Rule,
  file: RuleFile,
  ctx: RuleContext,
): Finding[] {
  try {
    return rule.visitor(file, ctx);
  } catch (err) {
    console.warn(
      `[rules] Rule '${rule.id}' threw on '${file.filePath}': ${(err as Error).message}`,
    );
    return [];
  }
}

/** Sort findings by findingId for deterministic output. */
function sortFindings(findings: Finding[]): Finding[] {
  return findings.slice().sort((a, b) =>
    a.findingId < b.findingId ? -1 : a.findingId > b.findingId ? 1 : 0,
  );
}

function filePathExt(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  return dot >= 0 ? filePath.slice(dot).toLowerCase() : '';
}
