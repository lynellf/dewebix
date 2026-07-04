/**
 * data_json shape contract per rule.
 *
 * Each rule emits `Finding.data` (rule-specific). The DB stores it as JSON
 * in `findings.data_json`. This module is the single source of truth for
 * what each rule's data looks like — analyzers read this to deserialize.
 *
 * Pattern: a const per rule ID mapping rule → TS interface name.
 * Use the interface at the rule's emit site and the analyzer's read site.
 *
 * Phase 2 analyzers (`analyzers/wrappers.ts`, `analyzers/proxies.ts`,
 * `analyzers/dossiers.ts`) read from `findings.data_json` and must
 * deserialize using these shapes.  If a shape changes, update this
 * module and the corresponding analyzer.
 *
 * Runtime type-checks live with each visitor's unit tests
 * (asserting `data` shape via `toMatchObject`).
 */

// ─── Proxy tier ───────────────────────────────────────────────────────────────

export interface WxProxyDefData {
  name: string;
  hasLoad: boolean;
  hasSave: boolean;
  hasResult: boolean;
  spanStart: number;
  spanEnd: number;
  transformBody?: string;
}

export interface WxProxyUrlData {
  prefix: string;
  target: string;
  context: 'url' | 'save' | 'load' | 'ajax' | 'source';
}

// ─── Ajax ────────────────────────────────────────────────────────────────────

export interface WxAjaxData {
  verb: string;
  url?: string;
  sync: boolean;
}

// ─── Wrapper ─────────────────────────────────────────────────────────────────

export interface WxWrapperData {
  componentName: string;
  file: string;
  spanStart: number;
  spanEnd: number;
  heuristics: string[];
}

// ─── Event tier ──────────────────────────────────────────────────────────────

export interface WxEventData {
  eventName: string;
  handlerName: string;
  spanStart: number;
  spanEnd: number;
}

export interface WxEventHandlerData {
  eventName: string;
  calls: string[];
}

// ─── Template ────────────────────────────────────────────────────────────────

export interface WxTemplateData {
  templateBody: string | null;
  fields: string[];
  isFunction?: boolean;
}

// ─── Layout ─────────────────────────────────────────────────────────────────

export interface WxLayoutData {
  layoutType: 'rows' | 'cols' | 'cells' | 'body';
  childCount: number;
  spanStart: number;
  spanEnd: number;
}

// ─── Style ──────────────────────────────────────────────────────────────────

export interface WxCssPropData {
  skinName: string | null;
  context: 'inline' | 'config';
}

export interface WxSkinData {
  skinName: string;
  kind: 'api' | 'css-prop';
}

// ─── HTML helper ─────────────────────────────────────────────────────────────

export interface WxHtmlHelperData {
  method: string;
  args: string[];
}

// ─── Locale ─────────────────────────────────────────────────────────────────

export interface WxLocaleData {
  method: string;
  locale?: string;
}

// ─── Misc ───────────────────────────────────────────────────────────────────

export interface WxMiscGlobalData {
  method: string;
}

// ─── Proto ──────────────────────────────────────────────────────────────────

export interface WxProtoData {
  name: string;
  kind: string;
  spanStart: number;
  spanEnd: number;
}

export interface WxProtoUseData {
  protoName: string;
  usageSpan: { start: number; end: number };
}

// ─── ID ref member ───────────────────────────────────────────────────────────

export interface WxIdRefMemberData {
  idRef: string;
  members: string[];
}

// ─── Mapping ────────────────────────────────────────────────────────────────

export const RULE_DATA_SHAPES = {
  'WX-PROXY-DEF': 'WxProxyDefData',
  'WX-PROXY-URL': 'WxProxyUrlData',
  'WX-AJAX': 'WxAjaxData',
  'WX-WRAPPER': 'WxWrapperData',
  'WX-EVENT': 'WxEventData',
  'WX-EVENT-HANDLER': 'WxEventHandlerData',
  'WX-TEMPLATE': 'WxTemplateData',
  'WX-LAYOUT': 'WxLayoutData',
  'WX-CSS-PROP': 'WxCssPropData',
  'WX-SKIN': 'WxSkinData',
  'WX-HTML-HELPER': 'WxHtmlHelperData',
  'WX-LOCALE': 'WxLocaleData',
  'WX-MISC-GLOBAL': 'WxMiscGlobalData',
  'WX-PROTO': 'WxProtoData',
  'WX-PROTO-USE': 'WxProtoUseData',
  'WX-ID-REF-MEMBER': 'WxIdRefMemberData',
} as const;
