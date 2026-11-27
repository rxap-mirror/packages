// Kit mode: the composable sets `Compose/<key>` (compose.json). A set is drawn from the captures of the showcase variants
// named `compose <key>: <property>=<value>, …`: every variant is the captured root element itself (its fill, radius, auto
// layout), every marked text becomes a text property, every optional part a boolean property, every projection area a slot.
import * as path from 'node:path';
import type { CacheEntry, CaptureRecord } from '../capture/cache-types';
import { composeVariant, type ComposeSpec } from '../capture/jobs';
import type { StepRef } from '../io/figcraft-cli';
import { useVar } from './emit-common';
import { emitLayer } from './emit-layer';
import { SET_PAD, VGAP, ok } from './geometry';
import { clean } from './naming';
import type { BuildScript } from './script';
import type { BuildContext, BuildLayer, BuildProject, ComposeRegistry } from './types';

export const COMPOSE_PREFIX = 'Compose/';

export interface ComposeItem {
  entry: CacheEntry;
  cap: CaptureRecord;
  cv: NonNullable<ReturnType<typeof composeVariant>>;
}

export interface ComposeSetGroup {
  key: string;
  spec: ComposeSpec;
  items: ComposeItem[];
}

/** Whether a capture is of a composable variant (`compose <set>: …`), which goes to its own set. */
export const composeOf = (entry: CacheEntry, cap: CaptureRecord): ComposeItem['cv'] | null => composeVariant(entry.variants.find((v) => v.index === cap.variant)?.name);

/** The captures of a class that stay in its own component set: the ones that are not composable variants. */
export const showcaseCaps = (entry: CacheEntry): CaptureRecord[] => entry.captures.filter((c) => ok(c) && !composeOf(entry, c));

/** The composable sets of some classes: [{key, spec, items}], in compose.json order. */
export function composeSetsOf(bc: BuildContext, entries: CacheEntry[]): ComposeSetGroup[] {
  const bySet = new Map<string, ComposeSetGroup>();
  for (const entry of entries)
    for (const cap of entry.captures.filter(ok)) {
      const cv = composeOf(entry, cap);
      if (!cv) continue;
      const spec = bc.composeSpec[cv.set];
      if (!spec) throw new Error(`${entry.className}: "${cv.set}" is no set of compose.json`);
      if (!bySet.has(cv.set)) bySet.set(cv.set, { key: cv.set, spec, items: [] });
      bySet.get(cv.set)?.items.push({ entry, cap, cv });
    }
  const order = Object.keys(bc.composeSpec);
  return [...bySet.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Variants of a composable set in a grid: the values of its first variant property across, one row per combination of the others. */
export function composeGeometry(set: ComposeSetGroup): { cells: { it: ComposeItem; x: number; y: number }[]; width: number; height: number } {
  const names = Object.keys(set.spec.variants ?? {});
  const colOf = (it: ComposeItem) => (names.length ? it.cv.props[names[0]] : '');
  const rowOf = (it: ComposeItem) => names.slice(1).map((n) => it.cv.props[n]).join(',');
  const cols = [...new Set(set.items.map(colOf))];
  const rows = [...new Set(set.items.map(rowOf))];
  const colW = cols.map((c) => Math.max(...set.items.filter((i) => colOf(i) === c).map((i) => i.cap.width as number)));
  const rowH = rows.map((r) => Math.max(...set.items.filter((i) => rowOf(i) === r).map((i) => i.cap.height as number)));
  const pad = names.length ? SET_PAD : 0;
  const cells = set.items.map((it) => {
    const col = cols.indexOf(colOf(it));
    const row = rows.indexOf(rowOf(it));
    return { it, x: pad + colW.slice(0, col).reduce((a, b) => a + b + VGAP, 0), y: pad + rowH.slice(0, row).reduce((a, b) => a + b + VGAP, 0) };
  });
  return { cells, width: pad * 2 + sum(colW) + VGAP * (colW.length - 1), height: pad * 2 + sum(rowH) + VGAP * (rowH.length - 1) };
}

/**
 * A slot can't be the main component itself: when the root's content is the slot (a list, a tree, a bottom sheet), it
 * moves into a frame of the root's content box that becomes the slot, the root keeping its paint and padding.
 */
export function slotInRoot(root: BuildLayer): BuildLayer {
  const pad: number[] = root['padding'] ?? [0, 0, 0, 0];
  const vertical = root['layout'] !== 'horizontal';
  const inner: BuildLayer = {
    type: 'frame',
    name: root['slot'],
    slot: root['slot'],
    x: pad[3],
    y: pad[0],
    width: (root.width as number) - pad[1] - pad[3],
    height: (root.height as number) - pad[0] - pad[2],
    children: (root.children ?? []).map((c) => ({ ...c, x: (c.x as number) - pad[3], y: (c.y as number) - pad[0] })),
    layout: root['layout'] ?? 'vertical',
    gap: root['gap'] ?? 0,
    padding: [0, 0, 0, 0],
    mainAlign: root['mainAlign'] ?? 'min',
    crossAlign: root['crossAlign'] ?? 'min',
    sizingH: vertical ? 'fixed' : 'hug',
    sizingV: vertical ? 'hug' : 'fixed',
    [vertical ? 'layoutSizingH' : 'layoutSizingV']: 'fill',
  };
  return { ...root, slot: undefined, children: [inner], layout: vertical ? 'vertical' : 'horizontal', gap: 0, padding: pad, mainAlign: 'min', crossAlign: 'min', sizingH: root['sizingH'] ?? 'fixed', sizingV: root['sizingV'] ?? 'hug' };
}

/**
 * The browser shows what sticks out of a root without paint (a radio button's 40 px touch area, the label of an outlined
 * form field): such a root grows to the captured bounds, so the component holds all of it. A root with auto layout or
 * paint keeps its own box.
 */
export function fitToCapture(root: BuildLayer, width: number, height: number): BuildLayer {
  const painted = root['fill'] || root['border'] || root['effects'] || root['bgImage'] || root['gradient'];
  const dx = root.x as number;
  const dy = root.y as number;
  if (root['layout'] || painted || (!dx && !dy && width === root.width && height === root.height)) return root;
  return { ...root, x: 0, y: 0, width, height, children: (root.children ?? []).map((c) => ({ ...c, x: (c.x as number) + dx, y: (c.y as number) + dy })) };
}

/** A template without the markup that only the composable capture needs. */
const cleanTemplate = (t: unknown): string => String(t ?? '').replace(/^\s*\n/, '').replace(/\s+$/, '');

/** Where a class is imported from: its package and, for a secondary entry point, the first section (its folder). */
// DEVIATION: the kit script knew the entry point of a class (`entryPoint`); the capture index has its sections, whose first
// one is the entry point folder.
export const importPathOf = (project: BuildProject, entrySections: string[]): string => `${project.packageName}${entrySections[0] ? `/${entrySections[0]}` : ''}`;

function composeDescription(set: ComposeSetGroup, entry: CacheEntry, project: BuildProject): string {
  const sp = set.spec;
  const lines = [
    `Composable ${set.key} · ${sp['class']} · import from '${importPathOf(project, entry.sections)}'`,
    'Put your own content in: text properties, optional parts as booleans, slots for projected content.',
  ];
  const t = Object.keys({ ...sp.text, ...sp.placeholder });
  if (t.length) lines.push(`Text: ${t.join(', ')}`);
  if (Object.keys(sp.boolean ?? {}).length) lines.push(`Boolean: ${Object.keys(sp.boolean ?? {}).join(', ')}`);
  if (Object.keys(sp.slots ?? {}).length) lines.push(`Slots: ${Object.keys(sp.slots ?? {}).join(', ')}`);
  lines.push('Mapping from templates and the rendered DOM: composition.json');
  return lines.join('\n');
}

/** A composable set `Compose/<key>`: see the header; a key without variant properties is a single main component. */
export function emitComposeSet(bc: BuildContext, s: BuildScript, section: StepRef, set: ComposeSetGroup, project: BuildProject, at: { x: number; y: number }): void {
  const geo = composeGeometry(set);
  const variants = set.spec.variants ?? {};
  const variantNames = Object.keys(variants);
  const out = geo.cells.map((cell) => {
    const { entry, cap, cv } = cell.it;
    for (const n of variantNames) if (!(cv.props[n] in variants[n].values) && cv.props[n] !== variants[n].default) throw new Error(`${set.key}: ${n}=${cv.props[n]} is not a value of compose.json`);
    for (const n of Object.keys(cv.props)) if (!variantNames.includes(n)) throw new Error(`${set.key}: no variant property ${n} in compose.json`);
    const data = bc.readCapture(project, entry, cap);
    const captured = data.tree.children.length === 1 ? (data.tree.children[0] as BuildLayer) : undefined;
    if (!captured?.['composeRoot']) throw new Error(`${set.key}: capture ${entry.className}/${cap.key} has no root`);
    const rootLayer = captured['slot'] ? slotInRoot(captured) : fitToCapture(captured, data.tree.width, data.tree.height);
    const v = entry.variants.find((x) => x.index === cap.variant);
    const compose: ComposeRegistry = { text: {}, bool: {}, slot: {} };
    const ref = emitLayer(
      bc,
      s,
      {
        ...rootLayer,
        root: true,
        name: variantNames.length ? variantNames.map((n) => `${n}=${clean(cv.props[n])}`).join(', ') : `${COMPOSE_PREFIX}${set.key}`,
        x: at.x + cell.x,
        y: at.y + cell.y,
        pluginData: { prismKey: `${project.name}/${entry.className}/${cap.key}` },
        description: cleanTemplate(v?.template),
      },
      section,
      { owner: entry.className, ownerName: `${COMPOSE_PREFIX}${set.key}`, dark: data.dark, decl: data.decl, backdrop: useVar(bc, s, bc.adapter.chrome.surface), compose },
    ) as StepRef;
    return { ref, compose, cv, entry };
  });
  let main: StepRef = out[0].ref;
  if (variantNames.length) {
    main = { $ref: s.ref() };
    s.add('component.combineVariants', { ids: out.map((o) => o.ref) }, main.$ref);
  }
  const name = `${COMPOSE_PREFIX}${set.key}`;
  const entry = out[0].entry;
  s.add('node.set', { ids: [main], props: { name, description: composeDescription(set, entry, project), pluginData: { prismKey: `${project.name}/compose/${set.key}` } } });
  // Properties: created on the first variant's layer, the same layers of the other variants bound to them.
  const props = { text: [] as string[], boolean: [] as string[], slot: [] as string[] };
  const define = (kind: 'text' | 'bool' | 'slot', type: 'text' | 'boolean' | 'slot', field: string, into: string[]) => {
    const names = [...new Set(out.flatMap((o) => Object.keys(o.compose[kind])))];
    const declared = Object.keys({ text: { ...set.spec.text, ...set.spec.placeholder }, bool: set.spec.boolean, slot: set.spec.slots }[kind] ?? {});
    for (const n of declared) if (!names.includes(n)) throw new Error(`${set.key}: ${{ text: 'text', bool: 'boolean', slot: 'slot' }[kind]} ${n} was not captured in any variant`);
    for (const n of names) {
      let first = true;
      for (const o of out)
        for (const layer of o.compose[kind][n] ?? []) {
          if (first && type === 'slot') s.add('component.makeSlot', { id: { $ref: layer }, name: n });
          else if (first) s.add('component.addProperty', { id: main, name: n, type, layer: { $ref: layer } });
          else s.add('component.bindProperty', { layer: { $ref: layer }, property: n, field });
          first = false;
        }
      into.push(n);
    }
  };
  define('text', 'text', 'characters', props.text);
  define('bool', 'boolean', 'visible', props.boolean);
  define('slot', 'slot', 'slot', props.slot);
  if (bc.forge && entry.source) s.add('devResource.add', { id: main, url: `${bc.forge}/${entry.source}`, name: path.basename(entry.source) });
  bc.composed.set(set.key, {
    project,
    className: entry.className,
    name,
    prismKey: `${project.name}/compose/${set.key}`,
    mainRef: main.$ref,
    variants: Object.fromEntries(variantNames.map((n) => [n, [...new Set(out.map((o) => o.cv.props[n]))]])),
    ...props,
    entrySections: entry.sections,
  });
}
