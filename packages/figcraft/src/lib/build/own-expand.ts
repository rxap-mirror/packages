// What an instance of a variant really contains. The captured layers of a variant hold, for an embedded component, the
// layers of the showcase it was captured in; the node the build made of it holds an instance of a variant of that component
// (another structure, other texts). The texts of an outer instance are overridden by position among the texts of the node, so the
// position has to be counted in what the node contains: the nested instances expanded, with the texts the build gave them.
import { fits } from './own-derived';
import { alignLayers, bestVariant, layerKids } from './own-instances';
import { ownSetsOf, ownVariants, type OwnSet } from './own-registry';
import type { BuildContext, BuildLayer } from './types';

const MAX_DEPTH = 8;

const cache = new WeakMap<BuildContext, Map<string, ReturnType<typeof ownVariants>>>();

/** The variants of an own set to instance, read once per build (the derived variants are in the index by then). */
export function variantsOfSet(bc: BuildContext, own: OwnSet) {
  let byClass = cache.get(bc);
  if (!byClass) cache.set(bc, (byClass = new Map()));
  let v = byClass.get(own.entry.className);
  if (!v) byClass.set(own.entry.className, (v = ownVariants(bc, own)));
  return v;
}

/** The variant of an own set a host is an instance of: the one that fits, else the nearest (the choice `emitOwnInstance` makes). */
export function chooseVariant(bc: BuildContext, selector: string, host: BuildLayer) {
  const own = ownSetsOf(bc).get(selector);
  if (!own) return undefined;
  const all = variantsOfSet(bc, own);
  const fitting = all.filter((v) => fits(host, [v]));
  const match = bestVariant(layerKids(host), fitting.length ? fitting : all, { width: host.width as number, height: host.height as number });
  return match && { own, variant: all.find((v) => v.key === match.key)! };
}

/** `layers` with the hosts of own components replaced by the content of the instance the build makes of them. */
export function expandOwn(bc: BuildContext, layers: BuildLayer[], depth = 0): BuildLayer[] {
  return layers.map((l): BuildLayer => {
    const chosen = l['host'] && depth < MAX_DEPTH ? chooseVariant(bc, String(l['host']), l) : undefined;
    if (!chosen) return { ...l, children: l.children && expandOwn(bc, l.children, depth) };
    // The nested instance shows the variant's content with the texts the usage has (paired by alignment, as the build does).
    // `fcRaw` keeps the text the component has in the variant: the overrides of every instance are set afterwards, in one batch,
    // so a text is FOUND by that value, while it is compared by what the main variant shows.
    const content = expandOwn(bc, chosen.variant.tree, depth + 1);
    const { pairs } = alignLayers(content, layerKids(l));
    const texts = new Map<BuildLayer, string>();
    for (const [v, h] of pairs) if (v.text !== undefined && h.text !== undefined) texts.set(v.layer, String(h.layer['characters'] ?? ''));
    const retext = (list: BuildLayer[]): BuildLayer[] =>
      list.map((c) => ({
        ...c,
        ...(c.type === 'text' && { fcRaw: String(c['fcRaw'] ?? c['characters'] ?? ''), ...(texts.has(c) && { characters: texts.get(c) }) }),
        children: c.children && retext(c.children),
      }));
    return { ...l, children: retext(content) };
  });
}
