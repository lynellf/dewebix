/**
 * dewebix help --format json — emit command schemas as JSON
 * Per m5-stretch.md §5 Task M5.5 / spec §20
 */

export interface CommandSchema {
  name: string;
  description: string;
  options?: OptionSchema[];
  arguments?: ArgumentSchema[];
  subcommands?: CommandSchema[];
  experimental?: boolean;
  milestone?: string;
}

export interface OptionSchema {
  name: string;
  short?: string;
  description: string;
  type?: string;
  default?: string;
  required?: boolean;
}

export interface ArgumentSchema {
  name: string;
  description: string;
  required?: boolean;
}

// Augment OptionSchema to allow 'required' for arguments (used in ArgumentSchema)

/** Build command schema for all M1–M5 commands */
export function buildCommandSchemas(): CommandSchema[] {
  const m1: CommandSchema[] = [
    {
      name: 'init',
      description: 'Initialize dewebix configuration in the current directory',
      options: [{ name: '--force', description: 'Overwrite existing configuration' }],
      milestone: 'M1',
    },
    {
      name: 'sweep',
      description: 'Build or refresh the Webix usage index',
      options: [
        { name: '--incremental', description: 'Only scan changed files since last sweep' },
        { name: '--format', description: 'Output format: json, sarif, table', type: 'string', default: 'table' },
      ],
      milestone: 'M1',
    },
    {
      name: 'inventory',
      description: 'List indexed Webix entities',
      options: [{ name: '--kind', description: 'Filter by entity kind', type: 'string' }],
      milestone: 'M1',
    },
    {
      name: 'doctor',
      description: 'Check environment and configuration sanity',
      options: [],
      milestone: 'M1',
    },
    {
      name: 'cache',
      description: 'Cache management commands',
      subcommands: [
        { name: 'clear', description: 'Clear the dewebix index and hash cache', options: [], milestone: 'M1' },
      ],
      milestone: 'M1',
    },
  ];

  const m2: CommandSchema[] = [
    {
      name: 'brief',
      description: 'Generate a 10-section migration brief',
      options: [
        { name: '--check-sections', description: 'Verify all 10 sections are present', type: 'boolean' },
        { name: '--format', description: 'Output format: json, md', type: 'string', default: 'md' },
      ],
      milestone: 'M2',
    },
    {
      name: 'explain',
      description: 'Explain a rule, finding, or recipe',
      arguments: [{ name: 'subject', description: 'Rule ID, finding ID, or recipe name', required: true }],
      options: [{ name: '--format', description: 'Output format: json, text', type: 'string', default: 'text' }],
      milestone: 'M2',
    },
    {
      name: 'analyze',
      description: 'Run analyzer commands',
      subcommands: [
        { name: 'component', description: 'Analyze a component for Webix usage', milestone: 'M2' },
        { name: 'blast-radius', description: 'Analyze blast radius of a wrapper', milestone: 'M2' },
        { name: 'layout', description: 'Analyze layout structure', milestone: 'M2' },
        { name: 'proxies', description: 'Analyze proxy endpoint patterns', milestone: 'M2' },
        { name: 'styles', description: 'Analyze Webix CSS usage', milestone: 'M2' },
        { name: 'wrappers', description: 'Analyze wrapper components', milestone: 'M2' },
        { name: 'graph', description: 'Generate entity dependency graph', milestone: 'M2' },
        { name: 'risk', description: 'Run risk assessment on files', milestone: 'M2' },
        { name: 'jet', description: 'Analyze webix-jet JetView subclasses and routes', experimental: true, milestone: 'M5' },
      ],
      milestone: 'M2',
    },
  ];

  const m3: CommandSchema[] = [
    {
      name: 'plan',
      description: 'Generate a topological migration plan with wave ordering',
      options: [
        { name: '--waves', description: 'Show wave-based migration checklist', type: 'boolean' },
        { name: '--strategy', description: 'Migration strategy: strangler, incremental, big-bang', type: 'string', default: 'strangler' },
        { name: '--unit', description: 'Focus plan on a specific migration unit', type: 'string' },
        { name: '--format', description: 'Output format: json, md', type: 'string', default: 'json' },
        { name: '--refresh', description: 'Refresh the ledger plan hash after planning', type: 'boolean' },
      ],
      milestone: 'M3',
    },
    {
      name: 'mark',
      description: 'Update an entity status in the ledger',
      arguments: [{ name: 'entity', description: 'Entity ID to update', required: true }],
      options: [
        { name: '--status', short: '-s', description: 'New status: pending, in-progress, migrated, verified, blocked, deferred', required: true, type: 'string' },
        { name: '--by', description: 'Author/agent making the change', type: 'string' },
        { name: '--notes', description: 'Free-text notes', type: 'string' },
        { name: '--risks', description: 'Comma-separated risk tokens', type: 'string' },
        { name: '--ledger', description: 'Path to ledger file', type: 'string', default: '.dewebix/state.json' },
      ],
      milestone: 'M3',
    },
    {
      name: 'status',
      description: 'Show ledger summary and migration coverage',
      options: [
        { name: '--ledger', description: 'Path to ledger file', type: 'string', default: '.dewebix/state.json' },
        { name: '--format', description: 'Output format: json, table', type: 'string', default: 'json' },
      ],
      milestone: 'M3',
    },
    {
      name: 'todos',
      description: 'List DEWEBIX-TODO markers left by scaffolds',
      options: [
        { name: '--paths', description: 'Comma-separated directories or file paths to scan', type: 'string', default: 'src' },
        { name: '--format', description: 'Output format: json, md', type: 'string', default: 'json' },
      ],
      milestone: 'M3',
    },
    {
      name: 'verify',
      description: 'Verify Webix-free status, wrapper contracts, and project health',
      subcommands: [
        {
          name: 'no-webix',
          description: 'Assert paths have no Webix usage findings',
          arguments: [{ name: 'paths', description: 'Paths or globs to verify', required: true }],
          options: [
            { name: '--allow', description: 'Comma-separated rule IDs to ignore', type: 'string' },
            { name: '--format', description: 'Output format: json, sarif, table', type: 'string', default: 'json' },
          ],
          milestone: 'M3',
        },
        {
          name: 'contract',
          description: 'Snapshot or diff a wrapper external API',
          arguments: [{ name: 'wrapper', description: 'Wrapper entity ID (e.g. wrapper:sealed)', required: true }],
          options: [
            { name: '--baseline', description: 'Baseline snapshot file path', type: 'string' },
          ],
          milestone: 'M3',
        },
        {
          name: 'project',
          description: 'Run configured verify commands and report usage delta',
          options: [
            { name: '--cwd', description: 'Working directory', type: 'string' },
          ],
          milestone: 'M3',
        },
      ],
      milestone: 'M3',
    },
  ];

  const m4: CommandSchema[] = [
    {
      name: 'refactor',
      description: 'Run codemod refactorings',
      subcommands: [
        {
          name: 'scaffold',
          description: 'Generate React skeleton + sidecars for an entity',
          arguments: [{ name: 'entity', description: 'Entity ID (e.g. view:ordersGrid)', required: true }],
          options: [
            { name: '--out', description: 'Output directory', type: 'string', default: '.' },
            { name: '--dry-run', description: 'Show diff without writing files', type: 'boolean', default: 'true' },
            { name: '--write', description: 'Actually write files', type: 'boolean' },
          ],
          milestone: 'M4',
        },
        {
          name: 'ids',
          description: 'Decouple $$() cross-references',
          arguments: [{ name: 'paths', description: 'File paths to rewrite', required: true }],
          options: [
            { name: '--mode', description: 'Mode: shim or registry', type: 'string', default: 'shim' },
            { name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' },
            { name: '--write', description: 'Write changes', type: 'boolean' },
          ],
          milestone: 'M4',
        },
        {
          name: 'proxy',
          description: 'Generate fetch-based ES6 proxy module',
          arguments: [{ name: 'name', description: 'Proxy name', required: true }],
          options: [
            { name: '--out', description: 'Output directory', type: 'string', default: '.' },
            { name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' },
            { name: '--write', description: 'Write changes', type: 'boolean' },
          ],
          milestone: 'M4',
        },
        {
          name: 'template',
          description: 'Convert #prop# templates to JSX render functions',
          arguments: [{ name: 'paths', description: 'File paths to process', required: true }],
          options: [
            { name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' },
            { name: '--write', description: 'Write changes', type: 'boolean' },
          ],
          milestone: 'M4',
        },
        {
          name: 'wrapper',
          description: 'Replace webix-ui() effect with React component render',
          arguments: [{ name: 'entity', description: 'Wrapper entity ID', required: true }],
          options: [
            { name: '--level', description: 'Wrapper level (L0–L3)', type: 'string' },
            { name: '--force', description: 'Override L2/L3 refusal', type: 'boolean' },
            { name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' },
            { name: '--write', description: 'Write changes', type: 'boolean' },
          ],
          milestone: 'M4',
        },
      ],
      milestone: 'M4',
    },
  ];

  const m5Helpers: CommandSchema[] = [
    {
      name: 'annotate-webix-usage',
      description: '[helper] Add @migration-annotated header to files',
      options: [{ name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' }],
      experimental: true,
      milestone: 'M4',
    },
    {
      name: 'extract-data-fetch',
      description: '[helper] Hoist endpoint strings to named consts',
      options: [{ name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' }],
      experimental: true,
      milestone: 'M4',
    },
    {
      name: 'extract-event-handlers',
      description: '[helper] Hoist inline handlers to named functions',
      options: [{ name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' }],
      experimental: true,
      milestone: 'M4',
    },
    {
      name: 'remove-dead-webix-imports',
      description: '[helper] Remove unused webix import lines',
      options: [{ name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' }],
      experimental: true,
      milestone: 'M4',
    },
    {
      name: 'experimental-layout-skeleton',
      description: '[helper] Generate experimental React layout skeleton beside source',
      options: [{ name: '--dry-run', description: 'Show diff without writing', type: 'boolean', default: 'true' }],
      experimental: true,
      milestone: 'M5',
    },
  ];

  const m5Commands: CommandSchema[] = [
    {
      name: 'watch',
      description: '[experimental] Watch for file changes and incrementally re-scan',
      options: [
        { name: '--dir', description: 'Directory to watch', type: 'string', default: 'src' },
        { name: '--quiet', description: 'Suppress non-essential output', type: 'boolean' },
      ],
      experimental: true,
      milestone: 'M5',
    },
    {
      name: 'parity',
      description: '[experimental] Generate Playwright parity test stubs',
      options: [
        { name: '--emit-stubs', description: 'Emit Playwright spec stubs (does NOT run tests)', type: 'boolean' },
        { name: '--out', description: 'Output directory for stubs', type: 'string', default: 'tests/parity' },
        { name: '--root', description: 'Root directory to scan', type: 'string', default: 'src' },
      ],
      experimental: true,
      milestone: 'M5',
    },
  ];

  return [...m1, ...m2, ...m3, ...m4, ...m5Helpers, ...m5Commands];
}
