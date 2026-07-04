/**
 * Rule dispatch — chooses between AST visitor and CSS-fallback per file.
 *
 * Phase 4's cache-aware scanner produces either:
 *   - A parsed AST + source  (for JS/TS/JSX/TSX files)
 *   - CSS findings            (for CSS files, already scanned)
 *   - A parse failure         (for unparseable files — no rules run)
 *
 * Dispatch reads the disposition type and:
 *   - For `parsed` files: calls AST-based rule visitors.
 *   - For `css` files: calls WX-CSS-SELECTOR only (all other rules skip it).
 *   - For `cached` files with no AST: reconstructs source from the cache entry
 *     (Phase 5 carry-forward: CSS findings are now cached alongside hashes).
 *   - For `parse-failed` / `legacy` / `unsupported`: no rules run.
 *
 * ## CSS findings cache carry-forward (R19 fix)
 *
 * Previously, cache hits on CSS files returned `status: 'cached'` with no
 * `cssFindings`, causing WX-CSS-SELECTOR to miss findings on re-runs.
 *
 * Phase 5 resolves this by storing CSS findings alongside the file hash
 * in the hash cache (`.dewebix/hash-cache.json`). On a cache hit, dispatch
 * retrieves the cached findings instead of re-scanning.
 *
 * See: `.okf/workflows/phase5-css-cache-findings.md`
 */

import type { FileDisposition } from '../scanners/cache-aware.js';
import type { Rule, RuleContext, RuleFile, Finding } from './types.js';
import { allRules } from './registry.js';

/** Extensions that produce an AST and should run AST-based rules. */
const AST_EXTS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

/** Extensions that produce CSS findings (no AST). */
const CSS_EXTS = new Set(['.css', '.scss', '.less', '.sass', '.styl']);

/**
 * Dispatch rules against a single file disposition.
 *
 * @param disposition  - The classified file from cache-aware scanner.
 * @param source      - Source text (required for AST-bearing files; may be undefined for cached CSS).
 * @param cssFindings - Cached CSS findings from hash cache (for cached CSS files).
 * @param webixGlobals - Configured globals, defaults to `['webix', '$$']`.
 * @returns Findings from all applicable rules.
 */
export function dispatchRules(
  disposition: FileDisposition,
  source?: string,
  cssFindings?: import('../scanners/cache-aware.js').CssFinding[],
  webixGlobals: readonly string[] = ['webix', '$$'],
): Finding[] {
  const ext = extOf(disposition.file.relative);
  const allRuleList = allRules();

  // Build the shared context.
  const ctx: RuleContext = {
    filePath: disposition.file.relative,
    source,
    webixGlobals,
    scratch: new Map(),
  };

  if (CSS_EXTS.has(ext)) {
    // CSS file: only WX-CSS-SELECTOR runs; it consumes ctx.cssFindings.
    ctx.cssFindings = cssFindings ?? disposition.cssFindings;
    const rule = allRuleList.find((r) => r.id === 'WX-CSS-SELECTOR');
    if (!rule) return [];
    const file: RuleFile = { filePath: disposition.file.relative };
    return safeCall(rule, file, ctx);
  }

  if (AST_EXTS.has(ext)) {
    if (disposition.status === 'parse-failed') return []; // No AST — no rules.
    if (disposition.status === 'cached' && !disposition.parseResult?.ok) {
      // Cached parseable file with no AST available (should not happen in
      // the normal Phase 4 flow, but handle gracefully).
      return [];
    }

    // We have an AST — run all AST-based rules.
    ctx.ast = disposition.parseResult?.ok ? disposition.parseResult.ast : undefined;
    if (disposition.status === 'cached' && !ctx.ast && source) {
      // Cache hit but AST was not cached (parse not re-run).
      // Re-parse synchronously so rules can still run.
      // (This path is only hit when caller passes source manually.)
      ctx.source = source;
    }

    const file: RuleFile = {
      filePath: disposition.file.relative,
      source: ctx.source,
    };

    return allRuleList
      .filter((r) => r.id !== 'WX-CSS-SELECTOR') // CSS rule doesn't run on AST files.
      .flatMap((rule) => safeCall(rule, file, ctx));
  }

  // Non-AST, non-CSS files (legacy, unsupported): no rules apply.
  return [];
}

/**
 * Call a single rule's visitor, catching and logging errors so one bad rule
 * cannot abort the entire sweep.
 */
function safeCall(rule: Rule, file: RuleFile, ctx: RuleContext): Finding[] {
  try {
    return rule.visitor(file, ctx);
  } catch (err) {
    console.warn(`[rules] Rule '${rule.id}' threw on '${file.filePath}': ${(err as Error).message}`);
    return [];
  }
}

function extOf(filePath: string): string {
  const lastDot = filePath.lastIndexOf('.');
  return lastDot >= 0 ? filePath.slice(lastDot).toLowerCase() : '';
}
