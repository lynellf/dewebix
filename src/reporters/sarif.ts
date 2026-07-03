/**
 * SARIF 2.1.0 emitter
 * Per m3-plan-ledger-verify.md §5 Task M3.9
 *
 * Generates SARIF output for sweep and verify no-webix.
 * Validated against schema 2.1.0 fixture.
 */

export interface Finding {
  file: string;
  line?: number;
  column?: number;
  ruleId: string;
  message: string;
  severity?: 'error' | 'warning' | 'note';
}

export interface SarifOptions {
  toolVersion?: string;
  scanRoot?: string;
}

/** Rule catalog — mirrors §6.1 spec rules */
const RULE_CATALOG: Array<{
  id: string;
  name: string;
  shortDescription: string;
  fullDescription: string;
  defaultLevel: string;
}> = [
  { id: 'WX-IMPORT', name: 'WebixImport', shortDescription: 'Webix import detected', fullDescription: 'Files importing from webix packages should be migrated', defaultLevel: 'error' },
  { id: 'WX-UI-ROOT', name: 'WebixUiRoot', shortDescription: 'webix.ui() root call detected', fullDescription: 'webix.ui() calls create Webix components that should be replaced with React', defaultLevel: 'error' },
  { id: 'WX-VIEW', name: 'WebixView', shortDescription: 'webix.$子 view accessed', fullDescription: 'Direct access to webix view hierarchy should use React refs', defaultLevel: 'warning' },
  { id: 'WX-ID-DEF', name: 'WidgetIdDefinition', shortDescription: 'Widget ID defined via $$()', fullDescription: 'Widget IDs should be migrated to React component refs or data-attributes', defaultLevel: 'warning' },
  { id: 'WX-ID-REF', name: 'WidgetIdReference', shortDescription: 'Widget ID referenced via $$()', fullDescription: '$$() lookups should be replaced with component refs or React state', defaultLevel: 'warning' },
  { id: 'WX-CSS-SELECTOR', name: 'CssSelector', shortDescription: 'Webix-specific CSS class detected', fullDescription: 'Webix CSS classes (webix_*) should be migrated to CSS modules', defaultLevel: 'warning' },
  { id: 'WX-COLLECTION', name: 'Collection', shortDescription: 'Webix data collection (DataTable, TreeStore) detected', fullDescription: 'Webix data collections should be migrated to React data fetching', defaultLevel: 'error' },
  { id: 'WX-EVENT', name: 'WebixEvent', shortDescription: 'webix.event() detected', fullDescription: 'Webix event system should be replaced with React events', defaultLevel: 'warning' },
  { id: 'WX-TEMPLATE', name: 'Template', shortDescription: 'Webix template string detected', fullDescription: 'Webix templates should be converted to JSX', defaultLevel: 'warning' },
  { id: 'WX-CSS-PROP', name: 'CssProperty', shortDescription: 'Webix-specific CSS property detected', fullDescription: 'Webix CSS properties should be replaced with standard CSS', defaultLevel: 'note' },
  { id: 'WX-SKIN', name: 'Skin', shortDescription: 'Webix skin configuration detected', fullDescription: 'Webix skins should be replaced with CSS theming', defaultLevel: 'note' },
  { id: 'WX-HTML-HELPER', name: 'HtmlHelper', shortDescription: 'webix.html helper used', fullDescription: 'webix.html helpers should be replaced with DOM APIs or React equivalents', defaultLevel: 'warning' },
  { id: 'WX-LOCALE', name: 'Locale', shortDescription: 'webix.i18n usage detected', fullDescription: 'Webix i18n should be replaced with a React i18n solution', defaultLevel: 'note' },
  { id: 'WX-MISC-GLOBAL', name: 'MiscGlobal', shortDescription: 'Other Webix global APIs detected', fullDescription: 'Miscellaneous Webix global APIs should be evaluated for replacement', defaultLevel: 'warning' },
  { id: 'WX-WRAPPER', name: 'Wrapper', shortDescription: 'Webix wrapper component detected', fullDescription: 'Webix wrapper components should be migrated to React equivalents', defaultLevel: 'error' },
  { id: 'WX-PROXY-DEF', name: 'ProxyDefinition', shortDescription: 'Webix proxy definition detected', fullDescription: 'Webix proxy definitions should be replaced with fetch or axios', defaultLevel: 'warning' },
  { id: 'WX-PROXY-URL', name: 'ProxyUrl', shortDescription: 'Webix proxy URL pattern detected', fullDescription: 'Webix proxy URL patterns should be migrated to standard fetch URLs', defaultLevel: 'warning' },
  { id: 'WX-AJAX', name: 'Ajax', shortDescription: 'webix.ajax usage detected', fullDescription: 'webix.ajax should be replaced with fetch or axios', defaultLevel: 'warning' },
  { id: 'WX-PROTO', name: 'ProtoExtend', shortDescription: 'webix.protoUI/protoExtend detected', fullDescription: 'webix.protoUI/protoExtend should be replaced with React component inheritance patterns', defaultLevel: 'error' },
  { id: 'WX-PROTO-USE', name: 'ProtoUse', shortDescription: 'webix.protoUI instance used', fullDescription: 'webix.protoUI instances should be replaced with React components', defaultLevel: 'error' },
  { id: 'WX-ID-REF-MEMBER', name: 'IdRefMember', shortDescription: 'Member access on $$() result detected', fullDescription: 'Accessing members on $$() results should use typed refs', defaultLevel: 'warning' },
  { id: 'WX-EVENT-HANDLER', name: 'EventHandler', shortDescription: 'Webix event handler attached to view', fullDescription: 'Webix event handlers should be replaced with React event handlers', defaultLevel: 'warning' },
  { id: 'WX-LAYOUT', name: 'Layout', shortDescription: 'Webix layout structure detected', fullDescription: 'Webix layout configurations should be replaced with React layout components', defaultLevel: 'error' },
  { id: 'WX-DP', name: 'DataProcessor', shortDescription: 'Webix DataProcessor detected', fullDescription: 'Webix DataProcessor should be replaced with React state management + API calls', defaultLevel: 'error' },
  { id: 'WX-SYNC', name: 'Sync', shortDescription: 'webix.sync() usage detected', fullDescription: 'webix.sync() should be replaced with React data fetching patterns', defaultLevel: 'warning' },
  { id: 'WX-BIND', name: 'Bind', shortDescription: 'webix.bind() usage detected', fullDescription: 'webix.bind() should be replaced with React patterns', defaultLevel: 'warning' },
  { id: 'WX-JET', name: 'Jet', shortDescription: 'webix-jet JetView usage detected', fullDescription: 'webix-jet JetView classes should be replaced with React Router', defaultLevel: 'error' },
];

function severityToLevel(severity?: string): string | undefined {
  switch (severity) {
    case 'error': return 'error';
    case 'note': return 'note';
    case 'warning': return 'warning';
    default: return undefined;
  }
}

function findRuleCatalogEntry(ruleId: string) {
  return RULE_CATALOG.find((r) => r.id === ruleId) ?? {
    id: ruleId,
    name: ruleId,
    shortDescription: ruleId,
    fullDescription: ruleId,
    defaultLevel: 'warning',
  };
}

/** Convert findings to SARIF 2.1.0 */
export function emitSarif(
  findings: Finding[],
  opts: SarifOptions = {},
): object {
  const { toolVersion = '0.1.0' } = opts;

  const results = findings.map((f) => {
    const catalogEntry = findRuleCatalogEntry(f.ruleId);
    const level = severityToLevel(f.severity) ?? catalogEntry.defaultLevel;
    return {
      ruleId: f.ruleId,
      ruleIndex: RULE_CATALOG.findIndex((r) => r.id === f.ruleId),
      level,
      message: {
        text: f.message,
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: {
              uri: f.file,
              uriBaseId: 'SRCROOT',
            },
            region: f.line
              ? {
                  startLine: f.line,
                  startColumn: f.column ?? 1,
                }
              : undefined,
          },
        },
      ],
    };
  });

  return {
    version: '2.1.0',
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'dewebix',
            version: toolVersion,
            informationUri: 'https://github.com/ezellfrazier/dewebix',
            rules: RULE_CATALOG.map((r) => ({
              id: r.id,
              name: r.name,
              shortDescription: { text: r.shortDescription },
              fullDescription: { text: r.fullDescription },
              defaultConfiguration: { level: r.defaultLevel },
              properties: {
                tags: ['webix', 'migration'],
              },
            })),
          },
        },
        results,
        artifacts: [],
      },
    ],
  };
}
