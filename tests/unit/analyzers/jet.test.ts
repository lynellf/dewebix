/**
 * Tests for src/analyzers/jet.ts (Task M5.2)
 * Per m5-stretch.md §5 Task M5.2
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { analyzeJet } from '../../../src/analyzers/jet.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const TEST_DIR = '/tmp/dewebix-jet-test';

function touch(path: string, content: string): void {
  const dir = join(TEST_DIR, path.replace(/\/[^/]+$/, ''));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(TEST_DIR, path), content, 'utf-8');
}

beforeEach(() => {
  mkdirSync(TEST_DIR, { recursive: true });
});

afterEach(() => {
  rmSync(TEST_DIR, { recursive: true, force: true });
});

describe('analyzeJet', () => {
  it('finds JetView subclasses', () => {
    touch('app/views/OrdersView.js', `
import { JetView } from 'webix-jet';
export class OrdersView extends JetView {
  config() {
    return { template: 'Orders' };
  }
}
`);
    const result = analyzeJet(TEST_DIR);
    expect(result.views.length).toBe(1);
    expect(result.views[0].className).toBe('OrdersView');
  });

  it('finds this.jet() routes', () => {
    touch('app/views/Router.js', `
export class Router extends JetView {
  init() {
    this.jet('orders', '/orders');
    this.jet('details', '/details/:id');
  }
}
`);
    const result = analyzeJet(TEST_DIR);
    expect(result.routes.length).toBeGreaterThanOrEqual(1);
    expect(result.routes.some((r) => r.path === 'orders' || r.path === 'details')).toBe(true);
  });

  it('returns analysis root and timestamp', () => {
    const result = analyzeJet(TEST_DIR);
    expect(result.analysisRoot).toBe(TEST_DIR);
    expect(result.generatedAt).toBeTruthy();
  });

  it('returns empty arrays when no JetView found', () => {
    touch('app/utils.js', 'export function helper() {}');
    const result = analyzeJet(TEST_DIR);
    expect(result.views).toEqual([]);
    expect(result.routes).toEqual([]);
  });

  it('handles files with no content', () => {
    touch('app/empty.js', '');
    const result = analyzeJet(TEST_DIR);
    expect(result.views).toEqual([]);
    expect(result.routes).toEqual([]);
  });
});
