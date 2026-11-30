// The ids of a FigCraft document: figcraft-cli >= 0.19 writes them as JSON numbers (`"id": 5`, `"children": [6]`), older
// versions as strings. The pipeline works on strings (object keys are strings anyway, and `1` !== '1' breaks every lookup
// by value), so a document is read into string ids and, when it was numeric, written back as numbers.

type Json = any;

interface DocWithIds {
  nodes: Record<string, Json>;
  pages: any[];
  current_page?: any;
  libraries?: { components?: { root?: any; ids?: Record<string, any> }[]; [k: string]: Json };
  comments?: Json[];
  [key: string]: Json;
}

/** Applies `fn` to every field of the document that holds a node id (node keys, parents, children, sources, flows, interactions, props, page lists, library copies, comments). */
export function mapDocIds(doc: DocWithIds, fn: (id: any) => any): void {
  const id = (i: any) => (i === undefined || i === null ? i : fn(i));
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
  doc.pages = ids(doc.pages) as any[];
  // The table of local copies of linked library components names their node ids too.
  for (const e of doc.libraries?.components ?? []) {
    e.root = id(e.root);
    if (e.ids) e.ids = Object.fromEntries(Object.entries(e.ids).map(([kit, local]) => [kit, id(local)]));
  }
  doc.current_page = id(doc.current_page);
  doc.comments = (doc.comments ?? []).map((c) => ({ ...c, page: id(c.page), ...('anchor' in c && { anchor: id(c.anchor) }) }));
}

/** Whether the document stores its node ids as numbers. */
export function usesNumericIds(doc: { nodes: Record<string, Json> }): boolean {
  for (const n of Object.values(doc.nodes ?? {})) return typeof n.id === 'number';
  return false;
}


/** Turns every node id of the document into a string (in place); returns the document. */
export function idsToStrings<T extends { nodes: Record<string, Json> }>(doc: T): T {
  if (usesNumericIds(doc)) mapDocIds(doc as never, (i) => (typeof i === 'number' ? String(i) : i));
  return doc;
}

/** The reverse of `idsToStrings`, for a document that was numeric before. */
export function idsToNumbers<T extends { nodes: Record<string, Json> }>(doc: T): T {
  mapDocIds(doc as never, (i) => (typeof i === 'string' && /^\d+$/.test(i) ? Number(i) : i));
  return doc;
}
