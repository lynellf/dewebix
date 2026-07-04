/**
 * Unit tests for _id-recovery helpers.
 * Per docs/m2-analyzers-suite-completion/phase-3a-blast-radius-analyzer.md §3a.1
 */

import { describe, it, expect } from 'vitest';
import { extractIdsFromSource, extractIdFromSnippet } from '../../../src/analyzers/_id-recovery.js';

describe('extractIdsFromSource', () => {
  it('returns empty array for empty source', () => {
    expect(extractIdsFromSource('')).toEqual([]);
  });

  it('extracts single-quoted id literals', () => {
    const source = `const cfg = { id: 'orders', view: 'datatable' };`;
    expect(extractIdsFromSource(source)).toEqual(['orders']);
  });

  it('extracts double-quoted id literals', () => {
    const source = `webix.ui({ id: "orders", rows: [] });`;
    expect(extractIdsFromSource(source)).toEqual(['orders']);
  });

  it('extracts multiple id literals', () => {
    const source = `
      const cfg1 = { id: 'header' };
      const cfg2 = { id: "body" };
      const cfg3 = { id: 'footer' };
    `;
    expect(extractIdsFromSource(source)).toEqual(['header', 'body', 'footer']);
  });

  it('ignores non-id patterns', () => {
    const source = `
      const name = 'orders';
      const label = 'Enter id here';
      const view = 'datatable';
    `;
    // Only 'id: "..."' patterns should match; name, label, view should not.
    expect(extractIdsFromSource(source)).toEqual([]);
  });

  it('handles id in nested objects', () => {
    const source = `
      const layout = {
        rows: [
          { id: 'toolbar', view: 'toolbar' },
          { id: 'grid', view: 'datatable' },
        ]
      };
    `;
    expect(extractIdsFromSource(source)).toEqual(['toolbar', 'grid']);
  });

  it('resets lastIndex between calls to avoid stale state', () => {
    // Call twice with same source — should not double-extract.
    const source = `id: 'orders'`;
    expect(extractIdsFromSource(source)).toEqual(['orders']);
    expect(extractIdsFromSource(source)).toEqual(['orders']);
  });
});

describe('extractIdFromSnippet', () => {
  it('returns null for empty snippet', () => {
    expect(extractIdFromSnippet('')).toBeNull();
  });

  it('extracts single-quoted $$ references', () => {
    const snippet = "$$('orders').getValues()";
    expect(extractIdFromSnippet(snippet)).toBe('orders');
  });

  it('extracts double-quoted $$ references', () => {
    const snippet = '$$("orders").getSelectedItem()';
    expect(extractIdFromSnippet(snippet)).toBe('orders');
  });

  it('returns null when no $$ pattern present', () => {
    const snippet = 'webix.$$(something)';
    // Pattern specifically looks for $$('...') or $$("...")
    expect(extractIdFromSnippet(snippet)).toBeNull();
  });

  it('extracts from complex snippet', () => {
    const snippet = "const values = $$('orders').getValues(); const item = $$('grid').getItem(1);";
    expect(extractIdFromSnippet(snippet)).toBe('orders');
  });

  it('resets lastIndex between calls', () => {
    const snippet = "$$('orders')";
    expect(extractIdFromSnippet(snippet)).toBe('orders');
    expect(extractIdFromSnippet(snippet)).toBe('orders');
  });
});
