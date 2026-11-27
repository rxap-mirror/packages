import type { DocNode, DocNodes } from '../model/types';

/** A document whose parent links form a cycle: FigCraft cannot open it and every walk up the tree would never end. */
export class CorruptDocumentError extends Error {
  constructor(readonly nodeId: string) {
    super(`the design file is corrupt: the parents of node ${nodeId} form a cycle`);
    this.name = 'CorruptDocumentError';
  }
}

/** The node, then its parents, up to the page (included) or the last node that has a parent that exists. */
export function* ancestors(nodes: DocNodes, id: string): Generator<DocNode> {
  const seen = new Set<string>();
  for (let n: DocNode | undefined = nodes[id]; n; n = n.parent === undefined ? undefined : nodes[n.parent]) {
    if (seen.has(n.id)) throw new CorruptDocumentError(id);
    seen.add(n.id);
    yield n;
    if (n.type === 'page') return;
  }
}

/** The page a node is on, or undefined for a detached node. */
export function pageOfNode(nodes: DocNodes, id: string): DocNode | undefined {
  for (const n of ancestors(nodes, id)) if (n.type === 'page') return n;
  return undefined;
}

/** Throws a `CorruptDocumentError` when any node's parents form a cycle (checked once, linear). */
export function assertAcyclic(nodes: DocNodes): void {
  const ok = new Set<string>();
  for (const start of Object.keys(nodes)) {
    const path: string[] = [];
    const onPath = new Set<string>();
    for (let n: DocNode | undefined = nodes[start]; n && !ok.has(n.id); n = n.parent === undefined ? undefined : nodes[n.parent]) {
      if (onPath.has(n.id)) throw new CorruptDocumentError(start);
      onPath.add(n.id);
      path.push(n.id);
      if (n.type === 'page') break;
    }
    for (const id of path) ok.add(id);
  }
}
