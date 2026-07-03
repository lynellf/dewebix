/**
 * dewebix explain command (M2)
 * Per m2-analyzers-brief-explain.md
 */

import { Command } from 'commander';

export function buildExplainCommand(_program: Command): Command {
  const explain = new Command('explain');
  explain
    .description('[not implemented in M2] Explain a rule, finding, or recipe')
    .argument('<subject>', 'Rule ID, finding ID, or recipe name')
    .option('--format <fmt>', 'Output format: json, text', 'text')
    .action((subject: string) => {
      // Check if it's a known rule
      const KNOWN_RULES: Record<string, string> = {
        'WX-IMPORT': 'Imports from webix packages — should be migrated to React equivalents',
        'WX-UI-ROOT': 'webix.ui() calls — root of a Webix component tree',
        'WX-VIEW': 'Direct access to webix view hierarchy — use React refs instead',
        'WX-ID-DEF': 'Widget ID defined via $$() — use React refs or data-attributes',
        'WX-ID-REF': 'Widget ID referenced via $$() — use component refs or React state',
        'WX-CSS-SELECTOR': 'Webix-specific CSS classes — migrate to CSS modules',
        'WX-COLLECTION': 'Webix data collections — migrate to React data fetching',
        'WX-EVENT': 'webix.event() usage — replace with React events',
        'WX-TEMPLATE': 'Webix template strings — convert to JSX',
        'WX-CSS-PROP': 'Webix CSS properties — replace with standard CSS',
        'WX-SKIN': 'Webix skin configuration — replace with CSS theming',
        'WX-HTML-HELPER': 'webix.html helper usage — replace with DOM APIs',
        'WX-LOCALE': 'webix.i18n usage — replace with React i18n solution',
        'WX-MISC-GLOBAL': 'Other Webix global APIs — evaluate for replacement',
        'WX-WRAPPER': 'Webix wrapper component — migrate to React equivalents',
        'WX-PROXY-DEF': 'Webix proxy definition — replace with fetch or axios',
        'WX-PROXY-URL': 'Webix proxy URL — migrate to standard fetch URLs',
        'WX-AJAX': 'webix.ajax usage — replace with fetch or axios',
        'WX-PROTO': 'webix.protoUI/protoExtend — replace with React patterns',
        'WX-PROTO-USE': 'webix.protoUI instance usage — replace with React components',
        'WX-ID-REF-MEMBER': 'Member access on $$() result — use typed refs',
        'WX-EVENT-HANDLER': 'Webix event handlers — replace with React event handlers',
        'WX-LAYOUT': 'Webix layout structure — replace with React layout components',
        'WX-DP': 'Webix DataProcessor — replace with React state + API calls',
        'WX-SYNC': 'webix.sync() — replace with React data fetching patterns',
        'WX-BIND': 'webix.bind() — replace with React patterns',
        'WX-JET': 'webix-jet JetView — replace with React Router',
      };

      const rule = KNOWN_RULES[subject];
      if (rule) {
        console.log(JSON.stringify({ rule: subject, description: rule, format: 'text' }, null, 2));
        process.exit(0);
      }

      console.error(JSON.stringify({
        error: {
          code: 'E_NOT_IMPLEMENTED_M2',
          message: `explain '${subject}' — full explain/cookbook requires M2 implementation`,
          hint: 'Known rules: ' + Object.keys(KNOWN_RULES).join(', '),
        },
      }));
      process.exit(1);
    });
  return explain;
}
