# Rule Registry

All 27 rule IDs (25 from spec §6.1 + 2 auxiliary) are registered here.
Each rule is an independent, unit-testable visitor: `scan(file, ctx) → Finding[]`.

---

## M1 — Implemented rules (Phase 5)

| Rule ID | Kind | Description |
|---|---|---|
| `WX-IMPORT` | import | Webix entry-point: `import … from 'webix'`, `require('webix')`, `window.webix` |
| `WX-UI-ROOT` | ui | Top-level `webix.ui({…})` call (UI root mount) |
| `WX-VIEW` | view | Every `view: "<type>"` in Webix config objects |
| `WX-ID-DEF` | id | `id:` widget definitions inside Webix configs |
| `WX-ID-REF` | id | Widget ID references via `$$("x")` / `webix.$$("x")` |
| `WX-CSS-SELECTOR` | style | `.webix_*` CSS selectors in stylesheets |
| `WX-COLLECTION` | collection | `new webix.DataCollection(…)` / `new webix.TreeCollection(…)` |

Each M1 rule has ≥ 3 unit tests covering positive, negative, and tricky cases.

---

## M2 — Stub rules (full implementation in M2)

| Rule ID | Kind | Description |
|---|---|---|
| `WX-EVENT` | event | Inline `on:` event handler property assignments |
| `WX-TEMPLATE` | ui | Webix template strings (`{ template: '…' }`) |
| `WX-CSS-PROP` | style | Webix-specific `css:` property values |
| `WX-SKIN` | style | Webix skin constants and skin API calls |
| `WX-HTML-HELPER` | ui | `webix.html.*` helper function usage |
| `WX-LOCALE` | locale | `webix.i18n.*` locale configuration |
| `WX-MISC-GLOBAL` | ui | Miscellaneous global `webix.*` API calls |
| `WX-WRAPPER` | ui | React/Webix wrapper component patterns |
| `WX-PROXY-DEF` | proxy | `webix.proxy()` proxy definitions |
| `WX-PROXY-URL` | proxy | Proxy URL patterns in data widget configs |
| `WX-AJAX` | data | `webix.ajax()` data-fetch calls |
| `WX-PROTO` | ui | `webix.proto` / `webix.protoUI` prototype definitions |
| `WX-PROTO-USE` | ui | Usage of proto-defined custom components |
| `WX-ID-REF-MEMBER` | id | Extended member chain analysis on `$$()` refs (auxiliary, extends WX-ID-REF) |
| `WX-EVENT-HANDLER` | event | Event handler body and call-graph analysis (auxiliary, extends WX-EVENT) |
| `WX-LAYOUT` | view | Layout container structures (`rows`, `cols`, `cells`) |

---

## M3 — Stub rules (full implementation in M3)

| Rule ID | Kind | Description |
|---|---|---|
| `WX-DP` | data | DataProcessor instantiation and configuration |
| `WX-SYNC` | data | `sync()` calls between DataCollection and widgets |
| `WX-BIND` | data | Cross-widget `bind()` calls and `$bind` usage |

---

## M4 — Stub rule (full implementation in M4)

| Rule ID | Kind | Description |
|---|---|---|
| `WX-JET` | jet | Webix Jet view classes, routes, and Jet-specific constructs |

---

## Registry API

```ts
import { allRules, getRule, rulesFor, rulesForMilestone } from './index.js';

allRules();              // → Rule[]  (all 27 rules)
getRule('WX-IMPORT');    // → Rule | undefined
rulesFor('view');        // → Rule[]  (all view-kind rules)
rulesForMilestone('M1'); // → Rule[]  (the 7 M1 implemented rules)
```

## Finding shape

All findings match spec §9.2:

```ts
interface Finding {
  findingId: string;   // '<rule>:<path>:<8-hex-sha1>'
  rule: string;        // e.g. 'WX-IMPORT'
  filePath: string;    // repo-relative path
  spanStart: number;   // byte offset
  spanEnd: number;     // byte offset
  entityId?: string;   // widget id, collection name, etc.
  symbol?: string;     // consumed API member (M2)
  snippet: string;     // ≤ 200 chars of surrounding source
  confidence: 'low' | 'medium' | 'high';
  risk: 0 | 1 | 2 | 3; // M1 rules always emit 0
  suggestedAction: string;
  data?: Record<string, unknown>;
}
```
