import babelTraverse from '@babel/traverse';

// Node's native ESM loader exposes Babel's CommonJS export as an object whose
// callable traverse function lives on `.default`; Vite exposes it directly.
// Normalize both shapes so rule visitors have one reliable runtime boundary.
const candidate = babelTraverse as unknown as { default?: typeof babelTraverse };
const normalized = typeof babelTraverse === 'function' ? babelTraverse : candidate.default;

if (typeof normalized !== 'function') {
  throw new TypeError('Unable to load a callable @babel/traverse export');
}

export default normalized as typeof babelTraverse;
export type { NodePath } from '@babel/traverse';
