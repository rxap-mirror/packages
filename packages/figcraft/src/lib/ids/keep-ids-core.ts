// The pure part of `keepIds`: matching the nodes and assets of a rebuilt document to the previous one,
// renumbering, and carrying hand-drawn pages over. No file access; see `keep-ids.ts` for the zip handling.

import { childToken, diffManifest } from '../changes/manifest';
import { pageOfNode } from '../util/ancestry';

type Json = any;

/** A saved FigCraft document (`document.json`), typed as far as the pipeline touches it. */
export interface FigDoc {
  nodes: Record<string, Json>;
  pages: string[];
  next_id: number;
  current_page?: string;
  variables: {
    collections: { id: string; name: string; modes: { id: string; name: string }[] }[];
    variables: { id: string; name: string; collection: string }[];
  };
  styles: { id: string; name: string; type: string }[];
  libraries?: { components?: LibraryEntry[]; [k: string]: Json };
  imageIndex?: { hash: string }[];
  comments?: Json[];
  [key: string]: Json;
}

export interface LibraryEntry {
  library: string;
  key: string;
  root: string;
  ids?: Record<string, string>;
}

/** A layer of the previous file to put under a node of the rebuilt one (a layer drawn by hand into a generated container). */
export interface Graft {
  /** the layer's id in the previous file (its subtree comes along) */
  root: string;
  /** the id of the container in the rebuilt file (after renumbering: the id it had before) */
  parent: string;
  /** the place among the container's children; default last */
  index?: number;
}

/** A generated layer a designer deleted: what is to be removed from `container` of the rebuilt file. */
export interface Deletion {
  container: string;
  /** the first 8 characters of the layer's marker (`ManifestEntry`) */
  hash: string;
  type: string;
  name: string;
}

export interface CarryStats {
  pages: string[];
  layers: number;
  dangling: string[];
  /** top-level layers drawn by hand on a generated page, as `<page> / <name>` */
  frames: string[];
  /** what happened to the `grafts` */
  grafted: { kept: Graft[]; dropped: Graft[] };
}

/**
 * A node's own `prismKey`. An instance and every layer inside one (`source`) carry the plugin data of their main
 * component, so they share its key: they are matched like unkeyed layers.
 */
const keyOf = (n: Json): string | undefined => (n.type === 'instance' || 'source' in n ? undefined : n.plugin_data?.prismKey);

/**
 * new node id -> old node id. The layers of `reserved` (and everything below them) are never matched: they are carried
 * over as they are (hand-drawn layers), so a generated layer must not take their id.
 */
export function matchNodes(prev: FigDoc, next: FigDoc, reserved: Iterable<string> = []): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const id of reserved) for (const sub of subtree(prev, id)) used.add(prev.nodes[sub].id);
  const take = (n: Json, o: Json) => {
    map.set(n.id, o.id);
    used.add(o.id);
  };
  // A key is not always unique (a section of the same name on two pages): all of them, the one on the same page first.
  const byKey = new Map<string, Json[]>();
  for (const o of Object.values(prev.nodes)) if (keyOf(o) && !used.has(o.id)) byKey.set(keyOf(o) as string, [...(byKey.get(keyOf(o) as string) ?? []), o]);
  const prevPageName = new Map<string, string | undefined>();
  const pageNameOf = (o: Json): string | undefined => {
    if (!prevPageName.has(o.id)) prevPageName.set(o.id, pageOfNode(prev.nodes as never, o.id)?.name);
    return prevPageName.get(o.id);
  };

  const walk = (nId: string, oId: string | undefined, pageName: string) => {
    const n = next.nodes[nId];
    const o = oId === undefined ? undefined : prev.nodes[oId];
    const kids: string[] = n.children ?? [];
    const free: Json[] = ((o?.children ?? []) as string[]).map((id) => prev.nodes[id]).filter((c) => c && !used.has(c.id));
    const pick = (pred: (o2: Json) => boolean) => {
      const i = free.findIndex(pred);
      return i < 0 ? undefined : free.splice(i, 1)[0];
    };
    const pairs = new Map<string, Json>();
    // 1. prismKey anywhere in the old file (a component may move to another page or section).
    for (const id of kids) {
      const c = next.nodes[id];
      const candidates = (keyOf(c) ? (byKey.get(keyOf(c) as string) ?? []) : []).filter((o3) => !used.has(o3.id) && o3.type === c.type);
      const o2 = candidates.find((o3) => pageNameOf(o3) === pageName) ?? candidates[0];
      if (o2) {
        pairs.set(id, o2);
        take(c, o2);
        const k = free.indexOf(o2);
        if (k >= 0) free.splice(k, 1);
      }
    }
    // 2. same type and name, 3. same type in order (a text layer whose label changed).
    const passes: ((c: Json) => (o2: Json) => boolean)[] = [
      (c) => (o2) => o2.type === c.type && o2.name === c.name && !keyOf(o2),
      (c) => (o2) => o2.type === c.type && !keyOf(o2),
    ];
    for (const pass of passes) {
      for (const id of kids) {
        const c = next.nodes[id];
        if (pairs.has(id) || keyOf(c)) continue;
        const o2 = pick(pass(c));
        if (o2) {
          pairs.set(id, o2);
          take(c, o2);
        }
      }
    }
    for (const id of kids) walk(id, pairs.get(id)?.id, pageName);
  };

  const oldPages = prev.pages.map((id) => prev.nodes[id]);
  for (const id of next.pages) {
    const p = next.nodes[id];
    const o = oldPages.find((x) => x.name === p.name && !used.has(x.id));
    if (o) take(p, o);
    walk(id, o?.id, p.name);
  }
  return map;
}

/** new string id -> old string id for collections, modes, variables and styles */
export function matchAssets(prev: FigDoc, next: FigDoc): Map<string, string> {
  const map = new Map<string, string>();
  const num = (ids: string[], re: RegExp) => Math.max(0, ...ids.map((i) => Number(String(i).match(re)?.[1] ?? 0)));
  let nextColl = num(prev.variables.collections.map((c) => c.id), /:(\d+)$/) + 1;
  let nextVar = num(prev.variables.variables.map((v) => v.id), /:(\d+)$/) + 1;
  let nextStyle = num(prev.styles.map((s) => s.id), /:(\d+)$/) + 1;
  const taken = new Set<string>([
    ...prev.variables.collections.map((c) => c.id),
    ...prev.variables.variables.map((v) => v.id),
    ...prev.styles.map((s) => s.id),
  ]);
  const fresh = (prefix: string, counter: () => number) => {
    let id: string;
    do id = `${prefix}${counter()}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };

  // Copies from a linked library (`<library id>:VariableID:28`, `<library id>:S:2`) carry the library's own ids:
  // they are the same in every build and must not be renumbered into this file's ids.
  const linked = (id: string) => /^[0-9a-f]{8,}:/.test(String(id));
  const oldColl = new Map(prev.variables.collections.map((c) => [c.name, c]));
  for (const c of next.variables.collections) {
    if (linked(c.id)) continue;
    const o = oldColl.get(c.name);
    const id = o ? o.id : fresh('VariableCollectionId:', () => nextColl++);
    map.set(c.id, id);
    const oldModes = new Map((o?.modes ?? []).map((m) => [m.name, m.id]));
    let k = 1;
    for (const m of c.modes) {
      let mid = oldModes.get(m.name);
      if (!mid || [...map.values()].includes(mid)) {
        do mid = `${id}/mode${k++}`;
        while ((o?.modes ?? []).some((x) => x.id === mid) || [...map.values()].includes(mid));
      }
      map.set(m.id, mid);
    }
  }
  const collName = new Map(next.variables.collections.map((c) => [c.id, c.name]));
  const oldCollName = new Map(prev.variables.collections.map((c) => [c.id, c.name]));
  const oldVar = new Map(prev.variables.variables.map((v) => [`${oldCollName.get(v.collection)}\u0000${v.name}`, v.id]));
  for (const v of next.variables.variables.filter((x) => !linked(x.id))) {
    map.set(v.id, oldVar.get(`${collName.get(v.collection)}\u0000${v.name}`) ?? fresh('VariableID:', () => nextVar++));
  }
  const oldStyle = new Map(prev.styles.map((s) => [`${s.type}\u0000${s.name}`, s.id]));
  for (const s of next.styles.filter((x) => !linked(x.id))) {
    map.set(s.id, oldStyle.get(`${s.type}\u0000${s.name}`) ?? fresh('S:', () => nextStyle++));
  }
  for (const [k, v] of map) if (k === v) map.delete(k);
  return map;
}

const TEXT_KEYS = ['characters', 'name', 'description', 'plugin_data', 'dev_resources'];

/** Renames string ids in values and object keys, leaving text content alone. */
export function renameStrings(value: Json, map: Map<string, string>): Json {
  if (typeof value === 'string') return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => renameStrings(v, map));
  if (value && typeof value === 'object') {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) out[map.get(k) ?? k] = TEXT_KEYS.includes(k) ? v : renameStrings(v, map);
    return out;
  }
  return value;
}

/** Renames node ids in place: node keys, parents, children, sources, flows, interactions, props, page lists. */
export function renumber(doc: FigDoc, map: Map<string, string>): void {
  const id = (i: any) => (i === undefined || i === null ? i : (map.get(i) ?? i));
  const ids = (list?: any[]) => list?.map(id);
  const nodes: Record<string, Json> = {};
  for (const n of Object.values(doc.nodes)) {
    const m: Json = { ...n, id: id(n.id) };
    if ('parent' in n) m.parent = id(n.parent);
    if (n.children) m.children = ids(n.children);
    if ('source' in n) m.source = id(n.source);
    if ('component' in n) m.component = id(n.component);
    if (n.flows?.length) m.flows = n.flows.map((f: Json) => ({ ...f, start: id(f.start) }));
    // Prototype interactions name their target screen (and nested conditional actions theirs).
    if (n.interactions?.length) {
      const remapAction = (a: Json): Json => ({
        ...a,
        ...('dest' in a && { dest: id(a.dest) }),
        ...(a.blocks && {
          blocks: a.blocks.map((b: Json) => ({ ...b, actions: (b.actions ?? []).map(remapAction) })),
        }),
      });
      m.interactions = n.interactions.map((x: Json) => ({ ...x, actions: (x.actions ?? []).map(remapAction) }));
    }
    if (n.props && n.type !== 'instance') {
      m.props = Object.fromEntries(
        Object.entries(n.props as Record<string, Json>).map(([k, p]) => [
          k,
          p?.type === 'instanceSwap' || p?.type === 'slot'
            ? { ...p, ...('default' in p && { default: id(p.default) }), ...(p.preferred && { preferred: ids(p.preferred) }) }
            : p,
        ]),
      );
    }
    nodes[m.id] = m;
  }
  doc.nodes = nodes;
  doc.pages = ids(doc.pages) as string[];
  // The table of local copies of linked library components names their node ids too.
  for (const e of doc.libraries?.components ?? []) {
    e.root = id(e.root);
    if (e.ids) e.ids = Object.fromEntries(Object.entries(e.ids).map(([kit, local]) => [kit, id(local)]));
  }
  doc.current_page = id(doc.current_page);
  doc.comments = (doc.comments ?? []).map((c) => ({ ...c, page: id(c.page), ...('anchor' in c && { anchor: id(c.anchor) }) }));
}

/** Every node id below `id`, `id` included. */
export function subtree(doc: FigDoc, id: string, out: string[] = []): string[] {
  const n = doc.nodes[id];
  if (!n) return out;
  out.push(id);
  for (const c of n.children ?? []) subtree(doc, c, out);
  return out;
}

/**
 * The page FigCraft keeps its copies of linked library components on ("Library components"; listed in `pages`
 * once something was imported through the app, hidden in a fresh build). By name first: a stale copy table can
 * point at layers of other pages.
 */
export function libraryPage(doc: FigDoc): Json | undefined {
  const named = Object.values(doc.nodes).find((n) => n.type === 'page' && n.name === 'Library components');
  if (named) return named;
  for (const e of doc.libraries?.components ?? []) {
    const n = pageOfNode(doc.nodes as never, e.root);
    if (n && !doc.pages.includes(n.id)) return n;
  }
  return undefined;
}

const imageHashes = (node: Json): string[] =>
  [...JSON.stringify(node.fills ?? []).matchAll(/"image":"([0-9a-f]{16,})"/g)].map((m) => m[1]);

/**
 * Annotation categories (`annotation_categories`: id, name, colour; the layers' `annotations` name them by id) are
 * numbered per file (`custom-1`, ...), so the rebuilt file's `Migration` need not have the id it had before, and a category
 * a designer added is not in the rebuilt file at all. Sets `next.annotation_categories` to the categories of `prev` plus
 * the ones only `next` has (by name, a clashing id is renumbered) and points the annotations of the rebuilt layers at them;
 * the carried hand-drawn layers still have the ids of `prev`. Call it before they are carried. Returns the new id of every
 * category of `next`.
 */
export function mergeAnnotationCategories(prev: FigDoc, next: FigDoc): Map<string, string> {
  const map = new Map<string, string>();
  const before: Json[] = prev.annotation_categories ?? [];
  const added: Json[] = next.annotation_categories ?? [];
  if (!before.length && !added.length) return map;
  const merged: Json[] = before.map((c) => ({ ...c }));
  const byName = new Map<string, string>(before.map((c) => [c.name, c.id]));
  const taken = new Set<string>(before.map((c) => c.id));
  let counter = 1;
  for (const c of added) {
    const known = byName.get(c.name);
    if (known !== undefined) {
      map.set(c.id, known);
      continue;
    }
    let id: string = c.id;
    while (taken.has(id)) id = `custom-${counter++}`;
    taken.add(id);
    byName.set(c.name, id);
    merged.push({ ...c, id });
    map.set(c.id, id);
  }
  for (const n of Object.values(next.nodes)) {
    for (const a of n.annotations ?? []) if (map.has(a.category)) a.category = map.get(a.category);
  }
  next.annotation_categories = merged;
  return map;
}

/** The gap below the generated content of a page, where its hand-drawn frames are put. */
const HAND_GAP = 80;

/**
 * The top-level layers of the generated pages of `prev` that nobody generated: drawn by hand by a designer. A page is
 * generated when the build rebuilds it (`next` has a page of that name that is not in `handPages`) and the previous
 * file stamped it. With the children manifest of the page (`fcChildren`) a layer is a hand-drawn one when the manifest
 * does not list it; without one (a file built before the manifest) when it has neither an `fcGenerated` marker nor a
 * `prismKey`.
 */
export function handFrameRoots(prev: FigDoc, next: FigDoc, handPages: string[]): { root: string; page: string }[] {
  const prevLibrary = libraryPage(prev);
  const rebuilt = new Set(next.pages.map((id) => next.nodes[id].name));
  const out: { root: string; page: string }[] = [];
  for (const page of prev.pages.map((id) => prev.nodes[id])) {
    if (page.id === prevLibrary?.id || handPages.includes(page.name) || !rebuilt.has(page.name)) continue;
    if (!subtree(prev, page.id).some((id) => prev.nodes[id].plugin_data?.fcGenerated !== undefined)) continue;
    const manifest = diffManifest(prev.nodes, page);
    const hand = manifest
      ? manifest.added
      : (page.children ?? []).map((id: string) => prev.nodes[id]).filter((n: Json) => n && n.plugin_data?.fcGenerated === undefined && !n.plugin_data?.prismKey);
    for (const n of hand) out.push({ root: n.id, page: page.name });
  }
  return out;
}

/**
 * Removes the layers a designer deleted from the rebuilt file again (`Deletion`: the container, and the layer by its
 * marker, else the one layer of that type and name). A deletion is `dropped` when the container or the layer is gone
 * from the rebuilt file, or another layer still refers to the one to remove (an instance of a deleted component).
 */
export function dropDeleted(next: FigDoc, deletions: Deletion[]): { kept: Deletion[]; dropped: Deletion[] } {
  const out = { kept: [] as Deletion[], dropped: [] as Deletion[] };
  for (const d of deletions) {
    const container = next.nodes[d.container];
    const kids: Json[] = ((container?.children ?? []) as string[]).map((id) => next.nodes[id]).filter(Boolean);
    const byToken = kids.filter((k) => childToken(k) === d.hash);
    const byName = kids.filter((k) => k.type === d.type && k.name === d.name);
    const victim = byToken[0] ?? (byName.length === 1 ? byName[0] : undefined);
    const gone = victim ? new Set(subtree(next, victim.id).map(String)) : undefined;
    const used = gone && Object.values(next.nodes).some((n: Json) => !gone.has(String(n.id)) && [n.component, n.source].some((r) => r !== undefined && gone.has(String(r))));
    if (!victim || !gone || used) {
      out.dropped.push(d);
      continue;
    }
    for (const id of gone) delete next.nodes[id];
    container.children = (container.children as string[]).filter((id) => String(id) !== String(victim.id));
    out.kept.push(d);
  }
  return out;
}

/**
 * Moves the hand-drawn pages of the previous file into the rebuilt one, so a build never loses them.
 * Runs after `next` got the previous ids, so a hand-drawn instance of a generated component still points at it.
 *
 * - `handPages`: the names of the pages the build leaves empty. Their content in `prev` replaces the (empty) page
 *   in `next`; a page of `prev` the build does not know at all is appended with its content.
 * - Instances of a linked library component point at FigCraft's local copy of it, which gets new ids on every
 *   build: they are redirected to the new copy through the library key, or the copy is carried along when the
 *   build did not import that component.
 * - A page the build generates keeps the layers a designer drew directly on it (`handFrameRoots`): they are put after
 *   the generated content, below its bottom edge (`HAND_GAP`), and are not moved when they already sit below.
 * - `grafts`: layers drawn by hand into a generated container are cloned under the container with the same id.
 * - Linked variables, collections and styles the build did not import, the images the pages use (`copyImage` is
 *   called with each hash that has to be copied) and the comments of every page that still exists are carried too.
 *
 * Returns what was carried and the references that point at nothing (a generated component that was deleted).
 */
export function carryPages(prev: FigDoc, next: FigDoc, handPages: string[], copyImage?: (hash: string) => void, grafts: Graft[] = []): CarryStats {
  const stats: CarryStats = { pages: [], layers: 0, dangling: [], frames: [], grafted: { kept: [], dropped: [] } };
  const known = new Set(next.pages.map((id) => next.nodes[id].name));
  const prevLibrary = libraryPage(prev);
  const carried = prev.pages
    .map((id) => prev.nodes[id])
    .filter((p) => p.id !== prevLibrary?.id)
    .filter((p) => handPages.includes(p.name) || !known.has(p.name));
  const frames = handFrameRoots(prev, next, handPages);
  if (!carried.length && !frames.length && !grafts.length) return stats;

  // Old local library copies -> the new ones, by library and key.
  const remap = new Map<string, string>();
  const nextEntries = new Map((next.libraries?.components ?? []).map((e) => [`${e.library}:${e.key}`, e]));
  const prevCopies = new Map<string, LibraryEntry>(); // old local id -> its prev library entry
  for (const e of prev.libraries?.components ?? []) {
    const n = nextEntries.get(`${e.library}:${e.key}`);
    for (const [kitId, local] of Object.entries(e.ids ?? {})) {
      prevCopies.set(local, e);
      if (n?.ids?.[kitId] !== undefined) remap.set(local, n.ids[kitId]);
    }
  }
  const missingEntries = new Set<LibraryEntry>();
  const ref = (id: any) => {
    if (id === undefined || id === null) return id;
    if (remap.has(id)) return remap.get(id);
    if (prevCopies.has(id)) missingEntries.add(prevCopies.get(id) as LibraryEntry);
    return id;
  };

  const images = new Set<string>();
  for (const page of carried) {
    const ids = subtree(prev, page.id);
    const target = next.pages.map((id) => next.nodes[id]).find((p) => p.name === page.name);
    for (const id of ids) {
      if (id === page.id) continue;
      const n = structuredClone(prev.nodes[id]);
      if ('component' in n) n.component = ref(n.component);
      if ('source' in n) n.source = ref(n.source);
      // A top-level layer moves to the rebuilt page (same name, the build's page id and settings).
      if (target && n.parent === page.id) n.parent = target.id;
      imageHashes(n).forEach((h) => images.add(h));
      next.nodes[id] = n;
    }
    if (target) next.nodes[target.id] = { ...target, children: [...(prev.nodes[page.id].children ?? [])] };
    else next.nodes[page.id] = structuredClone(page);
    if (!target) next.pages.push(page.id);
    stats.pages.push(page.name);
    stats.layers += ids.length - 1;
  }

  // A layer of the previous file under a node of the rebuilt one; false when one of its ids is taken.
  const clone = (root: string, parent: string): boolean => {
    const ids = subtree(prev, root);
    if (ids.some((id) => next.nodes[id])) return false;
    for (const id of ids) {
      const n = structuredClone(prev.nodes[id]);
      if ('component' in n) n.component = ref(n.component);
      if ('source' in n) n.source = ref(n.source);
      imageHashes(n).forEach((h) => images.add(h));
      next.nodes[id] = n;
    }
    next.nodes[root].parent = parent;
    stats.layers += ids.length;
    return true;
  };
  const cloned: string[] = [];

  // Layers drawn by hand directly on a generated page: after the generated content, never over it.
  const pageByName = (name: string): Json => next.pages.map((id) => next.nodes[id]).find((p) => p.name === name);
  const top = (n: Json): number => n.transform?.[5] ?? 0;
  for (const name of new Set(frames.map((f) => f.page))) {
    const target = pageByName(name);
    const roots = frames.filter((f) => f.page === name).map((f) => f.root);
    const bottom = Math.max(...((target.children ?? []) as string[]).map((id) => top(next.nodes[id]) + (next.nodes[id].height ?? 0)), Number.NEGATIVE_INFINITY);
    const added = roots.filter((r) => clone(r, target.id));
    const dy = bottom === Number.NEGATIVE_INFINITY ? 0 : Math.max(0, bottom + HAND_GAP - Math.min(...added.map((r) => top(next.nodes[r]))));
    for (const r of added) {
      const n = next.nodes[r];
      if (dy) n.transform = [...(n.transform ?? [1, 0, 0, 1, 0, 0]).slice(0, 5), top(n) + dy];
      stats.frames.push(`${name} / ${n.name}`);
    }
    target.children = [...(target.children ?? []), ...added];
    cloned.push(...added);
  }

  // Layers drawn by hand into a generated container.
  for (const g of grafts) {
    const container = next.nodes[g.parent];
    if (!container || !prev.nodes[g.root] || !clone(g.root, g.parent)) {
      stats.grafted.dropped.push(g);
      continue;
    }
    const kids = [...(container.children ?? [])];
    kids.splice(g.index ?? kids.length, 0, g.root);
    container.children = kids;
    stats.grafted.kept.push(g);
    cloned.push(g.root);
  }

  // Library components only the hand-drawn pages use: carry FigCraft's copy and its entry.
  const libPage = libraryPage(next);
  for (const e of missingEntries) {
    for (const id of subtree(prev, e.root)) next.nodes[id] = structuredClone(prev.nodes[id]);
    next.nodes[e.root].parent = libPage?.id;
    if (libPage) libPage.children = [...(libPage.children ?? []), e.root];
    (next.libraries!.components ??= []).push(e);
  }

  // Linked variables, collections and styles (ids like `<library id>:VariableID:28`) the build did not import.
  const linked = (id: string) => /^[0-9a-f]{8,}:/.test(String(id));
  const union = (list: Json[], from: Json[]) => {
    const have = new Set(list.map((x) => x.id ?? x.local));
    for (const x of from) if (linked(x.id ?? x.local) && !have.has(x.id ?? x.local)) list.push(x);
  };
  union(next.variables.collections, prev.variables.collections);
  union(next.variables.variables, prev.variables.variables);
  union(next.styles, prev.styles);
  for (const k of ['styles', 'collections', 'variables']) {
    if (prev.libraries?.[k]) union((next.libraries![k] ??= []), prev.libraries[k]);
  }

  // Images: the index entries (the files are copied by the caller).
  const indexed = new Set((next.imageIndex ?? []).map((i) => i.hash));
  for (const i of prev.imageIndex ?? []) {
    if (images.has(i.hash) && !indexed.has(i.hash)) {
      (next.imageIndex ??= []).push(i);
      copyImage?.(i.hash);
    }
  }

  // Comments, on every page that still exists.
  const pageIds = new Set(next.pages);
  next.comments = [...(next.comments ?? []), ...(prev.comments ?? []).filter((c) => pageIds.has(c.page))];

  // References that point at nothing: an instance whose main component the build no longer generates.
  const dangling = (label: string, root: string) => {
    for (const id of subtree(next, root)) {
      const n = next.nodes[id];
      if (n.type === 'instance' && !next.nodes[n.component]) stats.dangling.push(`${label}: ${n.name} (#${id})`);
    }
  };
  for (const page of carried) dangling(page.name, next.pages.find((p) => next.nodes[p].name === page.name) as string);
  for (const root of cloned) dangling(pageOfNode(next.nodes as never, root)?.name ?? '', root);
  next.next_id = Math.max(next.next_id, ...Object.keys(next.nodes).map((k) => Number(k) + 1));
  return stats;
}
