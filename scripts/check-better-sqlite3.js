#!/usr/bin/env node
/**
 * Postinstall smoke check for better-sqlite3.
 * Exits 0 on success, >0 on failure.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
try {
  require('better-sqlite3');
  console.log('[check-better-sqlite3] OK — native binding loaded');
  process.exit(0);
} catch (err) {
  console.error('[check-better-sqlite3] FAILED to load better-sqlite3:');
  console.error(err.message);
  console.error(
    '\nTroubleshooting: https://github.com/WiseLibs/better-sqlite3/blob/master/docs/installation.md',
  );
  process.exit(1);
}
