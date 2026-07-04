// Fixture: style coupling between view types and CSS selectors
// Per docs/m2-analyzers-suite-completion/phase-3c-styles-analyzer.md §3c.4
// Emits: WX-CSS-PROP, WX-VIEW findings

const cfg = {
  view: 'datatable',
  css: { 'my-hcell': true, headerBg: 'red' },
  id: 'orders',
};

export default cfg;
