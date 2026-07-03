/**
 * Configuration errors
 */

export class ConfigError extends Error {
  readonly code = 'E_CONFIG' as const;
  readonly hint?: string;

  constructor(message: string, hint?: string) {
    super(message);
    this.name = 'ConfigError';
    this.hint = hint;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        hint: this.hint,
      },
    };
  }
}
