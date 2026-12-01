// rxap-no-index-export: test helper of the verify specs, not part of the public API
import type { VerifyDoc, VerifyNode } from './doc';

export type NodeSpec = Partial<VerifyNode> & { id: string; type: string; name: string };

/** Builds a document from nodes that name their parent; `children` are derived in the order given. */
export function buildDoc(pages: string[], specs: NodeSpec[]): VerifyDoc {
  const nodes: Record<string, VerifyNode> = {};
  for (const s of specs) nodes[s.id] = { ...s } as VerifyNode;
  for (const s of specs) {
    if (!s.parent) continue;
    const p = nodes[s.parent];
    p.children = [...(p.children ?? []), s.id];
  }
  return { pages, nodes };
}

export const at = (x: number, y: number, w: number, h: number) => ({ transform: [1, 0, 0, 1, x, y], width: w, height: h });
