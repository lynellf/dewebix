/**
 * Tests for src/codemods/manifest.ts (Task M4.1)
 * Per m4-codemods.md §5 Task M4.1
 */

import { describe, it, expect } from 'vitest';
import { createManifest, type FileChange } from '../../../src/codemods/manifest.js';

describe('createManifest', () => {
  it('creates manifest with correct version', () => {
    const changes: FileChange[] = [];
    const manifest = createManifest('refactor/scaffold', false, changes);
    expect(manifest.version).toBe('1.0');
  });

  it('sets dryRun flag', () => {
    const changes: FileChange[] = [];
    expect(createManifest('refactor/scaffold', true, changes).dryRun).toBe(true);
    expect(createManifest('refactor/scaffold', false, changes).dryRun).toBe(false);
  });

  it('computes stats correctly', () => {
    const changes: FileChange[] = [
      { path: 'a.js', action: 'create' },
      { path: 'b.js', action: 'modify' },
      { path: 'c.js', action: 'skip' },
      { path: 'd.js', action: 'delete' },
    ];
    const manifest = createManifest('refactor/ids', false, changes);
    expect(manifest.stats.created).toBe(1);
    expect(manifest.stats.modified).toBe(1);
    expect(manifest.stats.skipped).toBe(1);
    expect(manifest.stats.deleted).toBe(1);
  });

  it('includes codemod kind', () => {
    const manifest = createManifest('refactor/wrapper', false, []);
    expect(manifest.codemod).toBe('refactor/wrapper');
  });

  it('includes timestamp', () => {
    const manifest = createManifest('helper/annotate-webix-usage', false, []);
    expect(manifest.timestamp).toBeTruthy();
    expect(new Date(manifest.timestamp).getTime()).toBeLessThanOrEqual(Date.now());
  });
});
