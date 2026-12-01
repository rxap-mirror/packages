import { createHash } from 'node:crypto';
import type { DocNode } from '../model/types';

// The `fcGenerated` marker (docs/verify.md, "fcGenerated"): the build stamps every generated layer with a hash of
// the properties it generated. A layer whose current hash differs was edited in the design tool afterwards: that is
// a design change, which the next build would overwrite.

/**
 * The properties that make up a layer's generated look, in the order changes are reported: type, name, text
 * content and style, geometry, fills, strokes, effects, corners, layout, opacity and visibility.
 */
export const GENERATED_KEYS: readonly string[] = [
  'type',
  'name',
  'characters',
  'style',
  'runs',
  'width',
  'height',
  'transform',
  'fills',
  'strokes',
  'stroke',
  'effects',
  'corners',
  'layout',
  'child_layout',
  'constraints',
  'auto_resize',
  'max_lines',
  'align_h',
  'align_v',
  'overflow',
  'clip',
  'opacity',
  'blend',
  'visible',
  'background',
  'description',
  'network',
  'features',
  'start',
  'sweep',
  'inner',
];

/**
 * Left out on purpose: ids and the tree (`id`, `parent`, `children`: renumbering must not look like an edit),
 * `plugin_data` (it holds the marker itself and the prism key), `interactions` and the prototype wiring (`flows`,
 * `prototype`: wired by the link generator, not drawn), what an instance inherits (`component`, `source`,
 * `overrides`, `props`, `exposed`), variable and style bindings (`bound`, `styles`: ids) and annotations.
 */
export const EXCLUDED_KEYS: readonly string[] = [
  'id',
  'parent',
  'children',
  'plugin_data',
  'interactions',
  'flows',
  'prototype',
  'source',
  'component',
  'overrides',
  'props',
  'exposed',
  'contents_hidden',
  'prop_order',
  'prop_refs',
  'var_modes',
  'bound',
  'styles',
  'annotations',
  'dev_resources',
];

const PRECISION = 1000;

const normalize = (v: unknown): unknown => {
  if (typeof v === 'number') return Math.round(v * PRECISION) / PRECISION;
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : normalize(x)));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = normalize(x);
    }
    return out;
  }
  return v;
};

/**
 * JSON with the keys of every object sorted, numbers rounded to a thousandth (the noise a save round-trip adds to
 * a float) and undefined left out: the same value always gives the same text.
 */
export const stableStringify = (value: unknown): string => JSON.stringify(normalize(value));

const digest = (text: string, length: number): string => createHash('sha256').update(text).digest('hex').slice(0, length);

/** A short hash of one property value (what the snapshot keeps instead of a value that is too long). */
export const valueHash = (value: unknown): string => digest(stableStringify(value), 8);

/** The generated properties of a layer that are present, in the order of `GENERATED_KEYS`. */
export function generatedProps(node: DocNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of GENERATED_KEYS) if (node[k] !== undefined) out[k] = node[k];
  return out;
}

/** The stable hash over a layer's generated properties: 16 hex characters. */
export const generatedHash = (node: DocNode): string => digest(stableStringify(generatedProps(node)), 16);

/** A value too long for the snapshot is kept as its hash: the change is detected, the old value is not shown. */
export interface HashedValue {
  $h: string;
}

export const isHashedValue = (v: unknown): v is HashedValue =>
  !!v && typeof v === 'object' && Object.keys(v).length === 1 && typeof (v as HashedValue).$h === 'string';

export const MAX_VALUE_CHARS = 512;
export const MAX_SNAPSHOT_CHARS = 4096;

/**
 * The compact snapshot of the hashed properties stored next to the hash (`plugin_data.fcGeneratedProps`), so a
 * change can be told property by property. Values over `MAX_VALUE_CHARS` become a `{ $h }`; when the whole
 * snapshot is still over `MAX_SNAPSHOT_CHARS` there is none (the change is then reported for the layer as a
 * whole).
 */
export function snapshotOf(props: Record<string, unknown>): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) out[k] = stableStringify(v).length > MAX_VALUE_CHARS ? ({ $h: valueHash(v) } satisfies HashedValue) : v;
  return JSON.stringify(out).length > MAX_SNAPSHOT_CHARS ? undefined : out;
}
