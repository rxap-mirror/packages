import type { DocNode, DocNodes } from '../model/types';
import { generatedHash } from './hash';

/**
 * `plugin_data` key of a generated container: a hash of every instance among its children and of every layer inside
 * one, by position. An instance and the layers inside it inherit the plugin data of their main component, so they
 * cannot carry a marker of their own; their edits (the label of a button, a hidden icon) would otherwise go unseen.
 * The key is the child's position in the container, then the positions below the instance, joined by dots: ids
 * change on a rebuild, positions do not.
 */
export const INSTANCE_LAYERS_KEY = 'fcInstanceLayers';

const hash8 = (n: DocNode): string => generatedHash(n).slice(0, 8);

/** The instances among the children of `container` and every layer inside them, by position key. */
export function instanceLayers(nodes: DocNodes, container: DocNode): Map<string, DocNode> {
  const out = new Map<string, DocNode>();
  const walk = (n: DocNode, key: string) => {
    out.set(key, n);
    (n.children ?? []).forEach((id, i) => {
      const c = nodes[String(id)];
      if (c) walk(c, `${key}.${i}`);
    });
  };
  (container.children ?? []).forEach((id, i) => {
    const c = nodes[String(id)];
    if (c?.type === 'instance') walk(c, String(i));
  });
  return out;
}

/** Stamps `INSTANCE_LAYERS_KEY` on the layers of `ids` that have instances among their children; returns how many. */
export function stampInstanceLayers(nodes: DocNodes, ids: Iterable<string>): number {
  let stamped = 0;
  for (const id of ids) {
    const n = nodes[id];
    if (!n || n.type === 'instance' || 'source' in n) continue;
    const layers = instanceLayers(nodes, n);
    if (!layers.size) continue;
    n.plugin_data = { ...(n.plugin_data ?? {}), [INSTANCE_LAYERS_KEY]: JSON.stringify(Object.fromEntries([...layers].map(([k, l]) => [k, hash8(l)]))) };
    stamped++;
  }
  return stamped;
}

/** The layers of instances below `container` whose hash differs from the stored one. */
export function editedInstanceLayers(nodes: DocNodes, container: DocNode): DocNode[] {
  const raw = container.plugin_data?.[INSTANCE_LAYERS_KEY];
  if (!raw) return [];
  let stored: Record<string, string>;
  try {
    stored = JSON.parse(raw);
  } catch {
    return [];
  }
  const current = instanceLayers(nodes, container);
  return Object.entries(stored).flatMap(([key, hash]) => {
    const layer = current.get(key);
    return layer && hash8(layer) !== hash ? [layer] : [];
  });
}
