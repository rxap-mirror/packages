// The bridge of decision 6: a state or width in which an own component is embedded but that no showcase variant shows (the
// dialog's advanced area at 390 px, a list at another width). Until the showcase has it, the build adds a derived variant to
// the component's set, generated from the usage, so the embedded host is still an instance of its set. verify reports each
// derived variant as `missing-showcase`; a real showcase variant that fits replaces it in the next build.
import { createHash } from 'node:crypto';
import type { CacheEntry, CaptureFile, CaptureRecord } from '../capture/cache-types';
import { ok } from './geometry';
import { alignTextOverrides, bestVariant, explainFit, kitInstancesSame, layerKids, MISMATCH_BELOW, positionsClose, singleLine, type FitReason, type OwnVariant } from './own-instances';
import { hasUnmapped, ownSetsOf, ownVariants, type OwnSet } from './own-registry';
import type { BuildContext, BuildLayer, BuildProject } from './types';

/** Width and height the host may differ from a variant by and still count as the same state. */
const WIDTH_TOLERANCE = 1.5;

/**
 * Every layer directly in the variant is an auto layout frame: its content reflows with the width. A block that only spans the
 * width (constraints left and right) does not: the text inside it does not wrap again, so another width is another state.
 */
function followsParentWidth(variant: OwnVariant): boolean {
  // a text that wraps and sits in no auto layout does not wrap again at another width
  const wrapsInBlock = (layers: BuildLayer[], parent?: BuildLayer): boolean =>
    layers.some((l) => (l.type === 'text' && !singleLine(l) && !parent?.['layout']) || wrapsInBlock(layerKids(l), l));
  // An embedded own component becomes a nested instance, and FigCraft does not lay an instance out again after a resize. One of its
  // own size in an auto layout is moved by that layout; one that spans its parent (stretched) or sits in a frame without auto layout
  // must fill its parent to take the new width along.
  const inner = (l: BuildLayer): number => {
    const pad = l['padding'];
    const [, r, , left] = Array.isArray(pad) ? (pad as number[]) : [0, Number(pad ?? 0), 0, Number(pad ?? 0)];
    return Number(l.width ?? 0) - Number(r ?? 0) - Number(left ?? 0);
  };
  const fixedHost = (layers: BuildLayer[], parent: BuildLayer): boolean =>
    layers.some(
      (l) =>
        (!!l['host'] && l['layoutSizingH'] !== 'fill' && (!parent['layout'] || Number(l.width ?? 0) >= inner(parent) - 1)) || fixedHost(layerKids(l), l),
    );
  return variant.tree.every((l) => !!l['layout']) && !wrapsInBlock(variant.tree) && !variant.tree.some((l) => fixedHost(layerKids(l), l));
}

/** Every layer directly in the variant is an auto layout frame whose height is its content's. */
function hugsHeight(variant: OwnVariant): boolean {
  return variant.tree.every((l) => !!l['layout'] && (l['sizingV'] ?? 'hug') === 'hug');
}

/** A showcase variant fits a host: the same structure, no text without a counterpart, the same width. */
export function fits(host: BuildLayer, variants: OwnVariant[]): boolean {
  const best = bestVariant(layerKids(host), variants, { width: host.width as number, height: host.height as number });
  if (!best || best.score < MISMATCH_BELOW) return false;
  const variant = variants.find((v) => v.key === best.key)!;
  // A responsive variant reflows to the size of the use; another one has to be captured at it (content that is centred or pinned
  // to the bottom sits elsewhere at another size).
  const followsWidth = !!variant.responsive && followsParentWidth(variant);
  const followsHeight = !!variant.responsive && hugsHeight(variant);
  if (!followsWidth && Math.abs((variant.width ?? (host.width as number)) - (host.width as number)) > WIDTH_TOLERANCE) return false;
  if (!followsHeight && Math.abs((variant.height ?? (host.height as number)) - (host.height as number)) > WIDTH_TOLERANCE) return false;
  return alignTextOverrides(variant.tree, layerKids(host)).unpaired === 0 && kitInstancesSame(variant.tree, layerKids(host)) && positionsClose(variant.tree, layerKids(host), 4, !!variant.responsive);
}

const hash8 = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8);

/** Type, name, place and size of every layer below a host: another layout is another state, so another key. */
function layout(host: BuildLayer): string {
  const out: string[] = [];
  const walk = (layers: BuildLayer[]) => {
    for (const l of layers) {
      out.push(`${l.type}:${l.name ?? ''}@${Math.round(l.x as number)},${Math.round(l.y as number)},${Math.round(l.width as number)},${Math.round(l.height as number)}`);
      walk(layerKids(l));
    }
  };
  walk(layerKids(host));
  return out.join('|');
}

interface Derived {
  key: string;
  target: OwnSet;
  host: BuildLayer;
  origin: string;
  data: CaptureFile;
  uses: number;
  /** the variant the use was compared with (the nearest one) and why none of the variants fitted */
  nearest?: { key: string; score: number };
  reasons: FitReason[];
}

/** The derived variants of the project's own components, found in every capture that embeds them. */
export function deriveVariants(bc: BuildContext): Derived[] {
  const own = ownSetsOf(bc);
  const found = new Map<string, Derived>();
  const showcase = new Map<string, OwnVariant[]>();
  const variantsOf = (set: OwnSet): OwnVariant[] => {
    let v = showcase.get(set.entry.className);
    if (!v) showcase.set(set.entry.className, (v = ownVariants(bc, set)));
    return v;
  };
  for (const project of bc.projects) {
    for (const entry of bc.captures[project.name]?.entries ?? []) {
      if (bc.only && !bc.only.has(entry.className)) continue;
      for (const cap of entry.captures.filter(ok)) {
        const data = bc.readCapture(project, entry, cap);
        const origin = `${entry.className} ${cap.key}`;
        const visit = (layers: BuildLayer[] | undefined) => {
          for (const l of layers ?? []) {
            const target = l['host'] ? own.get(String(l['host'])) : undefined;
            if (!target) {
              visit(layerKids(l));
              continue;
            }
            // a showcase draws its component (several times) inside a demo page: what is inside those hosts is the set itself
            if (target.entry.className === entry.className) {
              visit(layerKids(l));
              continue;
            }
            // a derived variant of an earlier use counts as a variant: the same state is derived once
            const earlier = [...found.values()].filter((d) => d.target === target);
            const candidates = [...variantsOf(target), ...earlier.map((d): OwnVariant => ({ key: d.key, tree: layerKids(d.host), width: d.host.width as number, height: d.host.height as number, responsive: (d.data.layout ?? 0) >= 2 && !hasUnmapped(layerKids(d.host)) }))];
            const same = fits(l, candidates);
            if (same) {
              const hit = earlier.find((d) => d.key === bestVariant(layerKids(l), candidates, { width: l.width as number, height: l.height as number })?.key);
              if (hit) hit.uses++;
              continue;
            }
            const key = `derived-${hash8(`${target.selector}|${Math.round(l.width as number)}x${Math.round(l.height as number)}|${layout(l)}`)}`;
            const near = bestVariant(layerKids(l), candidates, { width: l.width as number, height: l.height as number });
            const nearVariant = candidates.find((c) => c.key === near?.key);
            const reasons: FitReason[] = nearVariant ? explainFit(nearVariant.tree, layerKids(l), 4, !!nearVariant.responsive) : [{ check: 'structure', extra: ['the component has no showcase variant'] }];
            if (nearVariant && !(nearVariant.responsive && followsParentWidth(nearVariant)) && Math.abs((nearVariant.width ?? 0) - Number(l.width ?? 0)) > WIDTH_TOLERANCE) reasons.unshift({ check: 'position', path: '(size)', prop: 'width', variant: Math.round(nearVariant.width ?? 0), use: Math.round(Number(l.width ?? 0)) });
            if (nearVariant && !(nearVariant.responsive && hugsHeight(nearVariant)) && Math.abs((nearVariant.height ?? 0) - Number(l.height ?? 0)) > WIDTH_TOLERANCE) reasons.unshift({ check: 'position', path: '(size)', prop: 'height', variant: Math.round(nearVariant.height ?? 0), use: Math.round(Number(l.height ?? 0)) });
            found.set(`${target.entry.className}/${key}`, { key, target, host: l, origin, data, uses: 1, nearest: near && { key: near.key, score: Math.round(near.score * 100) / 100 }, reasons });
            // the layers of the derived variant draw what is inside the host: hosts of other components in there need theirs
            visit(layerKids(l));
          }
        };
        visit(data.tree.children as BuildLayer[]);
      }
    }
  }
  return [...found.values()];
}

/**
 * Adds the derived variants to the capture index in memory (a capture record and a variant per derived variant) and makes
 * `readCapture` serve them from the usage that produced them. Returns them for the report.
 */
export function installDerivedVariants(bc: BuildContext): Derived[] {
  const derived = deriveVariants(bc);
  if (!derived.length) return derived;
  const served = new Map<string, CaptureFile>();
  for (const d of derived) {
    const entry: CacheEntry = d.target.entry;
    const index = Math.max(-1, ...entry.variants.map((v) => v.index)) + 1;
    const width = Math.max(1, Math.round(d.host.width as number));
    const height = Math.max(1, Math.round(d.host.height as number));
    const record: CaptureRecord & { derived: { origin: string; uses: number } } = { key: d.key, variant: index, state: null, width, height, derived: { origin: d.origin, uses: d.uses } };
    entry.captures.push(record);
    entry.variants.push({ index, name: `derived ${d.origin}`, description: `Derived from the usage in ${d.origin} (${d.uses} use(s)); add it as an @Showcase variant of ${entry.className}.`, template: null, inputs: null });
    // the root host sits at the origin of the variant, as it does in the component's own captures
    const root: BuildLayer = { ...d.host, x: 0, y: 0 };
    served.set(`${entry.className}/${d.key}`, { tree: { width, height, children: [root as never] }, dark: d.data.dark, decl: d.data.decl, layout: d.data.layout });
  }
  const base = bc.readCapture;
  (bc as { readCapture: BuildContext['readCapture'] }).readCapture = (project: BuildProject, entry: CacheEntry, cap: CaptureRecord) => served.get(`${entry.className}/${cap.key}`) ?? base(project, entry, cap);
  return derived;
}
