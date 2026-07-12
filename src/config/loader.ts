/**
 * Configuration loader with precedence:
 * 1. --config <path> CLI flag
 * 2. DEWEBIX_CONFIG environment variable
 * 3. Walk-up from cwd looking for dewebix.config.json
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ConfigError } from './errors.js';
import { validate, type DewebixConfig } from './schema.js';
import { defaultConfig } from './defaults.js';

const CONFIG_FILENAME = 'dewebix.config.json';

export interface LoadConfigOptions {
  configPath?: string;
  cwd?: string;
}

export function loadConfig(opts: LoadConfigOptions = {}): DewebixConfig {
  const cwd = opts.cwd ?? process.cwd();
  let rawPath: string | undefined;

  // 1. --config flag
  if (opts.configPath) {
    rawPath = resolve(opts.configPath);
  }
  // 2. DEWEBIX_CONFIG env
  else if (process.env.DEWEBIX_CONFIG) {
    rawPath = resolve(process.env.DEWEBIX_CONFIG);
  }
  // 3. Walk up from cwd
  else {
    rawPath = findConfigFile(cwd);
  }

  // If no config found, return defaults
  if (!rawPath) {
    return defaultConfig;
  }

  // Load the file
  let raw: unknown;
  try {
    const content = readFileSync(rawPath, 'utf-8');
    // `init` adds a single managed-comment header; accept that generated form
    // while keeping the rest of the config strict JSON.
    raw = JSON.parse(content.replace(/^#.*(?:\r?\n|$)/, ''));
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e.code === 'ENOENT') {
      throw new ConfigError(`Config file not found: ${rawPath}`);
    }
    throw new ConfigError(`Failed to read config file: ${e.message ?? String(err)}`);
  }

  // Validate
  const result = validate(raw);
  if (!result.ok) {
    throw new ConfigError(
      `Invalid config: ${result.errors.join('; ')}`,
      'Fix the errors in dewebix.config.json and try again',
    );
  }

  return result.config;
}

export function findConfigFile(startDir: string): string | undefined {
  let dir = resolve(startDir);
  const root = resolve('/');

  while (dir !== root) {
    const configPath = join(dir, CONFIG_FILENAME);
    if (existsSync(configPath)) {
      return configPath;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }

  // Check root as well
  const rootConfig = join(root, CONFIG_FILENAME);
  if (existsSync(rootConfig)) {
    return rootConfig;
  }

  return undefined;
}

export function configPath(opts: LoadConfigOptions = {}): string | undefined {
  const cwd = opts.cwd ?? process.cwd();

  if (opts.configPath) {
    return resolve(opts.configPath);
  }
  if (process.env.DEWEBIX_CONFIG) {
    return resolve(process.env.DEWEBIX_CONFIG);
  }
  return findConfigFile(cwd);
}
