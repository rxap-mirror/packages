import { createHash } from 'node:crypto';
import type { DocNode, DocNodes } from '../model/types';
import { GENERATED_KEY } from './mark';

// The children manifest (docs/verify.md, "Deleted and added layers"): next to the hash of a layer the build stores the
// list of its children, so a layer a designer deleted from a generated container, or drew into one, can be found.

/** The plugin data key of the manifest: a JSON array of `<hash>:<type>:<name>` strings, one per child. */
export const CHILDREN_KEY = 'fcChildren';
export const MAX_MANIFEST_CHARS = 8192;
const NAME_CHARS = 32;

/** What the manifest remembers of one child. */
export interface ManifestEntry {
  /** 8 characters: the first 8 of the child's `fcGenerated`, or `~` and 7 of a hash over type and name for an unmarked child */
  hash: string;
  type: string;
  /** shortened to 32 characters (empty when the list was too long to keep names) */
  name: string;
}

const digest = (text: string, length: number): string => createHash('sha256').update(text).digest('hex').slice(0, length);

/**
 * The identity of a child in its parent's manifest: its marker (an edit does not change the marker, only a rebuild
 * does), and for a layer without one (an instance, never marked) its type and name.
 */
export function childToken(node: DocNode): string {
  const marker = node.plugin_data?.[GENERATED_KEY];
  return marker ? marker.slice(0, 8) : `~${digest(`${node.type}\u0000${node.name}`, 7)}`;
}

const encode = (e: ManifestEntry): string => `${e.hash}:${e.type}:${e.name}`;

const decode = (text: string): ManifestEntry => {
  const first = text.indexOf(':', 8);
  const second = text.indexOf(':', first + 1);
  return { hash: text.slice(0, 8), type: text.slice(first + 1, second), name: text.slice(second + 1) };
};

const shorten = (name: string, max: number): string => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

/**
 * Stamps `plugin_data.fcChildren` on every layer of `ids` that has a child list: one entry per child, in order. A list
 * over `MAX_MANIFEST_CHARS` keeps shorter names, then none; when even the hashes do not fit nothing is stored (that
 * container is then not checked for deleted and added layers). Run it after the layers were marked: it reads the markers.
 * Returns how many manifests were stored.
 */
export function stampManifests(nodes: DocNodes, ids: Iterable<string>): number {
  let stored = 0;
  for (const id of ids) {
    const n = nodes[id];
    if (!n || !Array.isArray(n.children)) continue;
    const kids = n.children.map((c) => nodes[String(c)]).filter(Boolean);
    const data = { ...(n.plugin_data ?? {}) };
    delete data[CHILDREN_KEY];
    for (const max of [NAME_CHARS, 8, 0]) {
      const text = JSON.stringify(kids.map((k) => encode({ hash: childToken(k), type: k.type, name: shorten(k.name ?? '', max) })));
      if (text.length <= MAX_MANIFEST_CHARS) {
        data[CHILDREN_KEY] = text;
        stored++;
        break;
      }
    }
    n.plugin_data = data;
  }
  return stored;
}

/** The manifest of a layer; undefined when it has none or it cannot be read. */
export function readManifest(node: DocNode): ManifestEntry[] | undefined {
  const raw = node.plugin_data?.[CHILDREN_KEY];
  if (!raw) return undefined;
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) && list.every((x) => typeof x === 'string' && /^.{8}:[^:]*:/.test(x)) ? (list as string[]).map(decode) : undefined;
  } catch {
    return undefined;
  }
}

export interface ManifestDiff {
  /** in the manifest, not among the children any more */
  deleted: ManifestEntry[];
  /** among the children, not in the manifest */
  added: DocNode[];
}

/** The children of `container` against its manifest (as a multiset: a copy of a generated layer is an added one); undefined without a manifest. */
export function diffManifest(nodes: DocNodes, container: DocNode): ManifestDiff | undefined {
  const entries = readManifest(container);
  if (!entries) return undefined;
  const open = [...entries];
  const added: DocNode[] = [];
  for (const id of container.children ?? []) {
    const child = nodes[String(id)];
    if (!child) continue;
    const token = childToken(child);
    const i = open.findIndex((e) => e.hash === token);
    if (i < 0) added.push(child);
    else open.splice(i, 1);
  }
  return { deleted: open, added };
}
