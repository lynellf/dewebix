/**
 * Babel parser wrapper — parses JS/TS/JSX/TSX source text into an AST.
 *
 * The parser abstraction handles:
 * - Dispatching to the correct plugin set per file extension
 * - Collecting errors via `errorRecovery: true` (never throws)
 * - Providing byte-offset locations for later rule visitors
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import * as parser from '@babel/parser';
import type { File as BabelAST } from '@babel/types';
import { BABEL_PARSER_OPTIONS } from './parser-options.js';

/** Successful parse result. */
export interface ParseSuccess {
  ok: true;
  ast: BabelAST;
  /**
   * Byte offsets of the AST in the source file.
   * `loc.start` is the offset of the first character of the first node;
   * `loc.end` is the offset of the first character past the last node.
   */
  loc: { start: number; end: number };
}

/** Failed parse result (errors collected via errorRecovery). */
export interface ParseFailure {
  ok: false;
  errors: Array<{
    code: string;
    message: string;
    line: number;
    column: number;
  }>;
}

export type ParseResult = ParseSuccess | ParseFailure;

/**
 * Parse a JS/TS/JSX/TSX source string.
 *
 * The @babel/parser `parse()` function returns a `ParseResult<File>` which is
 * `File & { errors: null | ParseError[] }`. The errors are attached directly
 * to the return value (not nested under an `ast` property).
 */
export function parseSource(source: string, ext: string): ParseResult {
  // Clone the frozen base options and adjust plugin set per extension.
  const options = buildOptions(ext);

  let result: parser.ParseResult;
  try {
    result = parser.parse(source, options);
  } catch (err: unknown) {
    // Even with errorRecovery: true, some errors (e.g. unclosed tokens) throw.
    // Wrap them as parse failures.
    const babelError = err as { loc?: { line: number; column: number }; message?: string; code?: string };
    return {
      ok: false,
      errors: [
        {
          code: babelError.code ?? 'PARSE_ERROR',
          message: babelError.message ?? String(err),
          line: babelError.loc?.line ?? 1,
          column: babelError.loc?.column ?? 0,
        },
      ],
    };
  }

  // result.errors is null when there are no errors (with errorRecovery: false,
  // parse() would throw instead). With errorRecovery: true, errors is an array.
  if (result.errors != null && result.errors.length > 0) {
    return {
      ok: false,
      errors: result.errors.map((err) => ({
        code: err.code ?? 'PARSE_ERROR',
        message: err.message,
        line: err.loc?.line ?? 1,
        column: err.loc?.column ?? 0,
      })),
    };
  }

  // The result IS the AST (a File node).
  const startOffset = result.start ?? 0;
  const endOffset = result.end ?? source.length;

  return {
    ok: true,
    ast: result as BabelAST,
    loc: { start: startOffset, end: endOffset },
  };
}

/**
 * Convenience: read a file from disk and parse it.
 *
 * @param filePath - Absolute path to the file.
 */
export async function parseFile(filePath: string): Promise<ParseResult> {
  const content = (await fs.readFile(filePath, 'utf-8')) as string;
  const ext = path.extname(filePath).toLowerCase();
  return parseSource(content, ext);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build parser options for a given file extension.
 *
 * Dispatch table:
 *   .js / .mjs / .cjs  → jsx OFF, typescript OFF
 *   .jsx               → jsx ON
 *   .ts                → typescript ON
 *   .tsx               → jsx ON, typescript ON
 *
 * The canonical options already include `jsx` and `typescript`; we strip
 * plugins that don't apply to the given extension.
 */
function buildOptions(ext: string): parser.ParserOptions {
  // BABEL_PARSER_OPTIONS.plugins is frozen (readonly). Cast it to the mutable
  // form needed for the per-extension filtering.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const basePlugins = BABEL_PARSER_OPTIONS.plugins as any as Array<
    | string
    | [string, Record<string, unknown>]
  >;
  const plugins = [...basePlugins];

  const isJs = ext === '.js' || ext === '.mjs' || ext === '.cjs';
  const isJsx = ext === '.jsx';

  // Strip jsx plugin for plain .js files.
  if (isJs) removePlugin(plugins, 'jsx');
  // Strip typescript plugin for .js/.jsx files.
  if (isJs || isJsx) removePlugin(plugins, 'typescript');

  return {
    sourceType: 'unambiguous',
    allowImportExportEverywhere: false,
    allowReturnOutsideFunction: false,
    allowAwaitOutsideFunction: false,
    plugins: plugins as parser.ParserOptions['plugins'],
    errorRecovery: true,
  };
}

function removePlugin(
  plugins: Array<string | [string, Record<string, unknown>]>,
  name: string,
): void {
  const idx = plugins.findIndex((p) =>
    typeof p === 'string' ? p === name : p[0] === name,
  );
  if (idx !== -1) plugins.splice(idx, 1);
}
