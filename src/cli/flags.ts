/**
 * Global CLI flags and shared types
 */

export interface GlobalFlags {
  format: 'json' | 'csv' | 'table';
  config: string | undefined;
  quiet: boolean;
  noAutoIndex: boolean;
  cwd: string;
  fields: string[];
  maxResults: number | undefined;
  full: boolean;
}

export const defaultGlobalFlags: GlobalFlags = {
  format: 'table',
  config: undefined,
  quiet: false,
  noAutoIndex: false,
  cwd: process.cwd(),
  fields: [],
  maxResults: undefined,
  full: false,
};
