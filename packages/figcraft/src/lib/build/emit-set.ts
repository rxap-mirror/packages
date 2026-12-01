import * as path from 'node:path';
import type { StepRef } from '../io/figcraft-cli';
import type { CacheEntry } from '../capture/cache-types';
import { emitLayer } from './emit-layer';
import { useVar } from './emit-common';
import { ok, setDescription, setGeometry } from './geometry';
import { clean, componentName } from './naming';
import type { BuildScript } from './script';
import type { BuildContext, BuildLayer, BuildProject } from './types';

/** `children` without the layers pinned to the window (`fixed`, serialize-dom.js), at any depth. */
export function withoutFixed(children: BuildLayer[]): BuildLayer[] {
  return children.filter((c) => !c['fixed']).map((c) => (c.children ? { ...c, children: withoutFixed(c.children) } : c));
}

/** The layers pinned to the window, at any depth, moved to the root's coordinates. */
export function fixedLayers(children: BuildLayer[], dx = 0, dy = 0): BuildLayer[] {
  return children.flatMap((c) => (c['fixed'] ? [{ ...c, x: (c.x as number) + dx, y: (c.y as number) + dy }] : fixedLayers(c.children ?? [], dx + (c.x ?? 0), dy + (c.y ?? 0))));
}

/**
 * One component set per class: a variant component per capture (named `variant=…, state=…`), combined, named like
 * the Angular selector, with a dev resource that links the source.
 */
export function emitComponentSet(
  bc: BuildContext,
  s: BuildScript,
  section: StepRef,
  entry: CacheEntry,
  project: BuildProject,
  at: { x: number; y: number },
  usedNames: Set<string>,
  /** a page that draws part of a class (Edge Cases) keys its sets apart from the page of the tier */
  scope?: string,
): void {
  const geo = setGeometry(entry);
  const stateNames = ['default', ...entry.states];
  // A set drawn for screens has a `viewport` property: `canvas` for the showcase's own captures, the viewport's name
  // for the screen captures (screens.json).
  const screened = entry.captures.some((c) => ok(c) && c.viewport);
  const outlets: NonNullable<Parameters<typeof emitLayer>[4]['outlets']> = [];
  const refs = geo.cells.map((cell) => {
    const cap = cell.cap;
    const data = bc.readCapture(project, entry, cap);
    const v = entry.variants.find((x) => x.index === cap.variant);
    const root: BuildLayer = {
      type: 'frame',
      root: true,
      name:
        `variant=${clean(v?.name ?? '') || cap.variant}, state=${clean(stateNames[cap.state === null ? 0 : cap.state + 1])}` +
        (screened ? `, viewport=${cap.viewport ? `${cap.viewport}${cap.outletFor ? ` (${cap.outletFor})` : ''}` : 'canvas'}` : ''),
      x: at.x + cell.x,
      y: at.y + cell.y,
      width: cap.width,
      height: cap.height,
      // A layout's `<router-outlet>` is an empty slot frame where the routed view goes (on top), below what the
      // layout pins to the window (its loading overlay covers the routed view in the app).
      children: [
        ...(cap.outlets?.length ? withoutFixed(data.tree.children) : data.tree.children),
        ...(cap.outlets ?? []).slice(0, 1).map(
          (o): BuildLayer => ({
            type: 'frame',
            name: 'router-outlet',
            outletSlot: true,
            outletScroll: !!o.scroll,
            x: o.x,
            y: o.y,
            width: Math.max(1, o.width),
            height: Math.max(1, o.height),
            children: [],
          }),
        ),
        ...(cap.outlets?.length ? fixedLayers(data.tree.children) : []),
      ],
      pluginData: { prismKey: `${project.name}/${entry.className}/${cap.key}`, ...(cap.derived && { derived: cap.derived.origin }) },
      description: cap.derived ? (v?.description ?? '') : (v?.template ?? ''),
    };
    const ref = emitLayer(bc, s, root, section, {
      outlets,
      owner: entry.className,
      ownerName: componentName(entry),
      helpers: s.helpers,
      dark: data.dark,
      decl: data.decl,
      backdrop: useVar(bc, s, bc.adapter.chrome.surface),
      responsive: bc.config.ownInstances && bc.config.mode !== 'kit',
    }) as StepRef;
    bc.variantRefs.set(`${entry.className}/${cap.key}`, { script: s, ref: ref.$ref });
    return ref;
  });
  const setRef = s.ref();
  s.add('component.combineVariants', { ids: refs }, setRef);
  // One slot property `router-outlet` on the set, bound to the outlet frame of every variant.
  outlets.forEach((o, i) =>
    i === 0 ? s.add('component.makeSlot', { id: o.ref, name: 'router-outlet' }) : s.add('component.bindProperty', { layer: o.ref, property: 'router-outlet', field: 'slot' }),
  );
  // The routed view is as tall as its content. Where the app scrolls it inside the layout (the sheet body's
  // `overflow-y-auto`), the outlet clips and scrolls it, so the layout's footer stays in place below; else the view
  // runs below the outlet and the page (the screen frame) scrolls.
  for (const scroll of [true, false]) {
    const ids = outlets.filter((o) => !!o.scroll === scroll).map((o) => o.ref);
    if (ids.length) s.add('node.set', { ids, props: { layout: 'vertical', sizingH: 'fixed', sizingV: 'fixed', clip: scroll, overflow: scroll ? 'vertical' : 'none' } });
  }
  let name = componentName(entry);
  if (usedNames.has(name)) name = `${name} (${entry.className})`;
  usedNames.add(name);
  s.add('node.set', {
    ids: [{ $ref: setRef }],
    props: { name, description: setDescription(entry, project), pluginData: { prismKey: `${scope ? `${project.name}/${scope}` : project.name}/${entry.className}` } },
  });
  if (bc.forge && entry.source) s.add('devResource.add', { id: { $ref: setRef }, url: `${bc.forge}/${entry.source}`, name: path.basename(entry.source) });
}
