import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

describe('build assets', () => {
  it('includes index migrations required by the compiled CLI', () => {
    expect(existsSync(join(__dirname, '../../../dist/index/sql/0001-init.sql'))).toBe(true);
  });
});
