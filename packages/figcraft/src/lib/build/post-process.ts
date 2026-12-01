// What runs on the finished pages: the colours of imported svgs are bound to tokens (their layers are only known after
// the commands ran), and the kit components FigCraft copies into the file are laid out.
import * as fs from 'node:fs';
import { Script, type FigcraftCli, type ScriptStep } from '../io/figcraft-cli';
import { readFigcraftDoc } from '../io/zip';
import type { Rgba } from '../model/types';
import { hexa } from '../tokens/token-model';
import { rawColor, useVar } from './emit-common';
import { cssRgb, toRgba } from './naming';
import type { PostProcessContext, PostProcessor } from './types';

interface ColorEntry {
  paint?: { type?: string; color?: string | { r: number; g: number; b: number; a?: number }; opacity?: number };
  targets?: unknown[];
}

const parseHex = (c: string, opacity: number): Rgba => ({
  r: parseInt(c.slice(1, 3), 16),
  g: parseInt(c.slice(3, 5), 16),
  b: parseInt(c.slice(5, 7), 16),
  a: (c.length === 9 ? parseInt(c.slice(7, 9), 16) / 255 : 1) * opacity,
});

/** Imported SVGs (icons): bind their colours (read back with selection.colors) to the declared tokens. */
export const bindSvgColors: PostProcessor = {
  name: 'bindSvgColors',
  async run({ bc, file, cli, svgs }: PostProcessContext): Promise<void> {
    if (!svgs.length) return;
    const q = new Script('svg-colors');
    for (const j of svgs) q.add('selection.colors', { ids: [j.id] });
    const res = await cli.run(q.steps, { in: file, label: 'svg-colors' });
    const bind = new Script('svg-bind');
    let n = 0;
    svgs.forEach((j, i) => {
      const lights = [...j.markup.matchAll(/(?<![\w-])(fill|stroke):\s*([^;"]+)/gi)].map((m) => m[2].trim());
      const byLight = new Map<string, { dark: string | null | undefined; decl: string | null | undefined }>();
      lights.forEach((l, k) => {
        const key = cssRgb(l);
        if (key && !byLight.has(key)) byLight.set(key, { dark: j.dark[k], decl: j.decl[k] });
      });
      const colors = ((res[i]?.result as { colors?: ColorEntry[] } | undefined)?.colors ?? []) as ColorEntry[];
      for (const c of colors) {
        const p = c.paint;
        if (!p || p.type !== 'solid') continue;
        const c0 = p.color;
        if (c0 === undefined) continue;
        const light: Rgba =
          typeof c0 === 'string'
            ? parseHex(c0, p.opacity ?? 1)
            : { r: Math.round(c0.r * 255), g: Math.round(c0.g * 255), b: Math.round(c0.b * 255), a: (c0.a ?? 1) * (p.opacity ?? 1) };
        const hit = byLight.get(`${light.r},${light.g},${light.b}`);
        const dark = hit?.dark && cssRgb(hit.dark) ? toRgba(hit.dark) : null;
        const decl = hit?.decl && /currentcolor/i.test(hit.decl) ? j.current : hit?.decl;
        const r = bc.tokens.color(decl, j.current, light, dark, 'fill');
        if ('var' in r) {
          useVar(bc, bind, r.var);
          bind.add('selection.bindColorVariable', { targets: c.targets, variable: r.var });
          n++;
        } else rawColor(bc, j.owner, light);
      }
    });
    if (n) await cli.run(bind.steps, { in: file, out: file, label: 'svg-bind' });
  },
};

/**
 * FigCraft puts its copy of every imported kit component on the "Library components" page at the place the component
 * has in the kit, and the kit spreads them over several pages: on the one page here they lay on top of each other.
 * Laid out in rows by name instead, 80px apart, so a designer can find and read each.
 */
// DEVIATION: the old library build did not arrange the page (it imported no kit components); the viewer copy does,
// and a library whose captures hold instances of the kit's composable sets needs it as well.
export async function arrangeLibraryPage(cli: FigcraftCli, file: string, warn?: (message: string) => void): Promise<void> {
  const doc = readFigcraftDoc<{ nodes: Record<string, { id: string; type: string; name: string; children?: string[]; width: number; height: number }> }>(file);
  const page = Object.values(doc.nodes).find((n) => n.type === 'page' && n.name === 'Library components');
  if (!page?.children?.length) return;
  const items = page.children
    .map((id) => doc.nodes[id])
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  const GAP_LIB = 80;
  const ROW = 2400;
  const s = new Script('library-arrange');
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const n of items) {
    if (x > 0 && x + n.width > ROW) {
      x = 0;
      y += rowH + GAP_LIB;
      rowH = 0;
    }
    s.add('node.set', { ids: [n.id], props: { x, y } });
    x += n.width + GAP_LIB;
    rowH = Math.max(rowH, n.height);
  }
  try {
    await cli.run(s.steps, { in: file, out: file, label: 'library-arrange' });
  } catch (e) {
    // Newer FigCraft versions refuse to move the copies of library components. The page only needs tidying; the
    // design is complete without it.
    warn?.(`the Library components page was not arranged: ${(e as Error).message.split('\n').pop()}`);
  }
}

/**
 * The texts of kit instances inside own instances (a form field's value, a button's label) are properties of the nested
 * instance. Found by its name, set with `instance.setProperties` in one batch that goes on when one is not found.
 */
async function applyKitInstanceTexts({ bc, file, cli, pages }: PostProcessContext): Promise<void> {
  const jobs = pages.flatMap((p) => p.script.ownProps.flatMap((j) => (p.ids.get(j.ref) !== undefined ? [{ ...j, id: p.ids.get(j.ref) as string | number }] : [])));
  if (!jobs.length) return;
  const find = new Script('own-props-find');
  const lookups = new Map<string, string>();
  for (const j of jobs) {
    const key = `${j.id}\u0000${j.name.toLowerCase()}`;
    if (lookups.has(key)) continue;
    const as = find.ref();
    lookups.set(key, as);
    find.add('node.find', { root: j.id, type: 'INSTANCE', name: j.name, limit: 1000 }, as);
  }
  const found = await cli.run(find.steps, { in: file, label: 'own-props-find' });
  const idsOf = new Map<string, (string | number)[]>();
  for (const r of found) if (r.as) idsOf.set(r.as, ((r.result as { ids?: (string | number)[] } | undefined)?.ids ?? []));
  const commands: ScriptStep[] = [];
  const colorJobs: { id: string | number; prop: string; color: unknown }[] = [];
  let missing = 0;
  for (const j of jobs) {
    const id = idsOf.get(lookups.get(`${j.id}\u0000${j.name.toLowerCase()}`) as string)?.[j.nth];
    if (id === undefined) {
      missing++;
      continue;
    }
    if (Object.keys(j.properties).length) commands.push({ command: 'instance.setProperties', params: { ids: [id], properties: j.properties } });
    if (j.size) commands.push({ command: 'node.set', params: { ids: [id], props: { width: j.size.width, height: j.size.height } } });
    for (const [prop, color] of Object.entries(j.iconColors ?? {})) colorJobs.push({ id, prop, color });
  }
  if (commands.length) await cli.run([{ command: 'command.batch', params: { onError: 'continue', commands } }], { in: file, out: file, label: 'own-props' });
  // the colours of icons: the text layer named like the property inside the kit instance gets the fill
  if (colorJobs.length) {
    const finds = new Script('own-colors-find');
    const asOf = colorJobs.map((c) => {
      const as = finds.ref();
      finds.add('node.find', { root: c.id, name: c.prop, type: 'TEXT', limit: 1 }, as);
      return as;
    });
    const hits = await cli.run(finds.steps, { in: file, label: 'own-colors-find' });
    const byAs = new Map(hits.filter((r) => r.as).map((r) => [r.as as string, ((r.result as { ids?: (string | number)[] } | undefined)?.ids ?? [])[0]]));
    const sets: ScriptStep[] = colorJobs.flatMap((c, i) => {
      const t = byAs.get(asOf[i]);
      return t === undefined ? [] : [{ command: 'node.set', params: { ids: [t], props: { fill: hexa(c.color as never) } } }];
    });
    if (sets.length) await cli.run([{ command: 'command.batch', params: { onError: 'continue', commands: sets } }], { in: file, out: file, label: 'own-colors' });
  }
  const state = (bc.report.ownInstances ??= { instances: 0, mismatches: [], layerCopies: [], textsUnpaired: [], derived: [] });
  if (missing) state.textsUnpaired.push(`${missing} kit instance text(s) found no instance to change`);
  bc.log(`[figcraft-build] ${commands.length} kit instance text(s) of own instances${missing ? `, ${missing} not found` : ''}`);
}

/**
 * The pictures of own instances that show another raster than their variant (an `img`, the QR canvas): the image fill of the
 * layer inside the instance is an override like a text. `image.place` with a `target` adds the picture on top of the fills, the
 * variant's own is removed after it (the main component keeps it).
 */
async function applyOwnPictures({ bc, file, cli, pages }: PostProcessContext): Promise<void> {
  const jobs = pages.flatMap((p) => p.script.ownPictures.flatMap((j) => (p.ids.get(j.ref) !== undefined ? [{ ...j, id: p.ids.get(j.ref) as string | number }] : [])));
  if (!jobs.length) return;
  const find = new Script('own-pictures-find');
  const asOf = jobs.map((j) => {
    const as = find.ref();
    find.add('node.find', { root: j.id, type: 'RECTANGLE', name: j.name, limit: 1000 }, as);
    return as;
  });
  const found = await cli.run(find.steps, { in: file, label: 'own-pictures-find' });
  const idsOf = new Map<string, (string | number)[]>();
  for (const r of found) if (r.as) idsOf.set(r.as, (r.result as { ids?: (string | number)[] } | undefined)?.ids ?? []);
  const commands: ScriptStep[] = [];
  let missing = 0;
  for (const [i, j] of jobs.entries()) {
    const target = idsOf.get(asOf[i])?.[j.nth];
    const path = j.file.startsWith('/') ? j.file : `${bc.imagesDir}/${j.file}`;
    if (target === undefined || !fs.existsSync(path)) {
      missing++;
      continue;
    }
    commands.push({ command: 'image.place', params: { path, target, mode: /contain|scale-down/.test(j.fit ?? '') ? 'fit' : 'fill' } });
    commands.push({ command: 'fill.remove', params: { ids: [target], index: 0 } });
  }
  if (commands.length) await cli.run([{ command: 'command.batch', params: { onError: 'continue', commands } }], { in: file, out: file, label: 'own-pictures' });
  const state = (bc.report.ownInstances ??= { instances: 0, mismatches: [], layerCopies: [], textsUnpaired: [], derived: [] });
  if (missing) state.textsUnpaired.push(`${missing} picture(s) of own instances found no layer to change`);
  bc.log(`[figcraft-build] ${commands.length / 2} picture(s) of own instances${missing ? `, ${missing} not found` : ''}`);
}

/**
 * The texts of own instances that differ from the variant's (decision 6). Found by the text the variant shows (the texts of a
 * node are not the captured text layers: kit instances hold more), set in one batch that goes on when a text is not found.
 */
export const applyOwnTexts: PostProcessor = {
  name: 'applyOwnTexts',
  async run({ bc, file, cli, pages }: PostProcessContext): Promise<void> {
    await applyKitInstanceTexts({ bc, file, cli, pages } as PostProcessContext);
    await applyOwnPictures({ bc, file, cli, pages } as PostProcessContext);
    const jobs = pages.flatMap((p) => p.script.ownTexts.flatMap((j) => (p.ids.get(j.ref) !== undefined ? [{ ...j, id: p.ids.get(j.ref) as string | number }] : [])));
    if (!jobs.length) return;
    const find = new Script('own-texts-find');
    const lookups = new Map<string, string>();
    for (const j of jobs) {
      const key = `${j.id}\u0000${j.from.toLowerCase()}`;
      if (lookups.has(key)) continue;
      const as = find.ref();
      lookups.set(key, as);
      find.add('node.find', { root: j.id, type: 'TEXT', text: j.from, limit: 1000 }, as);
    }
    const found = await cli.run(find.steps, { in: file, label: 'own-texts-find' });
    const idsOf = new Map<string, (string | number)[]>();
    for (const r of found) if (r.as) idsOf.set(r.as, ((r.result as { ids?: (string | number)[] } | undefined)?.ids ?? []));
    const commands: ScriptStep[] = [];
    let missing = 0;
    for (const j of jobs) {
      const id = idsOf.get(lookups.get(`${j.id}\u0000${j.from.toLowerCase()}`) as string)?.[j.nth];
      if (id === undefined) {
        missing++;
        continue;
      }
      commands.push({ command: 'node.set', params: { ids: [id], props: { characters: j.to } } });
    }
    if (commands.length) await cli.run([{ command: 'command.batch', params: { onError: 'continue', commands } }], { in: file, out: file, label: 'own-texts' });
    const state = (bc.report.ownInstances ??= { instances: 0, mismatches: [], layerCopies: [], textsUnpaired: [], derived: [] });
    if (missing) state.textsUnpaired.push(`${missing} text override(s) found no text to change`);
    bc.log(`[figcraft-build] ${commands.length} text override(s) of own instances${missing ? `, ${missing} not found` : ''}`);
  },
};

/** The processors every build runs, in this order, before the ones of the options. */
export const BUILTIN_POST_PROCESSORS: PostProcessor[] = [bindSvgColors, applyOwnTexts];
