/**
 * Default configuration values (M1 subset from spec §15)
 */

import type { DewebixConfig } from './schema.js';

export const defaultConfig: DewebixConfig = {
  roots: ['.'],
  include: ['src/**/*.{js,jsx,ts,tsx}', 'styles/**/*.{css,scss,less}'],
  exclude: ['**/node_modules/**', '**/dist/**', '**/*.min.js'],
  webixGlobals: ['webix', '$$'],
  webix: {
    version: 'auto',
  },
  aliases: 'auto',
  customProxyPrefixes: [],
  wrapperHints: [],
  knownReactWrapperNames: ['WebixView', 'WebixWidget', 'WebixHost'],
  react: {
    version: 18,
    style: 'function-components',
  },
  targets: {
    table: 'vanilla',
    data: 'fetch',
    state: 'module',
    forms: 'vanilla',
    styles: 'css-modules',
  },
  verify: {
    allowTodos: true,
  },
  ledger: '.dewebix/state.json',
};
