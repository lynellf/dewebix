/**
 * CSS legacy scanner — line-by-line regex for `.webix_*` selectors.
 *
 * This scanner is a Phase 4 stub. The actual `WX-CSS-SELECTOR` rule will
 * be implemented in Phase 5 rule visitors. Here we emit findings in-memory
 * with `rule: 'pending-rule'` and `confidence: 'low'` so Phase 5 can promote
 * them without re-scanning.
 *
 * Algorithm:
 * - Split source on `\n`
 * - For each line, test against `/\.webix_[a-zA-Z0-9_-]+/g`
 * - Record each match with line number, column, selector, and snippet
 */

/** A single CSS selector finding. */
export interface CssFinding {
  /** The matched selector (without the leading dot), e.g. `'webix_hcell'`. */
  selector: string;
  /** 1-indexed line number in the source file. */
  line: number;
  /** 0-indexed column of the match start in the line. */
  column: number;
  /** Confidence level — regex-based; Phase 5 may promote to 'medium'/'high'. */
  confidence: 'low';
  /** Phase 5 will fill in the actual rule ID. */
  rule: 'pending-rule';
  /** The full line that matched, for snippet display. */
  snippet: string;
}

/** Result of scanning a CSS (or CSS-like) file. */
export interface CssScanResult {
  ok: true;
  findings: CssFinding[];
  /** Total bytes read; useful for telemetry. */
  bytesRead: number;
}

const WEBIX_SELECTOR_RE = /(\.webix_[a-zA-Z0-9_-]+)/g;

/**
 * Scan source text for `.webix_*` CSS selectors.
 *
 * @param source    - The file content.
 * @param fileRel   - Repo-relative path (used for telemetry context).
 */
export function scanCss(source: string, _fileRel: string): CssScanResult {
  const findings: CssFinding[] = [];
  const lines = source.split('\n');

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    WEBIX_SELECTOR_RE.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = WEBIX_SELECTOR_RE.exec(line)) !== null) {
      // match[1] includes the leading dot: '.webix_hcell'.
      // Store as 'webix_hcell' (no leading dot) for consistency.
      const selector = match[1].slice(1); // strip leading '.'
      findings.push({
        selector,
        line: lineIdx + 1, // 1-indexed
        column: match.index,
        confidence: 'low',
        rule: 'pending-rule',
        snippet: line,
      });
    }
  }

  return {
    ok: true,
    findings,
    bytesRead: Buffer.byteLength(source, 'utf-8'),
  };
}
