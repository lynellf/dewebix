/**
 * Rule-visitor types for the dewebix scanning framework.
 *
 * Matches spec §9.2 Finding contract and §6.1 rule-ID catalog.
 * The 27 rule IDs (25 spec + 2 auxiliary) are registered in registry.ts.
 */

import type { File as BabelAST } from '@babel/types';
import type { CssFinding } from '../scanners/cache-aware.js';

// ─── Rule kind (for filtering) ───────────────────────────────────────────────

/** Rule kind determines which phase / analyzer consumes it. */
export type RuleKind = 'import' | 'ui' | 'view' | 'id' | 'style' | 'collection' | 'event' | 'proxy' | 'data' | 'locale' | 'jet';

/** Milestone that owns the full implementation. Stubs carry this tag until replaced. */
export type RuleMilestone = 'M1' | 'M2' | 'M3' | 'M4';

// ─── Rule visitor ────────────────────────────────────────────────────────────

/**
 * A single rule visitor: scans a file and returns zero or more findings.
 *
 * The function is pure (no side-effects) so it can be called repeatedly
 * and in parallel with deterministic results.
 */
export type RuleVisitor = (file: RuleFile, ctx: RuleContext) => Finding[];

/** A rule is a named visitor with metadata. */
export interface Rule {
  /** Unique rule ID, e.g. `'WX-IMPORT'`. */
  id: string;
  /** Human-readable one-line description. */
  description: string;
  /** Semantic version of the rule implementation. */
  version: string;
  /** Category for filtering / grouping. */
  kind: RuleKind;
  /** Milestone that ships the full implementation. */
  milestone: RuleMilestone;
  /** Rule IDs that must have run before this one (empty = no dependencies). */
  dependencies: readonly string[];
  /**
   * The actual visitor function.
   * - For AST-bearing files: receives the parsed AST + source.
   * - For CSS files: receives cssFindings in ctx.cssFindings.
   * Returns zero or more Finding records.
   */
  visitor: RuleVisitor;
}

// ─── Finding ─────────────────────────────────────────────────────────────────

/** Confidence level of a finding. */
export type Confidence = 'low' | 'medium' | 'high';

/**
 * A finding emitted by a rule visitor.
 *
 * Shape matches spec §9.2 contract and the SQLite `findings` table schema.
 * All spans are byte offsets from the start of the file.
 */
export interface Finding {
  /**
   * Stable finding ID: `<rule>:<repo-relative-path>:<8-char-sha1>`.
   * Built via `buildFindingId()` from util/hashing.ts.
   */
  findingId: string;
  /** Rule that emitted this finding, e.g. `'WX-IMPORT'`. */
  rule: string;
  /** Repo-relative path of the file that was scanned. */
  filePath: string;
  /** Byte offset of the first character of the matched span. */
  spanStart: number;
  /** Byte offset one past the last character of the matched span. */
  spanEnd: number;
  /**
   * For WX-ID-DEF / WX-ID-REF: the widget id string value.
   * For WX-COLLECTION: the variable or collection id.
   * Unset for rules that don't name a specific entity.
   */
  entityId?: string;
  /**
   * For WX-ID-REF with a member chain: the property/method accesses
   * after the $$() call, e.g. `['getValues', 'show']`.
   * Computed by M2; M1 sets `undefined` (stub array `[]` for M1 impl).
   */
  symbol?: string;
  /**
   * The source text surrounding the match (max 200 chars).
   * Snippet is extracted at the rule level so it is stable even
   * if the surrounding code changes.
   */
  snippet: string;
  /** How confident we are that this is a real Webix construct. */
  confidence: Confidence;
  /**
   * Risk score 0–3.  Risk model lands in M2; M1 rules emit `0`.
   *   0 = informational
   *   1 = low risk
   *   2 = medium risk
   *   3 = high risk
   */
  risk: 0 | 1 | 2 | 3;
  /**
   * Human-readable suggested action for migration tooling.
   * May be empty string if no action is known.
   */
  suggestedAction: string;
  /**
   * Rule-specific extra data. Shape is rule-dependent; stored as JSON
   * in the index and returned verbatim by `dewebix explain`.
   */
  data?: Record<string, unknown>;
}

// ─── Rule context ─────────────────────────────────────────────────────────────

/**
 * Context passed to every rule visitor call.
 *
 * Provides all the information a rule needs to decide what to scan
 * and what metadata to attach to each finding.
 */
export interface RuleContext {
  /**
   * The repo-relative file path, always using forward slashes.
   * Used for building the finding ID and for display.
   */
  filePath: string;
  /**
   * The full source text of the file (for AST-based rules).
   * Undefined for CSS files (use ctx.cssFindings instead).
   */
  source?: string;
  /**
   * The parsed Babel AST (for AST-based rules).
   * Undefined for CSS files.
   */
  ast?: BabelAST;
  /**
   * CSS findings from the css-scanner (for WX-CSS-SELECTOR only).
   * Undefined for JS/TS/JSX/TSX files.
   */
  cssFindings?: CssFinding[];
  /**
   * Configured webix global names (from dewebix.config.json).
   * Defaults to `['webix', '$$']`.
   */
  webixGlobals?: readonly string[];
  /**
   * Arbitrary key/value bag for passing data between rules
   * during a single file scan (e.g., accumulated ID map).
   * Not persisted between files.
   */
  scratch?: Map<string, unknown>;
}

// ─── Rule file ────────────────────────────────────────────────────────────────

/**
 * The minimal file representation passed to every rule visitor.
 * A RuleFile is either an AST-bearing JS/TS/JSX/TSX file
 * or a CSS file (which has no AST — rule receives ctx.cssFindings).
 */
export interface RuleFile {
  /** Repo-relative path, forward-slash separated. */
  filePath: string;
  /** Source text (for JS/TS/JSX/TSX files). */
  source?: string;
}
