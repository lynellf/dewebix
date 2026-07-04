/**
 * WX-CSS-SELECTOR — detects `.webix_*` selectors in stylesheets.
 *
 * This rule consumes the CSS findings produced by `src/scanners/css-scanner.ts`
 * (Phase 4). It does NOT traverse an AST — it operates on the findings array
 * already in `ctx.cssFindings`.
 *
 * The rule promotes `pending-rule` findings from the CSS scanner to
 * `WX-CSS-SELECTOR` findings with proper finding IDs.
 *
 * ## Finding-ID strategy
 *
 * Unlike AST-based rules, CSS findings have no AST path. We use:
 *   - Rule: `WX-CSS-SELECTOR`
 *   - Entity ID: the selector string (e.g. `'webix_hcell'`)
 *   - "AST path": the line number encoded as a string `'line:<N>'`
 *
 * This makes the finding ID stable across edits that don't change the
 * selector itself.
 */


import { emitFinding } from './emit.js';
import type { Rule, RuleFile, RuleContext, Finding } from './types.js';

// ─── Visitor ─────────────────────────────────────────────────────────────────

function scan(file: RuleFile, ctx: RuleContext): Finding[] {
  const cssFindings = ctx.cssFindings;
  if (!cssFindings || cssFindings.length === 0) return [];

  const source = file.source ?? ctx.source ?? '';
  const findings: Finding[] = [];

  for (const cssFinding of cssFindings) {
    // The css-scanner emits findings with rule='pending-rule'.
    // Only process our own.
    if (cssFinding.rule !== 'pending-rule' && cssFinding.rule !== 'WX-CSS-SELECTOR') {
      continue;
    }

    // Compute byte offset: sum lengths of all lines before this one + the column.
    // This is approximate but gives a stable span for the finding ID.
    const lines = source.split('\n');
    let spanStart = 0;
    for (let i = 0; i < cssFinding.line - 1; i++) {
      spanStart += lines[i].length + 1; // +1 for newline
    }
    spanStart += cssFinding.column;
    const spanEnd = spanStart + cssFinding.selector.length + 1; // +1 for leading dot

    findings.push(
      emitFinding({
        rule: 'WX-CSS-SELECTOR',
        filePath: file.filePath,
        // CSS has no AST path; use 'line:<N>' as a synthetic path element.
        astPath: [`line:${cssFinding.line}`, cssFinding.selector],
        entityId: cssFinding.selector,
        spanStart,
        spanEnd,
        source,
        confidence: cssFinding.confidence,
        risk: 0,
        suggestedAction: `Review '.webix_${cssFinding.selector}' selector for migration to CSS modules.`,
        data: {
          selector: cssFinding.selector,
          line: cssFinding.line,
          column: cssFinding.column,
        },
      }),
    );
  }

  return findings;
}

// ─── Rule export ─────────────────────────────────────────────────────────────

export const WX_CSS_SELECTOR: Rule = {
  id: 'WX-CSS-SELECTOR',
  description: '`.webix_*` CSS selector in stylesheets.',
  version: '1.0.0',
  kind: 'style',
  milestone: 'M1',
  dependencies: [],
  visitor: scan,
};
