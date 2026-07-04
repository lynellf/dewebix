// Fixture: layout with skin constants (material)
// Per docs/m2-analyzers-suite-completion/phase-3b-layout-analyzer.md §3b.3
// Emits: WX-SKIN (kind: 'api', data.skinName: 'material'), WX-LAYOUT (rows ×2), WX-VIEW (≥4)

import { webix } from 'webix';

webix.skin.set('material');

const layoutConfig = {
  rows: [
    { view: 'text', id: 'searchInput', label: 'Search', labelWidth: 80 },
    { view: 'button', id: 'submitBtn', value: 'Submit' },
    { view: 'resizer' },
    {
      id: 'contentArea',
      rows: [
        { view: 'datatable', id: 'dataGrid' },
        { view: 'pager', id: 'dataPager' },
      ],
    },
  ],
};

export default layoutConfig;
