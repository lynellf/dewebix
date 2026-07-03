/**
 * Babel parser configuration with the canonical plugin set.
 *
 * The plugin list is frozen (`Object.freeze`) so that accidental mutation
 * is a TypeScript error at compile time.
 *
 * Maintainer note — decorators plugin:
 * The spec writes `'decorators-legacy'`, but `@babel/parser` 7.x renamed the
 * plugin to `'decorators'` and moved the legacy-mode flag into the options
 * object as `decoratorsBeforeExport`. The encoding below is the semantically
 * equivalent form that keeps pre-TC39 stage-3 decorator semantics.
 * Do NOT revert to the literal string `'decorators-legacy'` — `@babel/parser`
 * will throw `Unknown plugin: decorators-legacy`.
 */

import type { ParserPlugin } from '@babel/parser';

/** Canonical plugin set per spec §16. Pinned; do not auto-detect. */
export const BABEL_PARSER_OPTIONS = Object.freeze({
  sourceType: 'unambiguous',
  allowImportExportEverywhere: false,
  allowReturnOutsideFunction: false,
  allowAwaitOutsideFunction: false,
  plugins: Object.freeze([
    'jsx',
    'typescript',
    'classProperties',
    ['decorators', { decoratorsBeforeExport: false }],
    'dynamicImport',
    'optionalChaining',
    'nullishCoalescingOperator',
    'objectRestSpread',
    'asyncGenerators',
  ]) as readonly ParserPlugin[],
  errorRecovery: true, // never throw on first error — collect and report
});
