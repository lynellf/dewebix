/**
 * dewebix help-json command — emit all command schemas as JSON
 * Per m5-stretch.md §5 Task M5.5 / spec §20
 */

import { buildCommandSchemas, type CommandSchema } from '../report/help-json.js';

export function buildHelpJsonCommand(): CommandSchema[] {
  return buildCommandSchemas();
}
