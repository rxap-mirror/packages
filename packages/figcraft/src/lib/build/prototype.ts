// The prototype wiring of the Screens page (prototype.json), on the built file. Each link finds the text layers
// containing its text in its screen (in the overlay, on an overlay screen), keeps those inside a clickable layer
// (`clickableAround`) and puts a click on that button or link, not on the text: the whole button reacts, and a sentence
// that only names the button ("By clicking Accept All ...") never does. The click navigates to the target screen at the
// same viewport, or goes back. A link whose screen or button is missing is reported (`report.prototype.missing`) and
// left out. Two passes, as one failed lookup would roll back a batch.
import { readFigcraftDoc } from '../io/zip';
import { clickableAround } from '../util/clickable';
import type { DocNodes } from '../model/types';
import type { LinkEntry } from '../catalog/catalog';
import { catalogsOf } from './catalogs';
import type { ScreenFrame } from './emit-screens';
import { BuildScript } from './script';
import type { PostProcessContext, PostProcessor } from './types';

type NodeId = string | number;
interface FrameIds {
  frame?: NodeId;
  overlay?: NodeId;
  absent?: true;
  page: number;
}

interface Todo {
  l: LinkEntry;
  vp: { name: string; width: number };
  to?: FrameIds;
  step?: number;
  frame?: NodeId;
  page: number;
}

/** The frames of every page that drew screens, by `<route>@<viewport>`, resolved to node ids. */
function framesOf(context: PostProcessContext): Map<string, FrameIds> {
  const out = new Map<string, FrameIds>();
  context.pages.forEach(({ script, ids }, page) => {
    const frames = script.data['frames'] as Map<string, ScreenFrame> | undefined;
    for (const [key, f] of frames ?? [])
      out.set(key, f.absent ? { absent: true, page } : { frame: f.frame !== undefined ? ids.get(f.frame) : undefined, overlay: f.overlay !== undefined ? ids.get(f.overlay) : undefined, page });
  });
  return out;
}

export const wirePrototype: PostProcessor = {
  name: 'wirePrototype',
  async run(context: PostProcessContext): Promise<void> {
    const { bc, file, cli } = context;
    const frames = framesOf(context);
    if (!frames.size) return;
    const project = bc.projects[0];
    const { prototype, screens } = catalogsOf(bc, project);
    const { flows = [], links = [] } = prototype;
    if (!flows.length && !links.length) return;
    const viewports = screens.viewports;
    const report = (bc.report.prototype = { links: 0, flows: 0, missing: [] as string[] });
    const todo: Todo[] = [];
    // `select`: a page is selected before the steps that work on its frames.
    const select = (s: BuildScript, state: { page: number }, page: number) => {
      if (state.page !== page) s.add('page.select', { index: page });
      state.page = page;
    };
    const find = new BuildScript('prototype-find');
    const findPage = { page: -1 };
    // `on` may list several screens; in `to`, `{on}` is the screen the click is on (`{on} + app-menu`) and `{base}`
    // the route under its overlay (a dialog's Close).
    const expanded = links.flatMap((l) =>
      ([] as string[]).concat(l.on).map((on) => ({
        ...l,
        on,
        to: l.to?.split('{on}').join(on).split('{base}').join(on.split(' + ')[0]),
      })),
    );
    for (const vp of viewports)
      for (const l of expanded) {
        // `viewport`: the link exists at that viewport only (the table of contents is wide-only).
        if (l.viewport && l.viewport !== vp.name) continue;
        const from = frames.get(`${l.on}@${vp.name}`);
        // The screen is not drawn at this viewport on purpose (screens.json `viewports`).
        if (from?.absent) continue;
        const to = l.back || l.stay || l.url ? from : frames.get(`${l.to}@${vp.name}`);
        if (!from?.frame || !to?.frame) {
          report.missing.push(`${l.on} @${vp.name} -> ${l.back ? 'back' : (l.to ?? l.url ?? 'stay')}: no such screen`);
          continue;
        }
        // `after`: the screen moves on by itself (an archive loading), a delay on the frame, no button.
        if (l.after) {
          todo.push({ l, vp, to, frame: from.frame, page: from.page });
          continue;
        }
        select(find, findPage, from.page);
        todo.push({ l, vp, to, step: find.steps.length, page: from.page });
        // `backdrop`: a click beside the overlay, on its backdrop (a dialog without a button of its own).
        find.add(
          'node.find',
          l.backdrop
            ? { root: from.overlay, name: 'cdk-overlay-backdrop', limit: 1 }
            : // `layer`: a control without text (a colour input's swatch), by its layer's name.
              l.layer
              ? { root: from.overlay ?? from.frame, name: l.layer, limit: 200 }
              : { root: l.scope === 'screen' ? from.frame : (from.overlay ?? from.frame), text: l.text, type: 'TEXT', limit: 200 },
        );
      }
    const found = await cli.run(find.steps, { in: file, out: file, label: 'prototype-find' });
    const N = readFigcraftDoc<{ nodes: DocNodes }>(file).nodes;
    const wire = new BuildScript('prototype-wire');
    const wirePage = { page: -1 };
    const wired = new Set<NodeId>();
    const firstPage = Math.min(...[...frames.values()].map((f) => f.page));
    select(wire, wirePage, firstPage);
    for (const vp of viewports)
      for (const f of flows) {
        const at = frames.get(`${f.route}@${vp.name}`);
        if (!at?.frame) continue;
        select(wire, wirePage, at.page);
        wire.add('proto.flow.add', { start: at.frame, name: `${f.name} ${vp.width}` });
        report.flows++;
      }
    for (const t of todo) {
      select(wire, wirePage, t.page);
      if (t.frame !== undefined) {
        wire.add('proto.interaction.add', { id: t.frame, trigger: { type: 'afterDelay', ms: t.l.after }, action: { type: 'navigate', dest: t.to?.frame }, transition: { type: 'instant' } });
        report.links++;
        continue;
      }
      // `exact`: the whole text, not a part of it (a toggle's "L" is not the "L" of "Upload Logo").
      const texts = (((found[t.step as number]?.result as { ids?: NodeId[] } | undefined)?.ids ?? []) as NodeId[]).filter((tx) => !t.l.exact || (N[tx] as { characters?: string } | undefined)?.characters?.trim() === t.l.text);
      const buttons: NodeId[] = t.l.backdrop ? texts : [...new Set(texts.map((tx) => clickableAround(N, String(tx))?.id).filter((b): b is string => b !== undefined))];
      // `nth: "all"`: every button with the text (a list of rows, each chapter's expand arrow).
      const ids = t.l.nth === 'all' ? buttons : [buttons[t.l.nth ?? 0]];
      if (ids[0] === undefined) {
        report.missing.push(
          `${t.l.on} @${t.vp.name}: ${t.l.backdrop ? 'no backdrop' : t.l.layer ? `no layer "${t.l.layer}"` : `${texts.length ? 'no button or link with' : 'no'} text "${t.l.text}"`}`,
        );
        continue;
      }
      for (const id of ids) {
        // One click per button: the first link that reaches it wins (a specific link before a general one).
        if (wired.has(id)) continue;
        wired.add(id);
        // `stay`: the click navigates to its own screen: the button reacts, the screen stays. Its `effect` says why
        // that is right (`outside`: a download, the print dialog, the clipboard, a new tab; `same`: the app shows
        // this screen again), kept as plugin data `stay` for verify; without one the button leads nowhere.
        if (t.l.stay) wire.add('node.set', { ids: [id], props: { pluginData: { stay: `${t.l.effect ?? 'none'}: ${t.l.why ?? ''}` } } });
        wire.add('proto.interaction.add', {
          id,
          trigger: { type: 'onClick' },
          ...(t.l.back
            ? { action: { type: 'back' } }
            : t.l.url
              ? { action: { type: 'openUrl', url: t.l.url } }
              : { action: { type: 'navigate', dest: t.to?.frame }, transition: { type: 'instant' } }),
        });
        report.links++;
      }
    }
    await cli.run(wire.steps, { in: file, out: file, label: 'prototype-wire' });
    bc.log(`[figcraft-build] prototype: ${report.links} links, ${report.flows} flows`);
    for (const m of report.missing) bc.warn(`[figcraft-build] WARNING prototype link left out: ${m}`);
  },
};
