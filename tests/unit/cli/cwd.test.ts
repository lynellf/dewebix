import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const DEWEBIX_BIN = join(__dirname, '../../../dist/bin/dewebix.js');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('CLI --cwd', () => {
  it('runs init in the requested target directory', () => {
    const target = mkdtempSync(join(tmpdir(), 'dewebix-cwd-'));
    tempDirs.push(target);

    execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'init'], { encoding: 'utf-8' });

    expect(existsSync(join(target, 'dewebix.config.json'))).toBe(true);
  });

  it('scans a React/Webix component through the compiled CLI', () => {
    const target = mkdtempSync(join(tmpdir(), 'dewebix-cli-sweep-'));
    tempDirs.push(target);
    mkdirSync(join(target, 'src'));
    writeFileSync(
      join(target, 'src', 'orders.jsx'),
      'webix.ui({ view: "datatable", id: "orders" });\n',
      'utf-8',
    );

    execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'init'], { encoding: 'utf-8' });
    execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'sweep'], { encoding: 'utf-8' });
    const inventory = execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'inventory'], {
      encoding: 'utf-8',
    });
    const inventoryItems = JSON.parse(inventory) as Array<{ id: number; kind: string }>;
    const viewId = inventoryItems.find((item) => item.kind === 'view')?.id;
    const brief = execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'brief'], {
      encoding: 'utf-8',
    });
    const plan = execFileSync('node', [DEWEBIX_BIN, '--cwd', target, 'plan', '--waves'], {
      encoding: 'utf-8',
    });
    const dossier = execFileSync(
      'node',
      [DEWEBIX_BIN, '--cwd', target, 'analyze', 'component', String(viewId)],
      { encoding: 'utf-8' },
    );

    expect(inventoryItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'view', name: 'orders', file: 'src/orders.jsx' }),
    ]));
    expect(JSON.parse(brief)).toMatchObject({
      summary: { files: 1, entities: 2 },
      nextCommands: expect.arrayContaining(['dewebix plan --waves']),
    });
    expect(JSON.parse(plan).order).toEqual(expect.arrayContaining(['1', '2']));
    expect(JSON.parse(dossier)).toMatchObject({
      entityId: String(viewId),
      kind: 'view',
      definingFile: { path: 'src/orders.jsx' },
    });
  });
});
