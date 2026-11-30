import type { CacheEntry } from '../capture/cache-types';
import type { SelectorClass } from '../capture/selector-classes';
import type { StepRef } from '../io/figcraft-cli';
import { applyStyle, useVar } from './emit-common';
import { emitComponentSet } from './emit-set';
import { GAP, measure, ok, ROW_MAX, SECTION_GAP, SIDE, TOP, sectionTree, type MeasuredSection } from './geometry';
import { componentName } from './naming';
import { bottomUp } from './own-registry';
import type { BuildScript } from './script';
import type { BuildContext, BuildProject, HelperArea } from './types';
import * as path from 'node:path';

/** Helper components for slot content, in one section below a page's sections. */
export function helperArea(s: BuildScript, y: number): HelperArea {
  let ref: string | null = null;
  let x = SIDE;
  let rowY = TOP;
  let rowH = 0;
  let width = 400;
  return {
    parent() {
      if (!ref) {
        ref = s.ref();
        s.add('node.create', { type: 'section', x: 0, y, width: 400, height: 400, name: 'Slot content', select: false }, ref);
      }
      return { $ref: ref };
    },
    next(w, h) {
      if (x > SIDE && x + w > ROW_MAX) {
        x = SIDE;
        rowY += rowH + GAP;
        rowH = 0;
      }
      const at = { x, y: rowY };
      x += w + GAP;
      rowH = Math.max(rowH, h);
      width = Math.max(width, x - GAP + SIDE);
      return at;
    },
    finish() {
      if (ref) s.add('node.set', { ids: [{ $ref: ref }], props: { width, height: rowY + rowH + SIDE } });
    },
  };
}

/** A set waiting for its turn: the sets of a page are drawn bottom-up, after all its sections exist. */
export interface PendingSet {
  entry: CacheEntry;
  project: BuildProject;
  section: StepRef;
  at: { x: number; y: number };
}

/** Draws the sets of `pending` so that every set comes after the sets it embeds (they become instances). */
export function emitPending(bc: BuildContext, s: BuildScript, pending: PendingSet[], usedNames: Set<string>, scope?: string): void {
  for (const p of bottomUp(bc, pending)) emitComponentSet(bc, s, p.section, p.entry, p.project, p.at, usedNames, scope);
}

export function emitSection(bc: BuildContext, s: BuildScript, node: MeasuredSection, parent: StepRef | null, at: { x: number; y: number }, project: BuildProject, usedNames: Set<string>, scope?: string, pending?: PendingSet[]): void {
  const ref = s.ref();
  s.add(
    'node.create',
    { type: 'section', ...(parent && { parent }), x: at.x, y: at.y, width: node.width, height: node.height, name: node.name, select: false },
    ref,
  );
  s.add('node.set', {
    ids: [{ $ref: ref }],
    props: {
      fill: useVar(bc, s, parent ? bc.adapter.chrome.surfaceContainerLow : bc.adapter.chrome.surface),
      pluginData: { prismKey: `${scope ? `${project.name}/${scope}` : project.name}/section${node.key}` },
    },
  });
  // the sets wait until every section of the page exists, so that they can be drawn in dependency order
  if (!bc.config.ownInstances) {
    // layers only: the sets are drawn in place, in the order of the old pipeline
    node.sets.forEach((set, i) => emitComponentSet(bc, s, { $ref: ref }, set.entry, project, node.setShelf.pos[i], usedNames, scope));
    for (const k of node.kids) emitSection(bc, s, k, { $ref: ref }, k.at, project, usedNames, scope);
    return;
  }
  const queue = pending ?? [];
  node.sets.forEach((set, i) => queue.push({ entry: set.entry, project, section: { $ref: ref }, at: node.setShelf.pos[i] }));
  for (const k of node.kids) emitSection(bc, s, k, { $ref: ref }, k.at, project, usedNames, scope, queue);
  if (!pending) emitPending(bc, s, queue, usedNames, scope);
}

/** The classes of a project that were drawn: not left out by `only` or a skip, with at least one capture. */
export function entriesOf(bc: BuildContext, project: BuildProject): CacheEntry[] {
  return (bc.captures[project.name]?.entries ?? [])
    .filter((e) => (!bc.only || bc.only.has(e.className)) && e.captures.some(ok))
    .filter((e) => {
      const skip = bc.overrides.classes[e.className]?.skip;
      if (skip) {
        const line = `${e.className}: ${typeof skip === 'string' ? skip : 'skipped'}`;
        if (!bc.report.skipped.includes(line)) bc.report.skipped.push(line);
      }
      return !skip;
    })
    .sort((a, b) => componentName(a).localeCompare(componentName(b)));
}

/** Components and directives of a library that have no component set: they need an `@Showcase` first. */
export function missingOf(bc: BuildContext, project: BuildProject, entries: CacheEntry[]): SelectorClass[] {
  const drawn = new Set(entries.map((e) => e.className));
  return bc
    .selectorClasses(project)
    .filter((c) => !drawn.has(c.className))
    .sort((a, b) => a.selector.localeCompare(b.selector));
}

export function missingLines(bc: BuildContext, project: BuildProject, missing: SelectorClass[]): string[] {
  return missing.map((c) => {
    const skip = bc.overrides.classes[c.className]?.skip;
    const reason = (skip ? (typeof skip === 'string' ? skip : 'skipped') : undefined) ?? (bc.captures[project.name]?.entries.some((e) => e.className === c.className) ? 'showcase renders nothing' : 'no @Showcase');
    return `${c.selector.split(',')[0].trim()}  ·  ${c.className} (${c.kind})  ·  ${reason}  ·  ${c.source}`;
  });
}

/** body-small wraps at about 150 characters in 1120 px; 20 px per line plus the 4 px gap. */
export function missingHeightOf(lines: string[]): number {
  return TOP + 48 + lines.reduce((a, l) => a + 20 * Math.ceil(l.length / 140) + 4, 0) + SIDE;
}

/**
 * A note section listing what the page does not draw (selector, class, why), so a gap in the design is seen where
 * the component would be. Returns its height.
 */
export function emitMissing(bc: BuildContext, s: BuildScript, project: BuildProject, missing: SelectorClass[], y: number): number {
  const lines = missingLines(bc, project, missing);
  const width = 1200;
  const height = missingHeightOf(lines);
  const sec = s.ref();
  s.add('node.create', { type: 'section', x: 0, y, width, height, name: 'Without a showcase', select: false }, sec);
  s.add('node.set', {
    ids: [{ $ref: sec }],
    props: { fill: useVar(bc, s, bc.adapter.chrome.surfaceContainer), pluginData: { prismKey: `${project.name}/missing` } },
  });
  const col = s.ref();
  s.add(
    'node.create',
    {
      type: 'frame',
      parent: { $ref: sec },
      x: SIDE,
      y: TOP,
      width: width - SIDE * 2,
      height: 100,
      name: 'missing',
      props: { fill: 'none', clip: false, layout: 'vertical', gap: 4, sizingV: 'hug' },
      select: false,
    },
    col,
  );
  const texts: [string, string][] = [
    [bc.adapter.textStyles.titleSmall, 'Not drawn: these components and directives have no ng-prism showcase that renders something. Add one (skill ng-prism:showcase) and regenerate.'],
    ...lines.map((l): [string, string] => [bc.adapter.textStyles.bodySmall, l]),
  ];
  for (const [style, text] of texts) {
    const t = s.ref();
    s.add(
      'node.create',
      {
        type: 'text',
        parent: { $ref: col },
        width: width - SIDE * 2,
        text,
        props: { fill: useVar(bc, s, bc.adapter.chrome.onSurfaceVariant), textAutoResize: 'height' },
        select: false,
      },
      t,
    );
    applyStyle(bc, s, [{ $ref: t }], style);
  }
  return height;
}

export interface PageSelection {
  /** the classes on the page; default: every drawn class of the project */
  entries?: CacheEntry[];
  /** list the classes without a set in a note section (default true) */
  missing?: boolean;
  /** the name of the section that holds the classes directly in the library; default the library folder */
  rootName?: string;
  /** the page starts this far down (something else is drawn above); default 0 */
  y0?: number;
  /** keys the sections and sets apart from the ones of the same classes on another page (`ui/<scope>/<Class>`) */
  scope?: string;
}

/**
 * The content of a page: one section per folder, nested like the folders (a page whose classes are all in folders
 * gets them as top-level sections), a note section for the classes without a set, and the helper components of slot
 * content below. Returns the number of classes drawn.
 */
export function emitPage(bc: BuildContext, s: BuildScript, project: BuildProject, selection: PageSelection = {}): number {
  const entries = selection.entries ?? entriesOf(bc, project);
  const missing = selection.missing === false ? [] : missingOf(bc, project, entries);
  if (!entries.length && !missing.length) return 0;
  const tree = entries.length ? measure(sectionTree(selection.rootName ?? path.basename(project.root), entries)) : null;
  const flat = !!tree && !tree.entries.length;
  const sectionsHeight = !tree ? 0 : flat ? tree.kids.reduce((a, k) => a + k.height + SECTION_GAP, 0) : tree.height + SECTION_GAP;
  const missingHeight = missing.length ? missingHeightOf(missingLines(bc, project, missing)) + SECTION_GAP : 0;
  const y0 = selection.y0 ?? 0;
  s.helpers = helperArea(s, y0 + sectionsHeight + missingHeight);
  let y = y0;
  const usedNames = new Set<string>();
  const pending: PendingSet[] = [];
  if (tree && flat) {
    // A page with only nested sections gets them as top-level sections (no empty wrapper around them).
    for (const k of tree.kids) {
      emitSection(bc, s, k, null, { x: 0, y }, project, usedNames, selection.scope, pending);
      y += k.height + SECTION_GAP;
    }
  } else if (tree) {
    emitSection(bc, s, tree, null, { x: 0, y: y0 }, project, usedNames, selection.scope, pending);
    y = y0 + tree.height + SECTION_GAP;
  }
  emitPending(bc, s, pending, usedNames, selection.scope);
  if (missing.length) emitMissing(bc, s, project, missing, y);
  s.helpers.finish();
  return entries.length;
}
