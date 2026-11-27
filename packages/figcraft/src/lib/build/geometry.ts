// The canvas arrangement of the generated pages (figcraft-design rule 6a): rows 80 px apart, 40 px side padding,
// 80 px below the section top, sections 160 px apart. Variants inside a set: 24 px apart, 20 px set padding.
// Pure: nothing here talks to FigCraft.
import type { CacheEntry, CaptureRecord } from '../capture/cache-types';

export const GAP = 80;
export const SIDE = 40;
export const TOP = 80;
export const SECTION_GAP = 160;
export const ROW_MAX = 2400;
export const VGAP = 24;
export const SET_PAD = 20;

/** A capture that was drawn: not failed, empty or excluded by its showcase. */
export const ok = (c: CaptureRecord): boolean => !c.error && !c.empty && !c.excluded;

export interface Cell {
  cap: CaptureRecord;
  x: number;
  y: number;
}

export interface SetGeometry {
  cells: Cell[];
  width: number;
  height: number;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/**
 * One row per variant, one column per state.
 *
 * A capture that carries a label (`<variant>@<viewport>:<label>`, an overlay or a level the reader acted on) is a
 * variant of its own and needs its own row, or it lands exactly on the unlabelled one. Rows are also split by
 * viewport for screen captures.
 */
// DEVIATION: the rows are keyed by variant, viewport and label (the viewer copy's fix); the old rxap build keyed by
// variant only. Library captures have neither a viewport nor a label, so the library layout is unchanged.
export function setGeometry(entry: CacheEntry): SetGeometry {
  const caps = entry.captures.filter(ok);
  const states = [null, ...entry.states.map((_, i) => i)].filter((st) => caps.some((c) => c.state === st));
  const rowOf = (c: CaptureRecord) => `${c.variant}@${c.viewport ?? ''}:${c.outletFor ?? ''}`;
  const rows = [...new Set(caps.map(rowOf))];
  const colW = states.map((st) => Math.max(...caps.filter((c) => c.state === st).map((c) => c.width as number)));
  const rowH = rows.map((r) => Math.max(...caps.filter((c) => rowOf(c) === r).map((c) => c.height as number)));
  const cells = caps.map((c) => {
    const col = states.indexOf(c.state);
    const row = rows.indexOf(rowOf(c));
    return {
      cap: c,
      x: SET_PAD + colW.slice(0, col).reduce((a, b) => a + b + VGAP, 0),
      y: SET_PAD + rowH.slice(0, row).reduce((a, b) => a + b + VGAP, 0),
    };
  });
  return {
    cells,
    width: SET_PAD * 2 + sum(colW) + VGAP * (colW.length - 1),
    height: SET_PAD * 2 + sum(rowH) + VGAP * (rowH.length - 1),
  };
}

export interface Box {
  width: number;
  height: number;
}

/** Items left to right, wrapping below the tallest of the row once a row would pass ROW_MAX. */
export function shelf(items: Box[], startY: number): { pos: { x: number; y: number }[]; width: number; height: number } {
  let x = SIDE;
  let y = startY;
  let rowH = 0;
  let width = 0;
  const pos = items.map((it) => {
    if (x > SIDE && x + it.width > ROW_MAX) {
      x = SIDE;
      y += rowH + GAP;
      rowH = 0;
    }
    const p = { x, y };
    x += it.width + GAP;
    rowH = Math.max(rowH, it.height);
    width = Math.max(width, x - GAP);
    return p;
  });
  return { pos, width: width + SIDE, height: y + rowH - startY };
}

/** The description of a component set: what it is, how to import it, its selector, variants and parts. */
export function setDescription(entry: CacheEntry, project: { packageName: string }): string {
  const kind = entry.kind === 'directive' ? 'Directive' : 'Component';
  const lines = [`${entry.className} · ${kind} · import from '${project.packageName}'`];
  if (entry.selector) lines.push(`Selector: ${entry.selector}`);
  if (entry.description) lines.push('', entry.description);
  const described = entry.variants.filter((v) => v.description);
  if (described.length) {
    lines.push('', 'Variants:');
    for (const v of described) lines.push(`- ${v.name}: ${v.description}`);
  }
  if (entry.parts.length)
    lines.push('', `Parts: ${entry.parts.map((p) => `${p.selector ?? p.className} (${p.className})`).join(', ')}`);
  return lines.join('\n');
}

export interface SectionNode {
  name: string;
  key: string;
  entries: CacheEntry[];
  children: Map<string, SectionNode>;
}

/** A measured section: its sets in a shelf at the top, its nested sections stacked below. */
export interface MeasuredSection extends SectionNode {
  sets: ({ entry: CacheEntry } & SetGeometry)[];
  setShelf: ReturnType<typeof shelf>;
  kids: MeasuredSection[];
  /** position inside the parent section (nested sections only) */
  at: { x: number; y: number };
  width: number;
  height: number;
}

/** The section tree of a page: one node per folder, holding the classes of that folder. */
export function sectionTree(rootName: string, entries: CacheEntry[]): SectionNode {
  const root: SectionNode = { name: rootName, key: '', entries: [], children: new Map() };
  for (const e of entries) {
    let node = root;
    for (const part of e.sections) {
      let next = node.children.get(part);
      if (!next) {
        next = { name: part, key: `${node.key}/${part}`, entries: [], children: new Map() };
        node.children.set(part, next);
      }
      node = next;
    }
    node.entries.push(e);
  }
  return root;
}

/** Sizes a section (and its nested ones): sets in a shelf at the top, nested sections stacked below. */
export function measure(node: SectionNode): MeasuredSection {
  const sets = node.entries.map((e) => ({ entry: e, ...setGeometry(e) }));
  const setShelf = shelf(sets, TOP);
  let y = sets.length ? TOP + setShelf.height + GAP : TOP;
  let width = sets.length ? setShelf.width : 400;
  const kids = [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map(measure);
  for (const k of kids) {
    k.at = { x: SIDE, y };
    y += k.height + GAP;
    width = Math.max(width, k.width + SIDE * 2);
  }
  return Object.assign(node, { sets, setShelf, kids, at: { x: 0, y: 0 }, width, height: y - GAP + SIDE });
}
