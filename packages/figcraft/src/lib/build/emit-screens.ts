// The Screens page (and the screens of the Edge Cases page): per route and viewport a frame that holds the root layout,
// each chain level inserted into the `router-outlet` slot of the level above, overlays on top. The frames hold no
// layers of their own: they instance the variants the earlier pages drew (`bc.variantIds`).
import { useVar } from './emit-common';
import { catalogsOf } from './catalogs';
import { GAP, SECTION_GAP, SIDE } from './geometry';
import type { BuildScript } from './script';
import type { BuildContext, BuildProject } from './types';
import type { ChainLevel, OverlayEntry, ScreenEntry } from '../catalog/catalog';

/** The frame of a screen at a viewport, by node-creating step (`as`); the overlay's instance when it has one. */
export interface ScreenFrame {
  frame?: string;
  overlay?: string;
  /** the screen is not drawn at this viewport on purpose */
  absent?: true;
  /** the index of the page the frame is on (set by the application mode, for the prototype wiring) */
  page?: number;
}

type ScreenItem = Omit<ScreenEntry, 'group' | 'chain'> & { group: string; chain: ChainLevel[]; overlay?: OverlayEntry };

/** The screens of a page: `screens` the regular ones and the overlays, `edge` those marked `edgeCase`. */
export function screensOf(bc: BuildContext, project: BuildProject, which: 'screens' | 'edge'): ScreenItem[] {
  const { screens, overlays } = catalogsOf(bc, project).screens;
  const live = screens.filter((x) => !x.removed);
  if (which === 'edge') return live.filter((x) => x.edgeCase).map((x) => ({ ...x, group: x.group ?? 'edge' }));
  return [
    ...live.filter((x) => !x.edgeCase).map((x) => ({ ...x, group: x.group ?? 'screens' })),
    // An overlay screen is its route's screen with the opened overlay on top (group `overlays`).
    ...overlays.flatMap((o) => ([] as string[]).concat(o.over).map((over): ScreenItem => ({ route: `${over} + ${o.name}`, group: 'overlays', chain: [], overlay: o }))),
  ];
}

/**
 * Draws the screens as sections per group, one row per screen and one column per viewport; returns the number of screens
 * and the height of the sections (the page's other content starts below).
 */
export function emitScreens(bc: BuildContext, s: BuildScript, project: BuildProject, which: 'screens' | 'edge', y0 = 0): { count: number; height: number } {
  const cat = catalogsOf(bc, project);
  const viewports = cat.screens.viewports;
  const screens = screensOf(bc, project, which);
  const frames = (s.data['frames'] ??= new Map<string, ScreenFrame>()) as Map<string, ScreenFrame>;
  bc.report.screens ??= { drawn: [], missing: [] };
  const report = bc.report.screens;
  if (!screens.length || !viewports.length) return { count: 0, height: 0 };
  const rowH = Math.max(...viewports.map((v) => v.height));
  const rowW = viewports.reduce((a, v) => a + v.width, 0) + GAP * (viewports.length - 1);
  const surface = (): ReturnType<typeof useVar> => useVar(bc, s, bc.adapter.chrome.surface);
  let y = y0;
  for (const group of [...new Set(screens.map((x) => x.group))]) {
    const list = screens.filter((x) => x.group === group);
    const sec = s.ref();
    const height = SIDE * 2 + list.length * rowH + (list.length - 1) * GAP;
    s.add('node.create', { type: 'section', x: 0, y, width: SIDE * 2 + rowW, height, name: group, select: false }, sec);
    s.add('node.set', {
      ids: [{ $ref: sec }],
      props: { fill: surface(), pluginData: { prismKey: `${project.name}/screens/${which === 'edge' ? 'edge/' : ''}${group}` } },
    });
    list.forEach((sc, row) => {
      let x = SIDE;
      for (const vp of viewports) {
        // A state only one viewport reaches (screens.json `viewports`) leaves the other column empty.
        if (sc.viewports && !sc.viewports.includes(vp.name)) {
          frames.set(`${sc.route}@${vp.name}`, { absent: true });
          x += vp.width + GAP;
          continue;
        }
        const name = `${sc.route} @ ${vp.width}x${vp.height}`;
        const cap = cat.captured.find((c) => c.route === sc.route && c.viewport === vp.name);
        const levels = [...(cap?.levels ?? sc.chain.map((l) => ({ class: l.class, key: null as string | null }))), ...(sc.overlay ? [cap?.overlay ?? { class: sc.route, key: null as string | null }] : [])];
        const ids = levels.map((l) => bc.variantIds.get(`${l.class}/${l.key}`));
        const frame = s.ref();
        s.add(
          'node.create',
          { type: 'frame', parent: { $ref: sec }, x, y: SIDE + row * (rowH + GAP), width: vp.width, height: vp.height, name, props: { clip: true, overflow: sc.overlay ? 'none' : 'vertical' }, select: false },
          frame,
        );
        s.add('node.set', { ids: [{ $ref: frame }], props: { fill: surface(), pluginData: { prismKey: `${project.name}/screen/${sc.route}@${vp.name}` } } });
        x += vp.width + GAP;
        const entry: ScreenFrame = { frame };
        frames.set(`${sc.route}@${vp.name}`, entry);
        const missing = levels.filter((_, i) => ids[i] === undefined);
        if (missing.length) {
          report.missing.push(`${name}: no capture of ${missing.map((l) => l.class).join(', ')}`);
          continue;
        }
        const chainIds = sc.overlay ? ids.slice(0, -1) : ids;
        if (sc.overlay) {
          const ov = s.ref();
          // Where the level it opened in sits on the screen (the capture).
          s.add('instance.create', { component: ids[ids.length - 1], parent: { $ref: frame }, x: cap?.overlay?.x ?? 0, y: cap?.overlay?.y ?? 0 }, ov);
          entry.overlay = ov;
        }
        let inst = s.ref();
        // The overlay is created first; the chain is sent to the back so the page lies under it.
        s.add('instance.create', { component: chainIds[0], parent: { $ref: frame }, x: 0, y: 0 }, inst);
        if (sc.overlay) s.add('arrange.back', { ids: [{ $ref: inst }] });
        for (const id of chainIds.slice(1)) {
          const next = s.ref();
          s.add('instance.slotInsert', { id: { $ref: inst }, slot: 'router-outlet', component: id }, next);
          inst = next;
        }
        report.drawn.push(name);
      }
    });
    y += height + SECTION_GAP;
  }
  return { count: screens.length, height: y - y0 };
}
