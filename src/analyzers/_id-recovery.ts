/**
 * Phase-3 shared id-recovery helpers.
 * Mirrors the patterns inlined in src/analyzers/wrappers.ts: extracts id literals
 * from `id: 'foo'` source slices and `$$('foo')` snippets emitted by WX-ID-REF.
 *
 * NOT a public surface — prefix `_`. The wrappers analyzer keeps its own copies
 * for now (documented duplication). Promote to public and migrate wrappers in
 * Phase-4 once other dependents exist (currently 0).
 *
 * Both helpers are pure functions — no DB access.
 */

const ID_DEF_PATTERN = /id:\s*['"]([^'"]+)['"]/g;

/**
 * Extract all `id: 'value'` / `id: "value"` literals from a source file.
 * Used by WX-ID-DEF recovery: the finding data_json only carries
 * `{ webixContext, viewType }` — the id value itself must be recovered
 * from source via this regex.
 */
export function extractIdsFromSource(source: string): string[] {
  const ids: string[] = [];
  ID_DEF_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ID_DEF_PATTERN.exec(source)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

const ID_REF_SNIPPET_PATTERN = /\$\$\(['"]([^'"]+)['"]/g;

/**
 * Extract the widget id from a WX-ID-REF snippet.
 * Snippet format: `$$('idValue')` or `$$("idValue")` (as emitted by wx-id-ref.ts).
 *
 * Note: wx-id-ref.ts also emits `webix.$$('idValue')`; we handle both via the
 * same regex (both have the literal id in the snippet string).
 */
export function extractIdFromSnippet(snippet: string): string | null {
  ID_REF_SNIPPET_PATTERN.lastIndex = 0;
  const m = ID_REF_SNIPPET_PATTERN.exec(snippet);
  return m ? m[1] : null;
}
