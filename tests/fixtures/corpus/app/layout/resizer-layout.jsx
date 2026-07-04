// Fixture: layout with resizer hazard
// Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md §3b.3
// Emits: WX-LAYOUT (rows), WX-VIEW (resizer, template with autoheight)

const cfg = {
  rows: [
    { view: 'resizer' },
    { view: 'template', template: '#content#', autoheight: true },
  ],
};

export default cfg;
