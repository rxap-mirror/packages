import type { DocNode } from '../model/types';

/** A layer of a saved document, with the fields the verify checks read typed. */
export interface VerifyNode extends DocNode {
  /** a 2x3 affine matrix; `[4]` and `[5]` are x and y relative to the parent */
  transform?: number[];
  width?: number;
  height?: number;
  visible?: boolean;
  characters?: string;
  /** an instance: the main component */
  component?: string;
  interactions?: { trigger?: { type?: string } }[];
  fills?: { visible?: boolean }[];
}

/** The part of a saved document (`document.json`) the verify checks read. */
export interface VerifyDoc {
  name?: string;
  pages: string[];
  nodes: Record<string, VerifyNode>;
}

/** The page a layer is on. */
export function pageOf(doc: VerifyDoc, id: string): VerifyNode | undefined {
  let n: VerifyNode | undefined = doc.nodes[id];
  while (n && n.type !== 'page') n = doc.nodes[n.parent as string];
  return n;
}

/**
 * Layers by prism key. An instance copies its main component's plugin data: a screen's instance of a variant
 * has the variant's key, so instances are left out.
 */
export function nodesByKey(doc: VerifyDoc): Map<string, VerifyNode> {
  const byKey = new Map<string, VerifyNode>();
  for (const n of Object.values(doc.nodes)) if (n.plugin_data?.['prismKey'] && n.type !== 'instance') byKey.set(n.plugin_data['prismKey'], n);
  return byKey;
}

export const boxOf = (n: VerifyNode): { x: number; y: number; w: number; h: number } => ({
  x: n.transform?.[4] ?? 0,
  y: n.transform?.[5] ?? 0,
  w: n.width ?? 0,
  h: n.height ?? 0,
});

export const kidsOf = (doc: VerifyDoc, n: VerifyNode): VerifyNode[] => (n.children ?? []).map((id) => doc.nodes[id]);

/** The frames of the `Screens` page: `[section frames]`, each named `<route> @ <viewport>`. */
export function screenFrames(doc: VerifyDoc): { route: string; viewport: string; frame: VerifyNode }[] {
  const out: { route: string; viewport: string; frame: VerifyNode }[] = [];
  const page = doc.pages.map((id) => doc.nodes[id]).find((p) => p?.name === 'Screens');
  for (const section of page ? kidsOf(doc, page) : [])
    for (const frame of kidsOf(doc, section)) {
      const [route, viewport] = frame.name.split(' @ ');
      out.push({ route, viewport, frame });
    }
  return out;
}
