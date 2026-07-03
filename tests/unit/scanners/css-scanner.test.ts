import { describe, it, expect } from 'vitest';
import { scanCss } from '../../../src/scanners/css-scanner.js';

describe('scanCss', () => {
  it('detects .webix_hcell', () => {
    const source = 'tr > .webix_hcell { color: red; }';
    const result = scanCss(source, 'styles.css');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].selector).toBe('webix_hcell');
  });

  it('does not detect .weebix_hcell (typo)', () => {
    const source = 'tr > .weebix_hcell { color: red; }';
    const result = scanCss(source, 'styles.css');
    expect(result.findings).toHaveLength(0);
  });

  it('detects multiple selectors on one line', () => {
    const source = '.webix_a, .webix_b { display: block; }';
    const result = scanCss(source, 'styles.css');
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0].selector).toBe('webix_a');
    expect(result.findings[1].selector).toBe('webix_b');
  });

  it('reports correct line numbers', () => {
    const source = 'line1\nline2\n.webix_x {}\nline4';
    const result = scanCss(source, 'styles.css');
    expect(result.findings[0].line).toBe(3);
  });

  it('confidence is always low', () => {
    const source = '.webix_hcell {}';
    const result = scanCss(source, 'styles.css');
    for (const f of result.findings) {
      expect(f.confidence).toBe('low');
    }
  });

  it('rule is pending-rule', () => {
    const source = '.webix_hcell {}';
    const result = scanCss(source, 'styles.css');
    for (const f of result.findings) {
      expect(f.rule).toBe('pending-rule');
    }
  });

  it('empty source returns zero findings', () => {
    const result = scanCss('', 'styles.css');
    expect(result.findings).toHaveLength(0);
  });

  it('snippet field is the matched line', () => {
    const source = 'tr > .webix_hcell { color: red; }';
    const result = scanCss(source, 'styles.css');
    expect(result.findings[0].snippet).toBe('tr > .webix_hcell { color: red; }');
  });

  it('detects .webix_* with hyphens and digits', () => {
    const source = '.webix_my-cell-2 {}';
    const result = scanCss(source, 'styles.css');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].selector).toBe('webix_my-cell-2');
  });

  it('detects in SCSS-like nested rules', () => {
    const source = '.foo { .webix_bar { color: red; } }';
    const result = scanCss(source, 'styles.css');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].selector).toBe('webix_bar');
  });

  it('bytesRead equals source byte length', () => {
    const source = '.webix_hcell {}';
    const result = scanCss(source, 'styles.css');
    expect(result.bytesRead).toBe(Buffer.byteLength(source, 'utf-8'));
  });

  it('determinism: same source → identical findings array', () => {
    const source = '.webix_hcell {}\n.webix_data {}\n';
    const r1 = scanCss(source, 'styles.css');
    const r2 = scanCss(source, 'styles.css');
    expect(r1.findings).toEqual(r2.findings);
  });
});
