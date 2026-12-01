// An embedded component of the app itself as an instance of its set (decision 6), never as copied layers.
import type { StepRef } from '../io/figcraft-cli';
import type { BuildScript } from './script';
import { alignPictureOverrides, alignTextOverrides, bestVariant, kitInstanceOverrides, layerKids, MISMATCH_BELOW } from './own-instances';
import { fits } from './own-derived';
import { expandOwn, variantsOfSet } from './own-expand';
import { ownSetsOf } from './own-registry';
import type { BuildContext, BuildLayer, LayerCtx } from './types';

const state = (bc: BuildContext): NonNullable<BuildContext['report']['ownInstances']> =>
  (bc.report.ownInstances ??= { instances: 0, mismatches: [], layerCopies: [], textsUnpaired: [], derived: [] });

/**
 * The variant node a host is an instance of: an id of an earlier page, or the reference of a variant drawn earlier in this
 * script. Undefined when the set was not drawn yet (it is built later, or not at all).
 */
function targetOf(bc: BuildContext, s: BuildScript, className: string, key: string): StepRef | string | number | undefined {
  const id = bc.variantIds.get(`${className}/${key}`);
  if (id !== undefined) return id;
  const ref = bc.variantRefs.get(`${className}/${key}`);
  return ref && ref.script === s ? { $ref: ref.ref } : undefined;
}

/**
 * Replaces the layers of a host of an own component by an instance of the variant of its set that looks most like it,
 * at the size it has in the capture; differing texts become overrides. Returns undefined when the layer is not such a
 * host (or its set is not available): the caller then draws layers, and `verify` reports it as `layer-copy`.
 */
export function emitOwnInstance(bc: BuildContext, s: BuildScript, layer: BuildLayer, parent: StepRef | undefined, ctx: LayerCtx): StepRef | undefined {
  const selector = layer['host'];
  if (!selector) return undefined;
  const own = ownSetsOf(bc).get(String(selector));
  if (!own || own.entry.className === ctx.owner) return undefined;
  const report = state(bc);
  const available = variantsOfSet(bc, own).filter((v) => targetOf(bc, s, v.className, v.key) !== undefined);
  if (!available.length) {
    report.layerCopies.push(`${ctx.owner}: ${selector} (${own.entry.className} is not built yet)`);
    return undefined;
  }
  // the variants that really fit the usage (structure, size, layout, runs) first: several with the same structure tie on the score
  const fitting = available.filter((v) => fits(layer, [v]));
  const match = bestVariant(layerKids(layer), fitting.length ? fitting : available, { width: layer.width as number, height: layer.height as number });
  if (!match) return undefined;
  const variant = available.find((v) => v.key === match.key)!;
  report.instances++;
  if (match.score < MISMATCH_BELOW) report.mismatches.push(`${ctx.owner}: ${selector} (${match.score.toFixed(2)} of the structure of ${match.key})`);
  const ref = s.ref();
  s.add('instance.create', { component: targetOf(bc, s, variant.className, variant.key), parent, x: layer.x, y: layer.y }, ref);
  // the size of the capture: FigCraft does not lay an instance out again after a later resize
  s.add('node.set', { ids: [{ $ref: ref }], props: { name: layer.name, width: layer.width, height: layer.height } });
  const { overrides, unpaired } = alignTextOverrides(expandOwn(bc, variant.tree), layerKids(layer));
  if (unpaired) report.textsUnpaired.push(`${ctx.owner}: ${selector} (${unpaired} text(s) without a counterpart)`);
  for (const o of kitInstanceOverrides(expandOwn(bc, variant.tree), layerKids(layer))) if (o.name) s.ownProps.push({ ref, ...o });
  // by the text they show, not by position: the texts inside kit instances are in the node, not among the captured layers
  for (const o of overrides) if (o.from) s.ownTexts.push({ ref, from: o.from, to: o.characters, nth: o.nth });
  for (const o of alignPictureOverrides(expandOwn(bc, variant.tree), layerKids(layer))) s.ownPictures.push({ ref, ...o });
  return { $ref: ref };
}
