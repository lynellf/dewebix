#!/usr/bin/env node
/**
 * check-readme-commands.mjs
 *
 * Validates that commands documented in the README's executable code blocks
 * exist in the compiled CLI's help output and that documented flags are valid.
 * This prevents the README from drifting out of sync with the implementation.
 *
 * Run with: node scripts/check-readme-commands.mjs [--verbose]
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const README_PATH = join(ROOT, 'README.md');
const DIST_CLI = join(ROOT, 'dist/bin/dewebix.js');

// Stub commands that must NOT appear in executable README code blocks.
// These return "not implemented" errors and belong in the Target-State Roadmap.
const STUB_COMMANDS = new Set(['doctor', 'graph', 'inspect', 'suggest', 'cookbook', 'cache clear']);

// Commands that are documented as deferred/target-state and should not be
// considered as valid executable documentation.
const DEFERRED_COMMANDS = new Set(['doctor', 'inspect', 'suggest', 'cookbook', 'cache clear']);

/**
 * Extract dewebix command invocations from fenced code blocks marked as bash
 * or shell scripts. Only extracts clean command lines (no inline comments,
 * no trailing descriptions).
 *
 * Recognised invocation forms:
 *   dewebix
 *   ./dist/bin/dewebix.js
 *   node dist/bin/dewebix.js
 *   pnpm dewebix
 *
 * The extraction captures every invocation (no deduplication) so that each
 * raw line can be validated independently. A separate de-duplication step is
 * applied only for error-message grouping to avoid repeated reports for the
 * same logical command.
 *
 * The extraction still computes a "base command" (parent [subcommand]) by
 * stripping [--flag ...] blocks and <positional> tokens, but the full raw
 * line is preserved so that every occurrence — including invalid-first /
 * valid-second duplicates — is validated separately.
 */
function extractCommandsFromReadme(content) {
  // { fullLine: string, rawLine: string, baseCmd: string }
  const allInvocations = [];
  // Deduplication map for error grouping: baseCmd -> Set of unique raw lines
  const rawLinesByBaseCmd = new Map();

  // All supported invocation forms.
  const FORMS =
    'dewebix|\\./dist/bin/dewebix\\.js|node\\s+\\S*?dist/bin/dewebix\\.js|pnpm\\s+dewebix';
  const invocationPrefix = new RegExp(`^(?:${FORMS})`);

  // Split on code fences
  const codeBlockRegex = /```(?:bash|sh|shell)\n([\s\S]*?)```/g;
  let match;

  while ((match = codeBlockRegex.exec(content)) !== null) {
    const block = match[1];
    const lines = block.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();

      // Skip empty lines and comment-only lines
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }

      // Check if this line starts with a known invocation form
      if (!invocationPrefix.test(trimmed)) {
        continue;
      }

      // Strip the invocation prefix
      const afterPrefix = trimmed.replace(invocationPrefix, '').trim();

      // Compute the base command by stripping [--flag ...] and <positional> tokens.
      // This gives "parent [subcommand]" without flags or positional args.
      const baseCmd = afterPrefix
        .replace(/#[^\n]*$/, '') // Remove trailing comments
        .replace(/\s+<[^>]+>/g, '') // Remove positional args <...>
        .replace(/\s+\[[^\]]*\]/g, '') // Remove optional flags [...]
        .trim()
        // Now extract just the command path (up to first --flag or end)
        .split(/\s+-{1,2}/)[0]
        .trim();

      if (!baseCmd) {
        continue;
      }

      // Skip if this is just an option-like flag (starts with -)
      if (baseCmd.startsWith('-')) {
        continue;
      }

      // Normalise "cache clear" for storage
      const normalisedBase = baseCmd.startsWith('cache clear') ? 'cache clear' : baseCmd;

      allInvocations.push({ fullLine: trimmed, rawLine: afterPrefix, baseCmd: normalisedBase });

      // Group raw lines by base command for deduplicated error reporting
      if (!rawLinesByBaseCmd.has(normalisedBase)) {
        rawLinesByBaseCmd.set(normalisedBase, new Set());
      }
      rawLinesByBaseCmd.get(normalisedBase).add(afterPrefix);
    }
  }

  return { allInvocations, rawLinesByBaseCmd };
}

/**
 * Build the complete command tree from the CLI's help-json output.
 * Returns { rootCommands: Set<string>, subcommands: Map<string, Set<string>>, options: Map<string, Set<string>> }
 * where options maps each full command path (e.g. "analyze component") to its valid flags.
 */
async function buildCommandTree() {
  // Prefer building the command tree from live Commander --help output.
  // help-json omits subcommand options (e.g. analyze graph --around, analyze blast-radius --csv)
  // and advertises stale brief/sweep options, so it is used only as a secondary source
  // for the root-command list.
  try {
    const tree = await buildCommandTreeFromHelp();
    // Enrich with positional-arg info from help-json (which accurately lists positional args)
    const { execSync } = await import('node:child_process');
    try {
      const helpJson = execSync(`node ${DIST_CLI} help-json`, { encoding: 'utf-8', cwd: ROOT });
      const schema = JSON.parse(helpJson);
      if (Array.isArray(schema)) {
        for (const cmd of schema) {
          let cmdKey = cmd.name;
          if (cmd.arguments && cmd.arguments.length > 0) {
            const required = cmd.arguments.filter((a) => a.required).length;
            tree.argCounts.set(cmdKey, { total: cmd.arguments.length, required });
            tree.positionalArgs.add(cmdKey);
          }
          if (cmd.subcommands || cmd.commands) {
            const subList = cmd.subcommands || cmd.commands;
            for (const sub of subList) {
              const subKey = `${cmd.name} ${sub.name}`;
              if (sub.arguments && sub.arguments.length > 0) {
                const subRequired = sub.arguments.filter((a) => a.required).length;
                tree.argCounts.set(subKey, { total: sub.arguments.length, required: subRequired });
                tree.positionalArgs.add(subKey);
              }
            }
          }
        }
      }
    } catch {
      // help-json enrichment failed; use what buildCommandTreeFromHelp collected
    }
    return tree;
  } catch {
    // Fallback if even --help parsing fails
    return {
      rootCommands: new Set(),
      subcommands: new Map(),
      options: new Map(),
      positionalArgs: new Set(),
      argCounts: new Map(),
    };
  }
}

/**
 * Fallback: build command tree by parsing --help text for all known parent commands.
 */
async function buildCommandTreeFromHelp() {
  const { execSync } = await import('node:child_process');

  const rootCommands = new Set();
  const subcommands = new Map();
  const options = new Map();
  const positionalArgs = new Set(); // commands that accept positional arguments
  const argCounts = new Map(); // command path -> { total: number, required: number }

  try {
    const rootHelp = execSync(`node ${DIST_CLI} --help`, { encoding: 'utf-8' });
    const rootLines = rootHelp.split('\n');
    for (const line of rootLines) {
      const match = line.match(/^\s{2}(\w[\w-]*)\s*(?:\[|\S|$)/);
      if (match) {
        const cmd = match[1];
        if (
          cmd &&
          cmd !== 'Options:' &&
          cmd !== '*' &&
          !cmd.startsWith('-') &&
          cmd !== 'help' &&
          cmd.length > 0
        ) {
          rootCommands.add(cmd);
        }
      }
    }
    options.set('dewebix', new Set());
  } catch {
    // ignore
  }

  // Parse options from root-level --help (global flags)
  try {
    const rootHelp = execSync(`node ${DIST_CLI} --help`, { encoding: 'utf-8' });
    const globalFlags = parseFlagsFromHelp(rootHelp);
    options.set('dewebix', globalFlags);
  } catch {
    options.set('dewebix', new Set());
  }

  // Parse subcommands for each parent that has them
  for (const parent of rootCommands) {
    try {
      const help = execSync(`node ${DIST_CLI} ${parent} --help`, { encoding: 'utf-8' });
      const subs = new Set();
      const helpLines = help.split('\n');
      let inCommandsSection = false;

      for (const line of helpLines) {
        if (line.trim().startsWith('Commands:')) {
          inCommandsSection = true;
          continue;
        }
        if (inCommandsSection) {
          // Match subcommands: "  name [options] <args>   Description"
          // Also match subcommands without [options] suffix (e.g., "  clear  Clear cache")
          const matchWithOpts = line.match(/^\s+(\w[\w-]*)\s+\[/);
          const matchWithoutOpts = line.match(/^\s+(\w[\w-]*)\s{2,}\S/);
          const match = matchWithOpts || matchWithoutOpts;
          if (match) {
            subs.add(match[1]);
          }
        }
      }

      if (subs.size > 0) {
        subcommands.set(parent, subs);
      }

      // Also get flags for the parent command
      options.set(parent, parseFlagsFromHelp(help));

      // Detect if the parent command accepts positional arguments by checking
      // the Arguments: section in --help output (more reliable than Usage line)
      const parentArgCount = countArgsFromHelp(help);
      if (parentArgCount.total > 0) {
        positionalArgs.add(parent);
        argCounts.set(parent, parentArgCount);
      }

      // Get flags for each subcommand
      for (const sub of subs) {
        try {
          const subHelp = execSync(`node ${DIST_CLI} ${parent} ${sub} --help`, {
            encoding: 'utf-8',
          });
          options.set(`${parent} ${sub}`, parseFlagsFromHelp(subHelp));
          // Detect positional args for subcommand — parse the Arguments: section
          // for required and variadic count
          const subArgCount = countArgsFromHelp(subHelp);
          if (subArgCount.total > 0) {
            positionalArgs.add(`${parent} ${sub}`);
            argCounts.set(`${parent} ${sub}`, subArgCount);
          }
        } catch {
          options.set(`${parent} ${sub}`, new Set());
        }
      }
    } catch {
      // Command has no subcommands
    }
  }

  return { rootCommands, subcommands, options, positionalArgs, argCounts };
}

/**
 * Parse flags from help text by finding the Options: section.
 * Returns a Set of flag names (without leading dashes).
 * Only matches flags at the start of the line or immediately after a comma,
 * to avoid matching dashes that appear in description text (e.g. "non-essential").
 */
function parseFlagsFromHelp(help) {
  const flags = new Set();
  let inOptions = false;

  for (const line of help.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('Options:')) {
      inOptions = true;
      continue;
    }
    if (inOptions) {
      // Stop at next section header (starts with uppercase, not a flag)
      if (/^\s{2}[A-Z]/.test(line) && !trimmed.startsWith('-')) {
        break;
      }
      // Match flags at the start of the line (handles leading indentation)
      // and flags after a comma (handles "-f, --flag").
      // The two alternatives are separate so ^ anchors only to the dash
      // immediately following it, not to any position in the alternation.
      const re = /(?:^( *)-{1,2}|,( *)-{1,2})([a-zA-Z][a-zA-Z0-9-]*)/g;
      let m;
      while ((m = re.exec(line)) !== null) {
        // m[3] is the flag name; m[1] or m[2] is the leading whitespace (unused)
        flags.add(m[3]);
      }
    }
  }

  return flags;
}

/**
 * Parse the Arguments: section from Commander --help output to determine
 * how many positional arguments a command accepts (required vs total).
 *
 * Example input:
 *   Arguments:
 *     target          Target: file:<path> | entity:<id> (required)
 *
 * Returns { total: number, required: number }
 */
function countArgsFromHelp(help) {
  const lines = help.split('\n');
  let inArguments = false;
  let total = 0;
  let required = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('Arguments:')) {
      inArguments = true;
      continue;
    }
    if (inArguments) {
      // Stop at next section header or empty line followed by section header
      if (/^[A-Z]/.test(trimmed) && !trimmed.startsWith('  ')) {
        break;
      }
      if (!trimmed || trimmed === '') {
        continue;
      }
      // Match argument line: "  name            Description"
      if (/^\s{2}[a-z]/.test(line)) {
        total++;
        // Check if description contains "(required)" or if the argument
        // is wrapped in angle brackets without trailing "(optional)"
        if (trimmed.includes('(required)')) {
          required++;
        } else {
          // Arguments are required by default unless marked variadic (...)
          // The Commander <arg> syntax is required; [arg] is optional.
          // Since help text shows the syntax, check if it has [...] brackets
          // or is listed as optional.
          if (!trimmed.includes('(optional)') && !trimmed.includes('...')) {
            required++;
          }
        }
      }
    }
  }

  return { total, required };
}

/**
 * Get the known rule IDs from the CLI by invoking explain with an invalid argument
 * and parsing the "Known rules:" hint from the error response.
 */
async function getKnownRuleIds() {
  const { execSync } = await import('node:child_process');

  try {
    // Invoke explain with an invalid rule ID to get the known rules list
    execSync(`node ${DIST_CLI} explain INVALID-RULE-FOR-LIST`, {
      encoding: 'utf-8',
      cwd: ROOT,
    });
    // If it succeeds, explain doesn't have the known rules hint
    return new Set();
  } catch (err) {
    const stderr = err.stderr || '';
    const stdout = err.stdout || '';
    const combined = stderr || stdout;

    // Parse the "Known rules:" hint from the error message
    const match = combined.match(/Known rules:\s*([^}"]+)/);
    if (match) {
      const rules = match[1]
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
      return new Set(rules);
    }
    return new Set();
  }
}

/**
 * Main validation function.
 */
async function main() {
  const args = process.argv.slice(2);
  const verbose = args.includes('--verbose');

  // Allow overriding the README path for testing
  const readmeArgIdx = args.indexOf('--readme');
  const readmePath = readmeArgIdx >= 0 ? args[readmeArgIdx + 1] : README_PATH;

  console.log('Checking README command documentation...\n');

  // Read README
  let readmeContent;
  try {
    readmeContent = readFileSync(readmePath, 'utf-8');
  } catch (err) {
    console.error(`Error reading README: ${err.message}`);
    process.exit(1);
  }

  // Build command tree
  let tree;
  try {
    tree = await buildCommandTree();
  } catch (err) {
    console.error(`Error building command tree: ${err.message}`);
    console.error('Make sure the CLI is built: pnpm run build');
    process.exit(1);
  }

  const { rootCommands, subcommands, options, positionalArgs, argCounts } = tree;

  // Get known rule IDs for explain validation
  const knownRuleIds = await getKnownRuleIds();

  if (verbose) {
    console.log('Registered root commands:', [...rootCommands].join(', '));
    for (const [parent, subs] of subcommands) {
      console.log(`  ${parent}:`, [...subs].join(', '));
    }
    if (knownRuleIds.size > 0) {
      console.log('Known rule IDs:', [...knownRuleIds].join(', '));
    }
    console.log();
  }

  // Extract commands from README — every invocation is validated independently
  const { allInvocations } = extractCommandsFromReadme(readmeContent);

  if (allInvocations.length === 0) {
    console.log('No executable commands found in README code blocks.');
    process.exit(0);
  }

  console.log(`Found ${allInvocations.length} documented commands.\n`);

  const errors = [];
  const warnings = [];
  // Errors grouped by base command to avoid repeated messages for the same logical command
  const errorsByBaseCmd = new Map();

  // Extract Command Reference section to check for deferred commands
  // The README uses "## Command Reference" (not "## Current Command Reference")
  const currentRefMatch = readmeContent.match(
    /## Command Reference\n\n([\s\S]*?)(?=## |## Target)/m,
  );
  const currentRefSection = currentRefMatch ? currentRefMatch[1] : '';

  for (const { rawLine, baseCmd } of allInvocations) {
    const result = validateCommand(
      baseCmd,
      rawLine, // pass the single raw line for this occurrence
      rootCommands,
      subcommands,
      options,
      knownRuleIds,
      currentRefSection,
      positionalArgs,
      argCounts,
    );

    if (verbose) {
      console.log(
        `  ${result.valid ? '✓' : '✗'} dewebix ${baseCmd}${result.reason ? ` — ${result.reason}` : ''}`,
      );
    }

    if (!result.valid) {
      // Group errors by base command to avoid repetition while still
      // reporting every unique error message
      if (!errorsByBaseCmd.has(baseCmd)) {
        errorsByBaseCmd.set(baseCmd, new Set());
      }
      errorsByBaseCmd.get(baseCmd).add(result.reason);
    }
  }

  // Flatten grouped errors for the final report
  for (const [baseCmd, reasons] of errorsByBaseCmd) {
    for (const reason of reasons) {
      errors.push(`dewebix ${baseCmd}: ${reason}`);
    }
  }

  console.log();

  // Report results
  if (warnings.length > 0) {
    console.log('Warnings:');
    for (const w of warnings) {
      console.log(`  ⚠ ${w}`);
    }
    console.log();
  }

  if (errors.length > 0) {
    console.log('ERRORS - README command documentation issue:');
    for (const e of errors) {
      console.log(`  ✗ ${e}`);
    }
    console.log();
    console.log('These commands must be fixed in the README before the drift gate can pass.');
    process.exit(1);
  }

  console.log('✓ All documented commands exist in the CLI and are in valid blocks.');
  process.exit(0);
}

/**
 * Validate that a command exists in the registered command tree.
 * Also validates that documented flags are known for the command.
 *
 * rawLine is the invocation line WITH the invocation prefix stripped,
 * but WITHOUT bracket/positional normalisation — the full raw content
 * including any [--flag ...] brackets that must also be validated.
 */
function validateCommand(
  cmdString, // base command e.g. "inventory" or "analyze component"
  rawLine, // the single raw line for this occurrence (invocation prefix stripped)
  rootCommands,
  subcommands,
  options,
  knownRuleIds,
  currentRefSection,
  positionalArgs,
  argCounts, // Map<string, { total: number, required: number }>
) {
  const parts = cmdString.split(/\s+/);
  const parent = parts[0];
  const sub = parts.length > 1 ? parts[1] : null;

  // ── 1. Root command existence ──────────────────────────────────────────────
  if (!rootCommands.has(parent)) {
    return { valid: false, reason: `Unknown root command: ${parent}` };
  }

  // Determine the full command key for lookups
  const cmdOptionsKey = sub ? `${parent} ${sub}` : parent;

  // ── 2. Subcommand / extra-word validation ───────────────────────────────────
  let extraWordsUsedForArgs = false;
  if (sub) {
    if (subcommands.has(parent)) {
      // Parent has registered subcommands — check this is one of them
      const parentSubs = subcommands.get(parent);
      if (!parentSubs.has(sub)) {
        return { valid: false, reason: `Unknown subcommand: ${parent} ${sub}` };
      }
    } else if (sub.startsWith('-')) {
      // Second word looks like a flag — reject
      return { valid: false, reason: `${parent} does not have subcommands` };
    } else {
      // Parent has no registered subcommands but a second word is present.
      // This is only valid when the command accepts positional arguments.
      // This catches "watch init" and "init src/orders/" while allowing
      // "explain WX-IMPORT" and "mark 1 --status migrated".
      if (!positionalArgs.has(parent)) {
        return { valid: false, reason: `${parent} does not accept arguments` };
      }
      extraWordsUsedForArgs = true;
    }
  }

  // ── 3. Positional argument arity validation ─────────────────────────────────
  // Count actual positional tokens on the raw line (things that are not flags,
  // not <placeholder> tokens, not [optional] placeholders, and not the command words)
  const cmdArgCount = argCounts.get(cmdOptionsKey);

  if (cmdArgCount) {
    // Count actual positional tokens in the raw line
    // Strip trailing inline comment first, then strip command prefix
    const lineWithoutComment = rawLine.replace(/#[^\n]*$/, '').trim();
    const afterCmd = lineWithoutComment
      .replace(new RegExp(`^${escapeRegex(parent)}(\\s+${escapeRegex(sub || '')})?`), '')
      .trim();

    // Strip [...] bracket groups entirely before counting (they are optional-notation)
    let cleanLine = afterCmd.replace(/\[[^\]]*\]/g, '').trim();
    // Normalize <entity|file> → <target> by stripping pipe alternations inside <>
    cleanLine = cleanLine.replace(/<[^>]+\|[^>]+>/g, '<arg>');
    // Collapse multiple spaces
    cleanLine = cleanLine.replace(/\s+/g, ' ');

    // Split into tokens and count positional (non-flag) tokens
    // Skip flag values (tokens immediately following a known flag)
    const tokens = cleanLine.split(/\s+/).filter(Boolean);
    let skipNext = false;
    const positionalTokens = tokens.filter((t) => {
      if (skipNext) {
        skipNext = false;
        return false;
      }
      if (t.startsWith('-')) {
        // If the flag value is attached (--foo=bar), no skip needed
        if (!t.includes('=')) {
          skipNext = true; // Skip the value token after this flag
        }
        return false;
      }
      // Skip pipe-separated alternation values (e.g., "L0|L1|L2|L3|unknown")
      if (t.includes('|')) {
        return false;
      }
      return true;
    });

    const actualCount = positionalTokens.length;

    // Detect variadic arguments — <paths...> accepts unlimited values
    const isVariadic = rawLine.includes('<paths...>') || rawLine.includes('...');

    if (actualCount < cmdArgCount.required) {
      return {
        valid: false,
        reason: `Command requires ${cmdArgCount.required} positional argument(s), got ${actualCount}`,
      };
    }
    if (!isVariadic && cmdArgCount.total > 0 && actualCount > cmdArgCount.total) {
      return {
        valid: false,
        reason: `Command accepts ${cmdArgCount.total} positional argument(s), got ${actualCount}`,
      };
    }
  } else if (sub && !extraWordsUsedForArgs && !subcommands.has(parent)) {
    // Subcommand-only fallback: the parent has no subcommands and no positional args
    // The second word was already validated above as a known subcommand
  }

  // ── 4. Reject extra tokens after a valid subcommand ──────────────────────────
  // If the command has a valid subcommand but has extra positional tokens
  // that aren't expected, catch them here
  if (sub && subcommands.has(parent) && !cmdArgCount) {
    // Check if there are extra non-flag tokens beyond the subcommand
    const lineWithoutComment = rawLine.replace(/#[^\n]*$/, '').trim();
    const afterCmd = lineWithoutComment
      .replace(new RegExp(`^${escapeRegex(parent)}(\\s+${escapeRegex(sub)})?`), '')
      .trim();
    // Strip [...] bracket groups and normalize <entity|file>
    let cleanExtra = afterCmd.replace(/\[[^\]]*\]/g, '').trim();
    cleanExtra = cleanExtra.replace(/<[^>]+\|[^>]+>/g, '<arg>');
    cleanExtra = cleanExtra.replace(/\s+/g, ' ');
    const tokens = cleanExtra.split(/\s+/).filter(Boolean);
    const realTokens = tokens.filter((t) => {
      if (t.startsWith('-')) return false;
      if (t.includes('|')) return false;
      return true;
    });
    if (realTokens.length > 0) {
      return {
        valid: false,
        reason: `'${cmdOptionsKey}' does not accept positional arguments`,
      };
    }
  }

  // ── 5. Flag validation — including flags inside [brackets] ──────────────────
  const knownFlags =
    options.get(cmdOptionsKey) ?? (sub ? (options.get(parent) ?? new Set()) : new Set());
  const globalFlags = options.get('dewebix') ?? new Set();
  const allKnown = new Set([...knownFlags, ...globalFlags]);

  // Extract and validate flags from the raw line (WITHOUT bracket stripping
  // so that [--cursor <n>] is validated — not silently discarded).
  const docFlags = extractFlags(rawLine);

  for (const flag of docFlags) {
    if (!allKnown.has(flag)) {
      return { valid: false, reason: `Unknown flag '--${flag}' for command '${cmdOptionsKey}'` };
    }
  }

  // ── 6. Stub-deny-list check ─────────────────────────────────────────────────
  if (STUB_COMMANDS.has(cmdOptionsKey)) {
    return {
      valid: false,
      reason: `stub command may not appear in executable README blocks — move to Target-State Roadmap`,
    };
  }

  // ── 7. explain rule-ID validation ────────────────────────────────────────────
  if (cmdOptionsKey === 'explain') {
    const explainMatch = rawLine.match(/explain\s+(\S+)/);
    const ruleArg = explainMatch ? explainMatch[1] : null;

    if (!ruleArg) {
      return {
        valid: false,
        reason: `'explain' requires a rule ID argument (e.g. WX-IMPORT)`,
      };
    }
    if (knownRuleIds.size > 0 && !knownRuleIds.has(ruleArg)) {
      return {
        valid: false,
        reason: `'${ruleArg}' is not a known rule ID — use one of: ${[...knownRuleIds].join(', ')}`,
      };
    }
  }

  // ── 8. Deferred-command-in-executable-block check ────────────────────────────
  if (DEFERRED_COMMANDS.has(cmdOptionsKey)) {
    const cmdName = sub ? sub : parent;
    if (currentRefSection.includes(cmdName)) {
      return {
        valid: false,
        reason: `deferred command documented as executable in Current Command Reference`,
      };
    }
  }

  return { valid: true };
}

/**
 * Escape special regex characters in a string for use in new RegExp().
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extract flag names from a command line string.
 * Returns Set of flag names without leading dashes.
 */
function extractFlags(line) {
  const flags = new Set();
  // Match long flags: --flag (with optional value after space or =)
  const re = /--([a-zA-Z][a-zA-Z0-9-]*)(?:\s+|=|$)/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    flags.add(m[1]);
  }
  // Match short flags: -f
  // Match when preceded by start-of-line or whitespace, and followed by
  // whitespace or end-of-line. This avoids matching dashes in prose.
  // The second capture group consumes the trailing space so the
  // regex can find subsequent flags; it is empty when -f is at end-of-line.
  const shortRe = /(?:^|\s)-([a-zA-Z])([\s]|$)/g;
  while ((m = shortRe.exec(line)) !== null) {
    flags.add(m[1]);
  }
  return flags;
}

main().catch((err) => {
  console.error('Unexpected error:', err);
  process.exit(1);
});
