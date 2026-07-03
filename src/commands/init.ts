/**
 * dewebix init command
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ConfigError } from '../config/errors.js';
import { defaultConfig } from '../config/defaults.js';
import { probeRepo } from '../config/probe.js';
import type { DewebixConfig } from '../config/schema.js';

const CONFIG_FILENAME = 'dewebix.config.json';
const MANAGED_COMMENT = '# managed by dewebix init — see docs/initial-spec.md §15\n';

export interface InitOptions {
  force: boolean;
  cwd?: string;
}

export interface InitResult {
  action: 'created' | 'already-exists' | 'overwritten';
  configPath: string;
  warnings?: string[];
}

export function runInit(opts: InitOptions): InitResult {
  const cwd = opts.cwd ?? process.cwd();
  const configPath = join(cwd, CONFIG_FILENAME);

  // Check for existing config
  if (existsSync(configPath)) {
    if (!opts.force) {
      // Verify existing file is readable and valid JSON
      try {
        readFileSync(configPath, 'utf-8');
        // Idempotent: file exists, return early
        return { action: 'already-exists', configPath: resolve(configPath) };
      } catch {
        throw new ConfigError(`Cannot read existing config: ${configPath}`);
      }
    }

    // With --force, verify the existing file is valid JSON
    try {
      const content = readFileSync(configPath, 'utf-8');
      // Strip leading comment if present
      const jsonContent = content.replace(/^#.*\n/, '');
      JSON.parse(jsonContent);
    } catch {
      throw new ConfigError(
        `Existing config is not valid JSON: ${configPath}`,
        'Remove the file or fix the JSON, then run init again',
      );
    }
  }

  // Probe the repo
  const probe = probeRepo(cwd);

  // Merge probe results into defaults
  const config: DewebixConfig = {
    ...defaultConfig,
    webixGlobals: probe.webixGlobals.length > 0 ? probe.webixGlobals : defaultConfig.webixGlobals,
    wrapperHints: probe.wrapperHints,
    knownReactWrapperNames:
      probe.knownReactWrapperNames.length > 0
        ? [...new Set([...defaultConfig.knownReactWrapperNames, ...probe.knownReactWrapperNames])]
        : defaultConfig.knownReactWrapperNames,
  };

  // Write the config
  const json = JSON.stringify(config, null, 2) + '\n';
  writeFileSync(configPath, MANAGED_COMMENT + json, 'utf-8');

  // Build result
  const result: InitResult = {
    action: existsSync(join(cwd, CONFIG_FILENAME)) ? 'overwritten' : 'created',
    configPath: resolve(configPath),
  };

  if (probe.warnings.length > 0) {
    result.warnings = probe.warnings;
  }

  return result;
}
