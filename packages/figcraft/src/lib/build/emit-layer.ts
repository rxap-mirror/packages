// Replays a captured layer tree as FigCraft commands: frames, text, svg, images, polygons, and instances of the
// kit's composable sets with their slots.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StepRef } from '../io/figcraft-cli';
import { applyStyle, darkOf, declOf, paint, paintOf, parseExprSafe, useVar } from './emit-common';
import { emitPartGeometry, emitTextOverrides, kitLayers, kitRoom } from './emit-kit';
import { emitOwnInstance } from './emit-own';
import { singleLine } from './own-instances';
import { emitText } from './emit-text';
import type { BuildScript } from './script';
import { backgroundSvg, sizedSvg } from './svg';
import type { BuildContext, BuildLayer, LayerCtx } from './types';

export type { LayerCtx } from './types';

const b64 = (text: string) => Buffer.from(text).toString('base64');

/** Kit components are imported once per script (file) and instanced from the local read-only copy. */
function kitComponent(bc: BuildContext, s: BuildScript, name: string): StepRef {
  let c = s.kitComponents.get(name);
  if (!c) {
    const ref = s.ref();
    // The component lives in the kit or in a linked library (its composition says which).
    const library = Object.values(bc.composeSets).find((c) => c.component === name)?.library ?? bc.kitName;
    s.add('library.import', { library, component: name }, ref);
    c = { $ref: ref, field: 'component' };
    s.kitComponents.set(name, c);
  }
  return c;
}

/** A hidden helper component (leading `.`) holding what a Material container projects into a slot. */
export function emitSlotHelper(bc: BuildContext, s: BuildScript, name: string, content: BuildLayer, ctx: LayerCtx): StepRef {
  if (!ctx.helpers) throw new Error(`slot content ${name} needs the page's helper area (LayerCtx.helpers)`);
  const at = ctx.helpers.next(content.width as number, content.height as number);
  const ref = s.ref();
  s.add(
    'node.create',
    {
      type: 'component',
      parent: ctx.helpers.parent(),
      x: at.x,
      y: at.y,
      width: Math.max(1, content.width as number),
      height: Math.max(1, content.height as number),
      name,
      props: { fill: 'none', clip: false },
      select: false,
    },
    ref,
  );
  s.add('node.set', {
    ids: [{ $ref: ref }],
    props: { description: `Content ${ctx.ownerName} projects into a Material slot. Generated; not a code component.` },
  });
  for (const c of content.children ?? []) emitLayer(bc, s, c, { $ref: ref }, ctx);
  return { $ref: ref };
}

/**
 * A Material element as an instance of the kit's composable set: variant, text and boolean properties as captured,
 * each slot filled with a helper component holding the projected content.
 */
export function emitInstance(bc: BuildContext, s: BuildScript, layer: BuildLayer, parent: StepRef | undefined, ctx: LayerCtx): StepRef {
  const component: string = layer['component'];
  bc.report.instances = (bc.report.instances ?? 0) + 1;
  bc.report.kitSets[component] = (bc.report.kitSets[component] ?? 0) + 1;
  const ref = s.ref();
  s.add('instance.create', { component: kitComponent(bc, s, component), parent, x: layer.x, y: layer.y }, ref);
  const properties: Record<string, unknown> = { ...layer['variants'] };
  for (const [k, v] of Object.entries(layer['texts'] ?? {})) if (v) properties[k] = v;
  Object.assign(properties, layer['booleans'] ?? {});
  if (Object.keys(properties).length) s.add('instance.setProperties', { ids: [{ $ref: ref }], properties });
  s.add('node.set', { ids: [{ $ref: ref }], props: { name: layer.name, width: layer.width, height: layer.height } });
  if (layer['glyphSize'] && layer['glyphSize'] !== 24) {
    // The glyph at the icon's own font size (the kit draws it at 24px), from the top left as the icon font draws it
    // in its box.
    const glyph = s.ref();
    s.add('node.find', { root: { $ref: ref }, type: 'TEXT', limit: 1 }, glyph);
    s.add('node.set', {
      ids: { $ref: glyph, field: 'ids' },
      props: { fontSize: layer['glyphSize'], lineHeight: String(layer['glyphSize']), x: 0, y: 0 },
    });
  }
  const decl = declOf(ctx, layer.fcId);
  const d = darkOf(ctx, layer.fcId);
  if (layer['color']) {
    // The glyph's colour: the token the CSS declares where there is one, else the captured colour.
    const color = paint(bc, ctx, decl['color'], undefined, layer['color'], d.text, 'text');
    const glyphs = s.ref();
    s.add('node.find', { root: { $ref: ref }, type: 'TEXT', limit: 4 }, glyphs);
    s.add('node.set', { ids: { $ref: glyphs, field: 'ids' }, props: { fill: paintOf(bc, s, color) } });
  }
  if (layer['fill']) {
    // A token override on the element (`card-overrides(elevated-container-color: …)`): the root paints another
    // colour than the kit's chain. Drawn as an override of the instance's fill, bound to the colour it renders.
    // A shorthand's declaration comes as `background: var(…)`.
    const bg = String(decl['background-color'] ?? '').replace(/^[\w-]+:\s*/, '');
    // Only where it differs from what the kit's chain gives without the override.
    const def = /var\(--mat-/.test(bg) ? bc.tokens.evalColor(parseExprSafe(bg), 'light', null) : null;
    const f = layer['fill'];
    const same = def && Math.abs(def.r - f.r) + Math.abs(def.g - f.g) + Math.abs(def.b - f.b) < 3 && Math.abs((def.a ?? 1) - f.a) < 0.02;
    if (def && !same) {
      if (!f.a) s.add('node.set', { ids: [{ $ref: ref }], props: { fill: 'none' } });
      else {
        const p = paint(bc, ctx, bg, undefined, f, d.fill, 'fill');
        if (p.color || p.var?.startsWith('color/')) s.add('node.set', { ids: [{ $ref: ref }], props: { fill: paintOf(bc, s, p) } });
      }
    }
  }
  emitPartGeometry(bc, s, ref, { ...layer, inFlow: !!ctx.flow });
  emitTextOverrides(bc, s, ref, layer);
  // A slot that is the container itself (a dialog's or bottom sheet's content): the kit holds it inside the
  // container's padding, but the captured content spans the whole box with its offsets, so the padding would count
  // twice.
  const slots: Record<string, BuildLayer> = layer['slots'] ?? {};
  const whole = Object.values(slots).some(
    (c) => c.children?.length && c.x === 0 && c.y === 0 && Math.abs((c.width as number) - (layer.width as number)) < 1 && Math.abs((c.height as number) - (layer.height as number)) < 1,
  );
  const variantLayers = kitLayers(bc, component, layer['variants']);
  if (whole && variantLayers?.[0]?.layout) s.add('node.set', { ids: [{ $ref: ref }], props: { padding: [0, 0, 0, 0] } });
  for (const [slot, content] of Object.entries(slots)) {
    // A variant without the slot's element (a plain FAB's empty label): the kit has no slot to fill there.
    if (variantLayers && !variantLayers.some((k) => k.refs?.includes(slot))) {
      const missing = (bc.report.missingSlots ??= {});
      missing[`${component} ${slot}`] = (missing[`${component} ${slot}`] ?? 0) + 1;
      continue;
    }
    if (content['loose']) {
      // Content projected outside the slot element (a card with its own header strip and no mat-card-content)
      // carries its own offsets: the slot frame's padding (the card content's 16px) goes.
      const frame = variantLayers?.find((k) => k.refs?.includes(slot) && k.layout);
      if (frame) {
        // Nor its placeholder surface (the card image's grey box): the app has no such element there.
        const f = s.ref();
        s.add('node.find', { root: { $ref: ref }, name: frame.name, limit: 1 }, f);
        s.add('node.set', { ids: { $ref: f, field: 'ids' }, props: { padding: [0, 0, 0, 0], fill: 'none' } });
      }
    }
    const helper = emitSlotHelper(bc, s, `.${ctx.ownerName}/${slot}`, content, ctx);
    s.add('instance.slotInsert', { id: { $ref: ref }, slot, component: helper, replace: true });
  }
  return { $ref: ref };
}

/** The image at `<cacheDir>/images/<file>`, when it exists. */
const imageFile = (bc: BuildContext, file: unknown): string | undefined => {
  if (typeof file !== 'string' || !file) return undefined;
  const p = path.join(bc.imagesDir, file);
  return fs.existsSync(p) ? p : undefined;
};

/**
 * A box that only wraps one line of text (`<span class="truncate">`, a block whose box is its text's) in a mapped row is a row of
 * its own that hugs the text: the text then makes its width, and a longer or shorter text moves the siblings after it.
 */
export function hugTextWrapper(c: BuildLayer): BuildLayer {
  const kids = c.children ?? [];
  if (c.type !== 'frame' || c['layout'] || !kids.length || kids.some((k) => k.type !== 'text' || !singleLine(k))) return c;
  if (c['fill'] || c['border'] || c['effects'] || c['bgImage'] || kids.some((k) => Math.abs(Number(k.x ?? 0)) > 1)) return c;
  if (kids.length === 1) {
    if (Math.abs(Number(kids[0].width ?? 0) - Number(c.width ?? 0)) > 1) return c;
    return { ...c, layout: 'horizontal', gap: 0, padding: [0, 0, 0, 0], mainAlign: 'min', crossAlign: 'center', sizingH: 'hug', sizingV: 'hug' };
  }
  // a column of one-line texts (an eyebrow above a title): it is as wide as its widest text and the texts are one above the other
  const sorted = [...kids].sort((a, b) => Number(a.y ?? 0) - Number(b.y ?? 0));
  const gaps = sorted.slice(1).map((k, i) => Number(k.y ?? 0) - (Number(sorted[i].y ?? 0) + Number(sorted[i].height ?? 0)));
  const widest = Math.max(...kids.map((k) => Number(k.width ?? 0)));
  const stacked = sorted.reduce((a, k) => a + Number(k.height ?? 0), 0) + gaps.reduce((a, g) => a + g, 0);
  if (Math.abs(widest - Number(c.width ?? 0)) > 1 || gaps.some((g) => Math.abs(g - gaps[0]) > 1) || Math.abs(stacked - Number(c.height ?? 0)) > 2 || Math.abs(Number(sorted[0].y ?? 0)) > 1) return c;
  return { ...c, children: sorted, layout: 'vertical', hugColumn: true, gap: Math.round(gaps[0] ?? 0), padding: [0, 0, 0, 0], mainAlign: 'min', crossAlign: 'min', sizingH: 'hug', sizingV: 'hug' };
}

/** Emits one layer (and its children) below `parent`; returns the reference of the node it created, if any. */
export function emitLayer(bc: BuildContext, s: BuildScript, layer: BuildLayer, parent: StepRef | undefined, ctx: LayerCtx): StepRef | undefined {
  bc.report.layers++;
  if (ctx.responsive && layer['unmappedLayout']) (bc.report.unmappedLayout ??= {})[`${ctx.owner}: ${layer.name}`] = String(layer['unmappedLayout']);
  // A button or link drawn as its only child (serialize-dom.js) stays clickable for the prototype.
  const clickable = <T extends StepRef | undefined>(ref: T): T => {
    if (ref && layer['pluginData']?.click) s.add('node.set', { ids: [ref], props: { pluginData: { click: layer['pluginData'].click } } });
    return ref;
  };
  if (layer.type === 'instance') return clickable(emitInstance(bc, s, layer, parent, ctx));
  if (layer['host']) {
    const own = emitOwnInstance(bc, s, layer, parent, ctx);
    if (own) return clickable(own);
  }
  if (layer.type === 'text') return clickable(emitText(bc, s, layer, parent, ctx));
  const d = darkOf(ctx, layer.fcId);
  const decl = declOf(ctx, layer.fcId);
  if (layer.type === 'svg') {
    bc.report.svgs++;
    const ref = s.ref();
    s.add('file.import', { data: b64(layer['markup']), name: `${layer.name}.svg`, x: 0, y: 0 }, ref);
    s.add('node.reparent', { ids: [{ $ref: ref }], parent });
    s.add('node.set', { ids: [{ $ref: ref }], props: { name: layer.name, x: layer.x, y: layer.y, opacity: layer['opacity'] ?? 1 } });
    s.svgs.push({ ref, owner: ctx.owner, markup: layer['markup'], dark: d.svg ?? [], decl: decl['svg'] ?? [], current: decl['svgColor'] });
    return undefined;
  }
  if (layer.type === 'polygon') {
    const sideName = ['top', 'right', 'bottom', 'left'][layer['side']];
    const p = paint(bc, ctx, decl[`border-${sideName}-color`], decl['color'], layer['color'], d.border?.[layer['side']], 'fill');
    const ref = s.ref();
    s.add(
      'node.create',
      {
        type: 'vector',
        parent,
        x: layer.x,
        y: layer.y,
        points: layer['points'],
        closed: true,
        name: layer.name,
        props: { fill: paintOf(bc, s, p), stroke: 'none', ...(layer['opacity'] < 1 && { opacity: layer['opacity'] }) },
        select: false,
      },
      ref,
    );
    if (p.var && p.opacity < 0.999) s.add('fill.set', { ids: [{ $ref: ref }], index: 0, opacity: p.opacity });
    return undefined;
  }
  if (layer.type === 'image') {
    bc.report.images++;
    const file = imageFile(bc, layer['file']);
    if (file?.endsWith('.svg')) {
      const ratio = ({ fill: 'none', cover: 'xMidYMid slice' } as Record<string, string>)[layer['fit']] ?? 'xMidYMid meet';
      const svg = sizedSvg(fs.readFileSync(file, 'utf8'), layer.width as number, layer.height as number, ratio);
      const ref = s.ref();
      s.add('file.import', { data: b64(svg), name: `${layer.name}.svg`, x: 0, y: 0 }, ref);
      s.add('node.reparent', { ids: [{ $ref: ref }], parent });
      s.add('node.set', {
        ids: [{ $ref: ref }],
        props: { name: layer.name, x: layer.x, y: layer.y, ...(layer['radius'] && { cornerRadius: layer['radius'], clip: true }) },
      });
    } else if (file) {
      const ref = s.ref();
      s.add(
        'image.place',
        {
          path: file,
          parent,
          x: layer.x,
          y: layer.y,
          width: layer.width,
          height: layer.height,
          name: layer.name,
          mode: layer['fit'] === 'contain' || layer['fit'] === 'scale-down' ? 'fit' : 'fill',
        },
        ref,
      );
      if (layer['radius']) s.add('node.set', { ids: [{ $ref: ref }], props: { cornerRadius: layer['radius'] } });
    } else {
      s.add('node.create', {
        type: 'rectangle',
        parent,
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        name: `${layer.name} (image)`,
        props: { fill: '#C4C4C4' },
        select: false,
      });
    }
    return undefined;
  }
  const ref = s.ref();
  const props: Record<string, unknown> = { clip: !!layer['clip'] };
  // A clickable element drawn as a frame (a tree row, a card with a click handler) keeps what it is.
  if (layer['pluginData']?.click) props['pluginData'] = { click: layer['pluginData'].click };
  if (layer['opacity'] !== undefined && layer['opacity'] < 1) props['opacity'] = layer['opacity'];
  if (layer['radius']) props['cornerRadius'] = layer['radius'];
  if (layer['rotation']) props['rotation'] = layer['rotation'];
  let fill: ReturnType<typeof paint> | null = null;
  let stroke: ReturnType<typeof paint> | null = null;
  if (layer['fill']) {
    fill = paint(bc, ctx, decl['background-color'], decl['color'], layer['fill'], d.fill, 'fill');
    props['fill'] = paintOf(bc, s, fill);
  } else if (layer['effects']) {
    // A CSS box-shadow is cast by the box only; FigCraft casts the shadow of an unfilled frame's content. Filled
    // with what is behind it, the frame casts a box shadow that looks the same.
    props['fill'] = ctx.backdrop;
  } else {
    props['fill'] = 'none';
  }
  const opaque = layer['fill'] && (layer['fill'].a ?? 1) > 0.999 && !(fill?.var && fill.opacity < 0.999);
  if (layer['gradient']) bc.report.gradients++;
  if (layer['border']) {
    const sides: ({ w: number; c: never; dashed?: boolean } | null)[] = layer['border'];
    const i = sides.findIndex(Boolean);
    const sideName = ['top', 'right', 'bottom', 'left'][i];
    const side = sides[i] as { w: number; c: never; dashed?: boolean };
    stroke = paint(bc, ctx, decl[`border-${sideName}-color`], decl['color'], side.c, d.border?.[i], 'stroke');
    props['stroke'] = paintOf(bc, s, stroke);
    props['strokeAlign'] = 'inside';
    const w = sides.map((x) => (x ? x.w : 0));
    if (w.every((x) => x === w[0])) props['strokeWeight'] = w[0];
    else Object.assign(props, { strokeTopWeight: w[0], strokeRightWeight: w[1], strokeBottomWeight: w[2], strokeLeftWeight: w[3] });
    if (side.dashed) props['dashes'] = [side.w * 2, side.w * 2];
  }
  const level = layer['effects'] ? bc.tokens.elevation(decl['box-shadow']) : null;
  const levelStyle = level && bc.kit.styles.has(level) ? level : null;
  if (layer['effects'] && !levelStyle) {
    props['effects'] = (layer['effects'] as Record<string, any>[]).map((e) => ({
      type: e['type'],
      color: { r: e['color'].r / 255, g: e['color'].g / 255, b: e['color'].b / 255, a: e['color'].a },
      offset: e['offset'],
      radius: e['radius'],
      spread: e['spread'],
      visible: true,
      blend: 'normal',
    }));
  }
  // CSS blurs with a standard deviation; FigCraft's radius, like Figma's, is about twice that.
  if (layer['backdropBlur'])
    props['effects'] = [...((props['effects'] as unknown[]) ?? []), { type: 'backgroundBlur', radius: layer['backdropBlur'] * 2, visible: true }];
  s.add(
    'node.create',
    {
      type: layer['root'] ? 'component' : 'frame',
      parent,
      x: layer.x,
      y: layer.y,
      width: Math.max(0.01, layer.width as number),
      height: Math.max(0.01, layer.height as number),
      name: layer.name,
      props,
      select: false,
    },
    ref,
  );
  if (layer['outletSlot']) ctx.outlets?.push({ ref: { $ref: ref }, scroll: layer['outletScroll'] });
  if (fill?.var && fill.opacity < 0.999) s.add('fill.set', { ids: [{ $ref: ref }], index: 0, opacity: fill.opacity });
  const bg = imageFile(bc, layer['bgImage']?.file);
  if (bg && !bg.endsWith('.svg')) {
    bc.report.images++;
    s.add('image.place', {
      path: bg,
      target: { $ref: ref },
      mode: /contain/.test(layer['bgImage'].size) ? 'fit' : /cover/.test(layer['bgImage'].size) || /^no-repeat/.test(layer['bgImage'].repeat ?? 'no-repeat') ? 'fill' : 'tile',
    });
  } else if (bg) {
    bc.report.images++;
    const svg = backgroundSvg(fs.readFileSync(bg, 'utf8'), layer.width as number, layer.height as number, layer['bgImage']);
    // The background is clipped to the box (and its rounded corners), as in CSS.
    s.add('node.set', { ids: [{ $ref: ref }], props: { clip: true } });
    const icon = s.ref();
    s.add('file.import', { data: b64(svg), name: 'background.svg', x: 0, y: 0 }, icon);
    s.add('node.reparent', { ids: [{ $ref: icon }], parent: { $ref: ref } });
    s.add('node.set', { ids: [{ $ref: icon }], props: { name: 'background-image', x: 0, y: 0 } });
  }
  if (stroke?.var && stroke.opacity < 0.999) s.add('stroke.set', { ids: [{ $ref: ref }], index: 0, opacity: stroke.opacity });
  if (levelStyle) applyStyle(bc, s, [{ $ref: ref }], levelStyle);
  const rd = decl['border-top-left-radius'];
  if (layer['radius'] && rd && ['top-right', 'bottom-right', 'bottom-left'].every((c) => decl[`border-${c}-radius`] === rd)) {
    const v = bc.tokens.evalNumber(parseExprSafe(rd));
    const shown = Math.min(v, Math.min(layer.width as number, layer.height as number) / 2);
    if (Number.isFinite(v) && Math.abs(shown - layer['radius'][0]) < 0.6) {
      const variable = bc.tokens.number(rd, v);
      if (variable) {
        useVar(bc, s, variable);
        s.add('variable.bind', { ids: [{ $ref: ref }], field: 'cornerRadius', variable });
      }
    }
  }
  const meta: Record<string, unknown> = {};
  if (layer['pluginData']) meta['pluginData'] = layer['pluginData'];
  if (layer['description'] && layer['root']) meta['description'] = layer['description'];
  if (Object.keys(meta).length) s.add('node.set', { ids: [{ $ref: ref }], props: meta });
  // A kit instance that must sit higher than its box (kitRoom) can only be moved by its position: its frame keeps
  // the browser's positions instead of auto layout (the same places; the serializer chose auto layout only where it
  // reproduces them).
  if (ctx.compose) {
    if (layer['slot']) (ctx.compose.slot[layer['slot']] ??= []).push(ref);
    if (layer['bool']) (ctx.compose.bool[layer['bool']] ??= []).push(ref);
  }
  const layout = layer['layout'] && !(layer.children ?? []).some((c) => c.type === 'instance' && kitRoom(bc, c) > 0.5);
  const inner: LayerCtx = {
    ...(opaque ? { ...ctx, backdrop: props['fill'] } : ctx),
    // Children of a frame with auto layout are placed by it, not by their position.
    flow: !!layout,
  };
  const kids = (ctx.responsive && layer['layout'] ? (layer.children ?? []).map(hugTextWrapper) : (layer.children ?? [])).map((c): [BuildLayer, StepRef | undefined] => [c, emitLayer(bc, s, c, { $ref: ref }, inner)]);
  // Composable variants are resized where they are used: a child placed by position (no auto layout, or taken out of
  // it) follows the edges it is attached to, so a wider form field stretches its outline and keeps its suffix at the right.
  if (ctx.compose || ctx.responsive)
    for (const [c, cref] of kids) {
      if (!cref || (layer['layout'] && !c['layoutAbsolute'])) continue;
      // A frame that hugs its content does not stretch with its parent: its auto layout decides its size.
      const hugH = ctx.responsive && !!c['layout'] && c['sizingH'] === 'hug';
      const hugV = ctx.responsive && !!c['layout'] && c['sizingV'] === 'hug';
      const constraints = {
        horizontal: hugH ? 'left' : edges(c.x as number, c.width as number, layer.width as number, 'left', 'right', 'leftRight', ctx.responsive ? 'center' : undefined),
        // A text grows downwards when an instance wraps it (a form field's hint in a narrow column): attached to the
        // bottom, a taller part would push its first line out of the part.
        vertical: c.type === 'text' || hugV ? 'top' : edges(c.y as number, c.height as number, layer.height as number, 'top', 'bottom', 'topBottom', ctx.responsive ? 'center' : undefined),
      };
      if (constraints.horizontal !== 'left' || constraints.vertical !== 'top') s.add('node.set', { ids: [cref], props: { constraints } });
    }
  if (layout) {
    s.add('node.set', {
      ids: [{ $ref: ref }],
      props: {
        layout: layer['layout'],
        gap: layer['gap'],
        padding: layer['padding'],
        strokesIncluded: false,
        mainAlign: layer['mainAlign'],
        crossAlign: layer['crossAlign'],
        sizingH: layer['sizingH'],
        sizingV: layer['sizingV'],
      },
    });
    // The kit and its composable variants: children that span the frame fill it, absolutely placed ones keep their place.
    // DEVIATION: the kit script sized the children of every auto layout this way; the library and application pipelines
    // never did, so it only applies in kit mode and to composable variants.
    if (ctx.compose || ctx.responsive || bc.config.mode === 'kit')
      for (const [c, cref] of kids) {
        if (!cref) continue;
        const p: Record<string, unknown> = {};
        if (c['layoutSizingH'] && (c.type !== 'text' || ctx.compose || bc.config.mode === 'kit')) p['sizingH'] = c['layoutSizingH'];
        // Texts keep the box they were captured with in own components (hugging changed the line box: a label sat lower
        // than in the app); only the kit's composable variants resize them.
        const kitLike = !!ctx.compose || bc.config.mode === 'kit';
        if (kitLike && c.type === 'text' && c['layoutSizingH'] === 'fill') p['textAutoResize'] = 'height';
        // A text in a row (a tab's label) grows with a longer override instead of wrapping at the example's width.
        // In own components a text of one line in a mapped row hugs (a longer text moves the siblings after it: the badge after a
        // title); a text that wraps keeps its width and grows in height. Elsewhere (a column) it keeps its captured box.
        else if (ctx.responsive && !kitLike && c.type === 'text' && layer['layout'] === 'horizontal') p['textAutoResize'] = singleLine(c) ? 'widthAndHeight' : 'height';
        else if (ctx.responsive && !kitLike && c.type === 'text' && layer['hugColumn']) p['textAutoResize'] = 'widthAndHeight';
        else if (kitLike && c.type === 'text' && layer['layout'] === 'horizontal') p['textAutoResize'] = 'widthAndHeight';
        if (c['layoutSizingV'] && (c.type !== 'text' || ctx.compose || bc.config.mode === 'kit')) p['sizingV'] = c['layoutSizingV'];
        if (c['layoutAbsolute']) Object.assign(p, { absolute: true, x: c.x, y: c.y });
        if (Object.keys(p).length) s.add('node.set', { ids: [cref], props: p });
      }
  }
  return { $ref: ref };
}

/**
 * The constraint of a child along one axis, from where it sits in its parent: spanning it (within 2px of both edges, or
 * wider) stretches with it, attached to the far edge only moves with that edge, else it stays at the start. A child in
 * the far half that keeps the parent's padding from the far edge (an expansion panel's chevron, 24px in from the right)
 * also belongs to that edge: left at the start, a wider panel leaves it in the middle.
 */
export function edges(pos: number, size: number, parentSize: number, start: string, end: string, both: string, centre?: string): string {
  const atStart = pos <= 2;
  const gapEnd = parentSize - (pos + size);
  const atEnd = gapEnd <= 2 || (gapEnd <= 32 && pos > parentSize / 2);
  if (atStart && atEnd) return both;
  // a block in the middle of its parent stays there when the parent is resized (only where `centre` is passed)
  if (centre && !atStart && !atEnd && Math.abs(pos - gapEnd) <= 2) return centre;
  if (atEnd && !atStart) return end;
  return start;
}
