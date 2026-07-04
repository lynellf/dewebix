/**
 * Type declaration override for @babel/traverse.
 *
 * Problem: with `moduleResolution: NodeNext`, TypeScript resolves
 * `@babel/traverse` to `@types/babel__traverse` but the default import
 * may be treated as a non-callable module namespace.
 *
 * This module augmentation forces the default export to be the callable
 * traverse function and re-exports the named types.
 */
declare module '@babel/traverse' {
  import type { Node as BabelNode } from '@babel/types';

  // ─── Babel visitor type ──────────────────────────────────────────────────────

  export type TraverseHandler<S = unknown> = (this: S, path: NodePath, state: S) => void;

  export interface TraverseHandlerObject<S = unknown> {
    enter?: TraverseHandler<S>;
    exit?: TraverseHandler<S>;
  }

  export type VisitorHandler<S = unknown> =
    | TraverseHandler<S>
    | TraverseHandlerObject<S>;

  export type Visitor<S = unknown> = {
    [K in BabelNode['type']]?: VisitorHandler<S>;
  } & {
    [K: string]: VisitorHandler<S> | VisitorHandlerObject<S>;
  };

  export interface TraverseOptions<S = BabelNode> {
    scope?: Scope;
    noScope?: boolean;
    denylist?: readonly BabelNode[];
    enter?: TraverseHandler<S>;
    exit?: TraverseHandler<S>;
    [K: string]: unknown;
  }

  // ─── Core types ───────────────────────────────────────────────────────────────

  export class Scope {
    constructor(path: NodePath, data?: Record<string, unknown>);
    path: NodePath;
    labels: Map<string, unknown>;
    inlined: boolean;
    crawl(opts?: Record<string, unknown>): void;
    inject(opts?: Record<string, unknown>): void;
  }

  export class NodePath<T = BabelNode> {
    node: T;
    parent: BabelNode | null;
    parentPath: NodePath | null;
    listKey: string;
    key: string | number | null;
    constructor(node: T, parent?: BabelNode | null, listKey?: string, key?: string | number | null);

    get(key: string | number): NodePath | NodePath[];
    skip(): void;
    stop(): void;
    prune(): void;
    remove(): void;
    replaceWith(replacement: BabelNode | NodePath): void;
    traverse(visitors: Visitor, state?: unknown): void;

    // Parent navigation
    getSibling(key: string | number): NodePath;
    getPrevSibling(): NodePath | null;
    getNextSibling(): NodePath | null;
    inList(): boolean;

    // Ancestor search
    find(callback: (path: NodePath) => boolean): NodePath | null;
    findParent(callback: (path: NodePath) => boolean): NodePath | null;
    isDescendant(another: NodePath): boolean;
    isAncestor(another: NodePath): boolean;
  }

  export class Hub implements HubInterface {}

  export interface HubInterface {
    getCode(): string;
    getAst(): { hub: HubInterface; nodes: BabelNode[] };
    error(message: string, node?: BabelNode): Error;
    merge(other: HubInterface): void;
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  export namespace visitors {
    function explode<S = unknown>(visitor: Visitor<S>): Record<string, unknown>;
    function verify(visitor: Visitor): void;
    function merge(visitors: Visitor[]): void;
  }

  export namespace cache {
    function clear(): void;
    function clearPath(): void;
    function clearScope(): void;
  }

  export function cheap(node: BabelNode, enter: (node: BabelNode) => void): void;
  export function hasType(tree: BabelNode, type: string, denylistTypes?: readonly string[]): boolean;
  export function removeProperties(tree: BabelNode, opts?: unknown): BabelNode;
  export function clearNode(node: BabelNode, opts?: unknown): void;

  // ─── Main traverse function (callable) ─────────────────────────────────────

  export default function traverse<S = unknown>(
    parent: BabelNode,
    opts?: Visitor<S>,
    scope?: Scope | undefined,
    state?: S,
    parentPath?: NodePath,
  ): void;
}
