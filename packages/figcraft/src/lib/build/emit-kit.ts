// Instances of the kit's composable sets: which layers the kit variant has, and where the app lays out the same
// parts. The kit's set was captured from Material's examples; our CSS, a longer label, a missing prefix or a different
// width lays them out otherwise, and without this the content sits where the example had it.
import type { KitNode } from '../adapters/adapter';
import { hexa } from '../tokens/token-model';
import { fontFamily } from './emit-text';
import type { BuildScript } from './script';
import type { BuildContext, BuildLayer, KitLayer } from './types';

/**
 * The layers of the kit variant an instance shows, in tree order (the variant itself first, named `:root`); null
 * where the composition does not know the component.
 */
export function kitLayers(bc: BuildContext, component: string, variants: Record<string, string> | undefined): KitLayer[] | null {
  const set = Object.values(bc.composeSets).find((c) => c.component === component);
  if (!set) return null;
  const key = `${component}|${JSON.stringify(variants ?? {})}`;
  if (bc.kitVariantLayers.has(key)) return bc.kitVariantLayers.get(key) ?? null;
  const nodes = (set.library && set.library !== bc.kitName ? bc.libraryNodes(set.library) : undefined) ?? bc.kit.nodes;
  let root: KitNode | undefined = nodes[set.id];
  if (root?.type === 'component_set' || root?.type === 'componentSet' || set.type === 'componentSet') {
    const want = Object.keys(set.variants ?? {})
      .map((k) => `${k}=${variants?.[k] ?? set.variants?.[k].default}`)
      .join(', ');
    root = (root?.children ?? []).map((id) => nodes[id]).find((n) => n?.name === want);
  }
  const out: KitLayer[] = [];
  const visit = (n: KitNode, parent: KitNode | null) => {
    out.push({
      id: n.id,
      name: parent ? n.name : ':root',
      type: n.type,
      parent: parent?.id ?? null,
      layout: !!n.layout && n.layout.mode !== 'none',
      mode: n.layout?.mode,
      absolute: !!n.child_layout?.absolute,
      fillH: n.child_layout?.sizing_h === 'fill',
      fillV: n.child_layout?.sizing_v === 'fill',
      x: n.transform?.[4] ?? 0,
      y: n.transform?.[5] ?? 0,
      toggle: n.prop_refs?.['visible'],
      refs: Object.values(n.prop_refs ?? {}),
    });
    for (const c of n.children ?? []) if (nodes[c]) visit(nodes[c], n);
  };
  if (root) visit(root, null);
  bc.kitVariantLayers.set(key, root ? out : null);
  return bc.kitVariantLayers.get(key) ?? null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The room the kit's set holds above its first part that the app's element does not (an outlined field's floated
 * label: the kit's field starts 6.75px down, the app's at its top), 0 for none.
 */
export function kitRoom(bc: BuildContext, layer: BuildLayer): number {
  if (!layer['parts']?.length || !bc.adapter.geometrySets.has(layer['component'])) return 0;
  const kl = kitLayers(bc, layer['component'], layer['variants']);
  // A root with auto layout places its parts itself: a hidden part (a dialog's title) takes no room there.
  if (!kl || kl[0].layout) return 0;
  const shown = (c: KitLayer) => !c.toggle || layer['booleans']?.[c.toggle] !== false;
  const tops: number[] = [];
  for (const k of kl) {
    if (k.parent !== kl[0].id || k.absolute || !shown(k)) continue;
    const ks = kl.filter((x) => x.name === k.name);
    const as = (layer['parts'] as BuildLayer[]).filter((p) => p.name === k.name);
    if (ks.length !== as.length) continue;
    tops.push(k.y - (as[ks.indexOf(k)].y as number));
  }
  return tops.length ? r2(Math.min(...tops)) : 0;
}

interface AppPart {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number[];
  centred?: boolean;
  contentOnly?: boolean;
}

/**
 * Moves the layers of a kit instance to where the app lays out the same parts (`layer.parts`, captured by name). A
 * name is matched only where the kit and the app have it equally often and no other kit layer's name contains it
 * (the lookup is by substring). Frames get their size, layers placed by position their place, frames with auto
 * layout their padding.
 */
export function emitPartGeometry(bc: BuildContext, s: BuildScript, ref: string, layer: BuildLayer): void {
  const parts = layer['parts'] as AppPart[] | undefined;
  if (!parts?.length || !bc.adapter.geometrySets.has(layer['component'])) return;
  const kl = kitLayers(bc, layer['component'], layer['variants']);
  if (!kl) return;
  const byName = <T extends { name: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const it of list) (m.get(it.name) ?? m.set(it.name, []).get(it.name))?.push(it);
    return m;
  };
  const kitBy = byName(kl);
  const appBy = byName(parts);
  const appOf = new Map<string, AppPart>(); // kit layer id -> app part
  for (const [name, ks] of kitBy) {
    const as = appBy.get(name);
    if (!as || as.length !== ks.length) continue;
    ks.forEach((k, i) => appOf.set(k.id, as[i]));
  }
  // Parts a boolean property hides here (a card's avatar with `showAvatar: false`) take no room in the layout.
  const shown = (c: KitLayer) => !c.toggle || layer['booleans']?.[c.toggle] !== false;
  const kitById = new Map(kl.map((k) => [k.id, k]));
  // The gap between a frame's parts in flow as the app spaces them (the kit's example may space a card's header
  // and content otherwise); only where every part in flow is matched, else the kit's gap stays.
  const flowGap = (k: KitLayer): number | null => {
    const kids = kl.filter((c) => c.parent === k.id && !c.absolute && c.type !== 'text' && shown(c));
    if (kids.length < 2 || kl.some((c) => c.parent === k.id && !c.absolute && c.type === 'text' && shown(c))) return null;
    if (!kids.every((c) => appOf.has(c.id))) return null;
    const boxes = kids.map((c) => appOf.get(c.id) as AppPart).filter((b) => b.width > 0 && b.height > 0);
    if (boxes.length < 2) return null;
    const row = k.mode === 'horizontal';
    boxes.sort((p, q) => (row ? p.x - q.x : p.y - q.y));
    const gaps = boxes.slice(1).map((b, i) => (row ? b.x - (boxes[i].x + boxes[i].width) : b.y - (boxes[i].y + boxes[i].height)));
    return r2(Math.min(...gaps));
  };
  for (const [name, ks] of kitBy) {
    if (name === ':root' || ks[0].type === 'text') continue;
    if (!appOf.has(ks[0].id)) continue;
    // node.find matches by substring: the name must find exactly its own layers.
    const lower = name.toLowerCase();
    if (kl.filter((k) => k.name !== ':root' && k.name.toLowerCase().includes(lower)).length !== ks.length) continue;
    const found = s.ref();
    s.add('node.find', { root: { $ref: ref }, name, limit: ks.length }, found);
    ks.forEach((k, i) => {
      const a = appOf.get(k.id) as AppPart;
      const parent = k.parent ? kitById.get(k.parent) : undefined;
      const pa = parent ? appOf.get(parent.id) : undefined;
      const props: Record<string, unknown> & { padding?: number[]; width?: number; height?: number; gap?: number } = {
        width: Math.max(0.01, a.width),
        height: Math.max(0.01, a.height),
      };
      // A part that fills its auto-layout parent (the form field's infix) keeps filling: fixed to the app's width,
      // a sibling the kit draws wider than the app (a 52px icon suffix for our 29px "MB") is pushed past the edge.
      if (k.fillH && !k.absolute) delete props.width;
      if (k.fillV && !k.absolute) delete props.height;
      if (k.layout) {
        const padding = [...a.padding];
        props.padding = padding;
        // Where the app puts the first part in flow says the start padding better than the CSS: the kit may hold a
        // part as padding the app has as an element, or the app offsets it otherwise (a resting label after the
        // notch's start). Only when the first part in flow is matched: else the next one's offset would push the
        // unmatched one (a card avatar the app wraps in a div of its own) along.
        const first = kl.find((c) => c.parent === k.id && !c.absolute && shown(c));
        if (first && appOf.has(first.id) && !a.contentOnly) {
          const fa = appOf.get(first.id) as AppPart;
          if (k.mode === 'horizontal') padding[3] = Math.max(0, r2(fa.x - a.x));
          else padding[0] = Math.max(0, r2(fa.y - a.y));
        }
        const gap = a.contentOnly ? null : flowGap(k);
        if (gap !== null) props.gap = gap;
      }
      // An instance's layers keep the main component's positions. A layer placed by position that the app puts
      // further right or down (the form field's row after the wrapper's 16px the kit flattened) grows towards its
      // start instead, the offset becoming padding, so its content lands where the app has it.
      if (((parent && !parent.layout) || k.absolute) && pa && k.layout) {
        const padding = props.padding as number[];
        const dx = r2(a.x - pa.x - k.x);
        const dy = r2(a.y - pa.y - k.y);
        if (dx > 0) {
          props.width = a.width + dx;
          padding[3] += dx;
        }
        if (dy > 0) {
          props.height = a.height + dy;
          padding[0] += dy;
        }
      }
      s.add('node.set', { ids: [{ $ref: found, field: `ids/${i}` }], props });
    });
  }
  // The kit's root may hold room above its first part for a part that sticks out (the floated label of an outlined
  // field: the kit's field starts 6.75px down, the app's at its top, the label overflowing). An instance keeps its
  // layers where the kit has them, so the instance moves up by that room and grows by it: the field lands where
  // the app has it.
  const room = kitRoom(bc, layer);
  if (room > 0.5 && !layer['inFlow']) s.add('node.set', { ids: [{ $ref: ref }], props: { y: r2((layer.y as number) - room), height: r2((layer.height as number) + room) } });
  const root = appOf.get(kl[0].id);
  if (root && kl[0].layout) {
    const props: Record<string, unknown> = {};
    const padding = [...root.padding];
    props['padding'] = padding;
    if (root.centred && kl[0].mode === 'horizontal') props['mainAlign'] = 'center';
    // As for the inner frames: where the app puts the first part says the start padding better than the CSS (a
    // button's icon sits 4px into its 16px padding through a negative margin).
    const first = kl.find((c) => c.parent === kl[0].id && !c.absolute && shown(c));
    if (first && appOf.has(first.id) && !root.centred) {
      const fa = appOf.get(first.id) as AppPart;
      if (kl[0].mode === 'horizontal') padding[3] = Math.max(0, r2(fa.x - root.x));
      else padding[0] = Math.max(0, r2(fa.y - root.y));
    }
    const gap = flowGap(kl[0]);
    if (gap !== null) props['gap'] = gap;
    s.add('node.set', { ids: [{ $ref: ref }], props });
  }
}

/** Text properties the app aligns, wraps or colours itself (any kit set: a card title, an icon button's glyph). */
export function emitTextOverrides(bc: BuildContext, s: BuildScript, ref: string, layer: BuildLayer): void {
  const findText = (name: string): string => {
    const t = s.ref();
    s.add('node.find', { root: { $ref: ref }, name, type: 'TEXT', limit: 1 }, t);
    return t;
  };
  // A text the app aligns or wraps in its element's box: the kit's text hugs its content on one line, so it takes
  // the element's width and grows downwards. One pixel more, as FigCraft rounds a text box up to whole pixels.
  for (const [prop, { align, width }] of Object.entries<{ align: string; width: number }>(layer['textAligns'] ?? {})) {
    const t = findText(prop);
    s.add('node.set', { ids: { $ref: t, field: 'ids' }, props: { textAutoResize: 'height', width: width + 1, textAlign: align } });
  }
  // A plain text in a part the kit fills with an icon (`<span matSuffix>MB</span>`): the app's font, not the ligature.
  for (const [prop, f] of Object.entries<Record<string, any>>(layer['textFonts'] ?? {})) {
    const text: string = layer['texts']?.[prop] ?? '';
    if (!text) continue;
    const t = findText(prop);
    s.add('text.style', {
      id: { $ref: t, field: 'ids/0' },
      start: 0,
      end: text.length,
      fontFamily: fontFamily(bc, { fontFamily: f['fontFamily'] }, {}),
      fontStyle: f['fontStyle'],
      fontSize: f['fontSize'],
      textFills: [{ type: 'solid', color: hexa(f['color']) }],
    });
    // The kit's icon text is a fixed 24px square at x 12 of a 48px icon box that clips, and an instance keeps the
    // main component's auto-resize: a short unit gets the box's remaining 36px, centred.
    s.add('node.set', { ids: { $ref: t, field: 'ids' }, props: { width: 36, textAlign: 'center' } });
  }
  // An icon a text property shows (a card's avatar) paints in the colour the app gives it, as a mat-icon does.
  for (const [prop, color] of Object.entries<Record<string, number>>(layer['iconColors'] ?? {})) {
    const t = findText(prop);
    s.add('node.set', { ids: { $ref: t, field: 'ids' }, props: { fill: hexa(color as never) } });
  }
}
