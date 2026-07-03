/**
 * Dewebix configuration schema (M1 subset from spec §15)
 */

export interface DewebixConfig {
  roots: string[];
  include: string[];
  exclude: string[];
  webixGlobals: string[];
  webix: {
    version: 'auto' | string;
  };
  aliases: 'auto' | Record<string, string>;
  customProxyPrefixes: string[];
  wrapperHints: string[];
  knownReactWrapperNames: string[];
  react: {
    version: number;
    style: 'function-components';
  };
  targets: {
    table: 'vanilla' | 'tanstack';
    data: 'fetch' | 'axios';
    state: 'module' | 'zustand' | 'jotai';
    forms: 'vanilla' | 'react-hook-form';
    styles: 'css-modules' | 'styled-components' | 'tailwind';
  };
  verify: {
    allowTodos: boolean;
    typecheckCommand?: string;
    lintCommand?: string;
    testCommand?: string;
  };
  ledger: string;
}

// Known top-level keys — any other key is an error
const KNOWN_KEYS = new Set<string>([
  'roots',
  'include',
  'exclude',
  'webixGlobals',
  'webix',
  'aliases',
  'customProxyPrefixes',
  'wrapperHints',
  'knownReactWrapperNames',
  'react',
  'targets',
  'verify',
  'ledger',
]);

export interface ValidationResult {
  ok: true;
  config: DewebixConfig;
}

export interface ValidationError {
  ok: false;
  errors: string[];
}

export function validate(raw: unknown): ValidationResult | ValidationError {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, errors: ['Config must be an object'] };
  }

  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  // Unknown keys
  for (const key of Object.keys(obj)) {
    if (!KNOWN_KEYS.has(key)) {
      errors.push(`Unknown config key: '${key}'`);
    }
  }

  // Required array fields
  for (const field of [
    'roots',
    'include',
    'exclude',
    'webixGlobals',
    'customProxyPrefixes',
    'wrapperHints',
    'knownReactWrapperNames',
  ] as const) {
    if (!(field in obj)) {
      errors.push(`Missing required field: '${field}'`);
    } else if (!Array.isArray(obj[field])) {
      errors.push(`'${field}' must be an array`);
    }
  }

  // roots
  if (Array.isArray(obj.roots)) {
    for (const item of obj.roots) {
      if (typeof item !== 'string') {
        errors.push('roots must contain strings');
      }
    }
  }

  // include
  if (Array.isArray(obj.include)) {
    for (const item of obj.include) {
      if (typeof item !== 'string') {
        errors.push('include must contain strings');
      }
    }
  }

  // exclude
  if (Array.isArray(obj.exclude)) {
    for (const item of obj.exclude) {
      if (typeof item !== 'string') {
        errors.push('exclude must contain strings');
      }
    }
  }

  // webixGlobals
  if (Array.isArray(obj.webixGlobals)) {
    for (const item of obj.webixGlobals) {
      if (typeof item !== 'string') {
        errors.push('webixGlobals must contain strings');
      }
    }
  }

  // webix
  if (!('webix' in obj)) {
    errors.push('Missing required field: webix');
  } else if (typeof obj.webix !== 'object' || obj.webix === null) {
    errors.push('webix must be an object');
  } else {
    const webix = obj.webix as Record<string, unknown>;
    if (!('version' in webix)) {
      errors.push('webix.version is required');
    } else if (typeof webix.version !== 'string' && webix.version !== 'auto') {
      errors.push('webix.version must be a string or "auto"');
    }
  }

  // aliases
  if (
    'aliases' in obj &&
    typeof obj.aliases !== 'string' &&
    (typeof obj.aliases !== 'object' || obj.aliases === null)
  ) {
    errors.push('aliases must be "auto" or an object');
  }

  // react
  if ('react' in obj) {
    if (typeof obj.react !== 'object' || obj.react === null) {
      errors.push('react must be an object');
    } else {
      const react = obj.react as Record<string, unknown>;
      if (typeof react.version !== 'number') {
        errors.push('react.version must be a number');
      }
      if (react.style !== 'function-components') {
        errors.push('react.style must be "function-components"');
      }
    }
  } else {
    errors.push('Missing required field: react');
  }

  // targets
  if ('targets' in obj) {
    if (typeof obj.targets !== 'object' || obj.targets === null) {
      errors.push('targets must be an object');
    } else {
      const targets = obj.targets as Record<string, unknown>;
      const validTable = ['vanilla', 'tanstack'];
      const validData = ['fetch', 'axios'];
      const validState = ['module', 'zustand', 'jotai'];
      const validForms = ['vanilla', 'react-hook-form'];
      const validStyles = ['css-modules', 'styled-components', 'tailwind'];

      if (!validTable.includes(targets.table as string)) {
        errors.push(`targets.table must be one of: ${validTable.join(', ')}`);
      }
      if (!validData.includes(targets.data as string)) {
        errors.push(`targets.data must be one of: ${validData.join(', ')}`);
      }
      if (!validState.includes(targets.state as string)) {
        errors.push(`targets.state must be one of: ${validState.join(', ')}`);
      }
      if (!validForms.includes(targets.forms as string)) {
        errors.push(`targets.forms must be one of: ${validForms.join(', ')}`);
      }
      if (!validStyles.includes(targets.styles as string)) {
        errors.push(`targets.styles must be one of: ${validStyles.join(', ')}`);
      }
    }
  } else {
    errors.push('Missing required field: targets');
  }

  // verify
  if ('verify' in obj) {
    if (typeof obj.verify !== 'object' || obj.verify === null) {
      errors.push('verify must be an object');
    } else {
      const verify = obj.verify as Record<string, unknown>;
      if (typeof verify.allowTodos !== 'boolean') {
        errors.push('verify.allowTodos must be a boolean');
      }
    }
  } else {
    errors.push('Missing required field: verify');
  }

  // ledger
  if ('ledger' in obj && typeof obj.ledger !== 'string') {
    errors.push('ledger must be a string');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    config: obj as unknown as DewebixConfig,
  };
}
