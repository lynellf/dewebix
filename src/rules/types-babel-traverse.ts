/**
 * Re-exports Babel traverse types for use in rule files.
 *
 * This module exists because rule files use `import traverse from '@babel/traverse'`
 * (which gives the function directly), and they need the `NodePath` type.
 * Instead of `traverse.NodePath`, they can import `NodePath` from here.
 */
import type { NodePath } from '@babel/traverse';
export type { NodePath };
