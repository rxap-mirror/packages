import type { DocNode, DocNodes } from '../model/types';
import { ancestors } from '../util/ancestry';
import { GENERATED_KEYS, generatedHash, generatedProps, isHashedValue, stableStringify, valueHash } from './hash';
import { GENERATED_KEY, GENERATED_PROPS_KEY } from './mark';
import { editedInstanceLayers } from './instance-layers';
import { diffManifest } from './manifest';

/** One property of a generated layer that was edited after the build. */
export interface DesignChange {
  nodeId: string;
  name: string;
  /** the page's name; empty for a layer outside any page */
  page: string;
  /**
   * the property (`fills`, `width`, ...), or `*` when the stored snapshot cannot tell which one; or one of
   * `STRUCTURAL_PROPERTIES`: `deleted` (a generated layer is gone: `nodeId` is its container, `name` the layer's)
   * and `added` (a layer drawn by hand into a generated container: `nodeId` is that layer)
   */
  property: string;
  /** `deleted` and `added`: the id of the generated container (or page) the layer was deleted from / drawn into */
  parent?: string;
  /** the generated value; missing when it was too long for the snapshot, or the property was not there; `deleted`: the manifest entry (`{hash, type, name}`) */
  oldValue?: unknown;
  /** the value now; missing when the property was removed; with `*` all the layer's generated properties; `added`: the layer's type */
  newValue?: unknown;
  /** the key of the owning variant or component set (the nearest `prismKey` up the tree) */
  prismKey?: string;
  /** the source file of the owning component: the plugin data `fcSource` up the tree, or `sourceOf(prismKey)` */
  source?: string;
}

export interface DetectOptions {
  /** where the code of a prism key lives, when the document does not say */
  sourceOf?: (prismKey: string) => string | undefined;
}

/** The properties that are not a value of a layer but a layer missing from, or added to, a generated container. */
export const STRUCTURAL_PROPERTIES = ['deleted', 'added'] as const;

/** A `deleted` or `added` change (rather than a changed property). */
export const isStructural = (c: DesignChange): boolean => (STRUCTURAL_PROPERTIES as readonly string[]).includes(c.property);

const SOURCE_KEYS = ['fcSource', 'sourceFile'];

/**
 * The generated layers whose current hash differs from the stored `fcGenerated`: every edit made in the design
 * tool since the build, property by property (from the `fcGeneratedProps` snapshot).
 */
export function detectChanges(doc: { nodes: DocNodes }, options: DetectOptions = {}): DesignChange[] {
  const N = doc.nodes;
  const changes: DesignChange[] = [];
  // cycle-safe: a corrupt document throws instead of looping
  const up = (n: DocNode, pick: (n: DocNode) => string | undefined): string | undefined => {
    for (const x of ancestors(N, n.id)) {
      const v = pick(x);
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const owner = (n: DocNode) => {
    const prismKey = up(n, (x) => x.plugin_data?.['prismKey']);
    const source = up(n, (x) => SOURCE_KEYS.map((k) => x.plugin_data?.[k]).find(Boolean)) ?? (prismKey ? options.sourceOf?.(prismKey) : undefined);
    return { page: pageOf(n), ...(prismKey && { prismKey }), ...(source && { source }) };
  };
  const pageOf = (n: DocNode): string => up(n, (x) => (x.type === 'page' ? x.name : undefined)) ?? '';

  for (const n of Object.values(N)) {
    const stored = n.plugin_data?.[GENERATED_KEY];
    // An instance and every layer inside one inherit plugin data from their main component: never marked.
    if (stored === undefined || n.type === 'instance' || 'source' in n || generatedHash(n) === stored) continue;
    const { page, ...rest } = owner(n);
    const base = { nodeId: n.id, name: n.name, page, ...rest };
    const current = generatedProps(n);

    let snapshot: Record<string, unknown> | undefined;
    try {
      const raw = n.plugin_data?.[GENERATED_PROPS_KEY];
      snapshot = raw ? JSON.parse(raw) : undefined;
    } catch {
      snapshot = undefined;
    }
    const found: DesignChange[] = [];
    if (snapshot) {
      for (const key of GENERATED_KEYS) {
        const old = snapshot[key];
        const now = current[key];
        if (isHashedValue(old)) {
          if (now === undefined || valueHash(now) !== old.$h) found.push({ ...base, property: key, newValue: now });
        } else if (stableStringify(old) !== stableStringify(now) || (old === undefined) !== (now === undefined)) {
          found.push({ ...base, property: key, oldValue: old, newValue: now });
        }
      }
    }
    changes.push(...(found.length ? found : [{ ...base, property: '*', newValue: current }]));
  }

  // Layers deleted from, or drawn into, a generated container (its children manifest: changes/manifest.ts). A page
  // is checked for deleted layers only: hand frames on a generated page are kept by the build, not a conflict.
  for (const n of Object.values(N)) {
    if (n.type === 'instance' || 'source' in n) continue;
    const isContainer = n.plugin_data?.[GENERATED_KEY] !== undefined;
    // The label of a button, a hidden icon: what was edited inside the instances of a container whose children are still all there
    // (positions are the key; a deleted or added child shifts them and is reported below).
    if (isContainer && !diffManifest(N, n)?.deleted.length && !diffManifest(N, n)?.added.length) {
      const { page, ...rest } = owner(n);
      for (const l of editedInstanceLayers(N, n)) changes.push({ nodeId: l.id, name: l.name, page, property: '*', newValue: generatedProps(l), ...rest });
    }
    if (!isContainer && n.type !== 'page') continue;
    const diff = diffManifest(N, n);
    if (!diff) continue;
    const { page, ...rest } = owner(n);
    for (const e of diff.deleted) changes.push({ nodeId: n.id, parent: n.id, name: e.name, page, property: 'deleted', oldValue: e, ...rest });
    if (isContainer) for (const a of diff.added) changes.push({ nodeId: a.id, parent: n.id, name: a.name, page, property: 'added', newValue: a.type, ...rest });
  }
  return changes;
}

/** 0 when the design has no open changes, 2 when it has. */
export const changesExitCode = (changes: DesignChange[]): 0 | 2 => (changes.length ? 2 : 0);

/**
 * The open design changes a rebuild of `prevDoc` would overwrite. With `keepDesignChanges` the build keeps them
 * instead, so there is no conflict.
 */
export function conflictsForBuild(prevDoc: { nodes: DocNodes }, options: DetectOptions & { keepDesignChanges?: boolean } = {}): DesignChange[] {
  return options.keepDesignChanges ? [] : detectChanges(prevDoc, options);
}

/** Thrown by the build when it would overwrite design changes. */
export class DesignChangesError extends Error {
  constructor(readonly changes: DesignChange[]) {
    super(
      `The rebuild would overwrite ${changes.length} design change(s) made in the design tool. Accept them in the code, revert them, or build with keepDesignChanges.\n${formatChanges(changes)}`,
    );
    this.name = 'DesignChangesError';
  }
}

/** Throws a `DesignChangesError` when `conflictsForBuild` is not empty. */
export function assertNoConflicts(prevDoc: { nodes: DocNodes }, options: DetectOptions & { keepDesignChanges?: boolean } = {}): void {
  const conflicts = conflictsForBuild(prevDoc, options);
  if (conflicts.length) throw new DesignChangesError(conflicts);
}

const show = (v: unknown): string => {
  if (v === undefined) return '(none)';
  const s = JSON.stringify(v);
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
};

/** One line per change: `- <page> / <layer> (<prism key>): <property> <old> -> <new>`; `deleted` and `added` have no values. */
/** `*` on a layer inside an instance holds all its generated properties: show the text, else which ones. */
const describeStar = (v: unknown): string => {
  if (!v || typeof v !== 'object') return show(v);
  const o = v as Record<string, unknown>;
  return typeof o['characters'] === 'string' ? `characters ${JSON.stringify(o['characters'])}` : Object.keys(o).join(', ');
};

export function formatChanges(changes: DesignChange[]): string {
  if (!changes.length) return 'No design changes.';
  return changes
    .map(
      (c) =>
        `- ${c.page ? `${c.page} / ` : ''}${c.name}${c.prismKey ? ` (${c.prismKey})` : ''}: ${isStructural(c) ? c.property : c.property === '*' && c.oldValue === undefined && c.newValue && typeof c.newValue === 'object' ? `edited, now ${describeStar(c.newValue)}` : `${c.property} ${show(c.oldValue)} -> ${show(c.newValue)}`}${c.source ? ` [${c.source}]` : ''}`,
    )
    .join('\n');
}
