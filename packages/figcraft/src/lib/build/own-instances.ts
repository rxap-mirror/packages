// Instances of the app's own components (decision 6): a captured host of an own component is matched to the variant of its
// set that looks most like it. The DOM does not carry the Angular input values, so the match is structural: the layers of the
// host and of every captured variant, depth first, by type and name; the text content is left out (differing texts become
// overrides). Pure; the build calls it with what `readCapture` returns.
import type { BuildLayer } from './types';

/** Below this share of matching layers the instance is reported by `verify` as `instance-mismatch`. */
export const MISMATCH_BELOW = 0.8;

export interface OwnVariant {
  /** the layers reflow when the instance is resized or its texts change: width, height and the place of children decided by layout are not compared */
  responsive?: boolean;
  /** the capture key of the variant (`<variant>/<state>`...) */
  key: string;
  /** the layers inside the captured root host */
  tree: BuildLayer[];
  width?: number;
  height?: number;
}

export interface VariantMatch {
  key: string;
  /** 0..1: how much of the structure matches */
  score: number;
  /** the structure is the same (score 1) */
  exact: boolean;
}

/**
 * The layers below a layer: its children, and the content of the slots of a kit instance (`slots.<name>.children`: a
 * dialog's body is in the slot of the bottom sheet container, not among its children).
 */
export function layerKids(l: BuildLayer): BuildLayer[] {
  const slots = l['slots'] as Record<string, { children?: BuildLayer[] }> | undefined;
  return slots ? [...(l.children ?? []), ...Object.values(slots).flatMap((s) => s.children ?? [])] : (l.children ?? []);
}

/** The layers depth first as `type:name`, without their text content. */
export function shapeOf(layers: BuildLayer[] | undefined, out: string[] = []): string[] {
  for (const l of layers ?? []) {
    out.push(`${l.type}:${l.name ?? ''}`);
    shapeOf(layerKids(l), out);
  }
  return out;
}

/** The text contents depth first. */
export function textsOf(layers: BuildLayer[] | undefined, out: string[] = []): string[] {
  for (const l of layers ?? []) {
    if (l.type === 'text') out.push(String(l['characters'] ?? ''));
    textsOf(layerKids(l), out);
  }
  return out;
}

/** Length of the longest common subsequence. */
function lcs(a: string[], b: string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const cur = [0];
    for (let j = 0; j < b.length; j++) cur[j + 1] = x === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]);
    prev = cur;
  }
  return prev[b.length];
}

/** The variant whose structure is closest to the host; a tie goes to the closer size. Undefined without variants. */
export function bestVariant(host: BuildLayer[], variants: OwnVariant[], size?: { width: number; height: number }): VariantMatch | undefined {
  const shape = shapeOf(host);
  let best: (VariantMatch & { distance: number }) | undefined;
  for (const v of variants) {
    const other = shapeOf(v.tree);
    const longest = Math.max(shape.length, other.length);
    const score = longest ? lcs(shape, other) / longest : 1;
    const distance = size ? Math.abs((v.width ?? size.width) - size.width) + Math.abs((v.height ?? size.height) - size.height) : 0;
    if (!best || score > best.score || (score === best.score && distance < best.distance)) best = { key: v.key, score, exact: score === 1, distance };
  }
  return best && { key: best.key, score: best.score, exact: best.exact };
}

/** The texts of the host that differ from the variant's, by position; undefined when the counts differ. */
export function textOverrides(variantTexts: string[], hostTexts: string[]): { index: number; characters: string }[] | undefined {
  if (variantTexts.length !== hostTexts.length) return undefined;
  return hostTexts.flatMap((characters, index) => (characters === variantTexts[index] ? [] : [{ index, characters }]));
}

interface Flat {
  token: string;
  layer: BuildLayer;
  /** index among the texts, for a text layer */
  text?: number;
  /** the layer has siblings (a text with siblings is part of a row of runs: its width moves the next one) */
  sibling?: boolean;
  /** the layer whose child this is */
  parent?: BuildLayer;
  /** the names of the layers from the root to this one, `a/b/c` */
  path?: string;
}

function flatten(layers: BuildLayer[] | undefined, out: Flat[] = [], counter = { n: 0 }, parent?: BuildLayer, prefix = ''): Flat[] {
  for (const l of layers ?? []) {
    const token = `${l.type}:${l.name ?? ''}`;
    const sibling = (layers?.length ?? 0) > 1;
    const path = `${prefix}${prefix ? '/' : ''}${String(l.name || l.type).slice(0, 40)}`;
    out.push(l.type === 'text' ? { token, layer: l, text: counter.n++, sibling, parent, path } : { token, layer: l, parent, path });
    flatten(layerKids(l), out, counter, l, path);
  }
  return out;
}

/** The layers of the variant and of the host that correspond (the longest common subsequence of type and name). */
export function alignLayers(variant: BuildLayer[], host: BuildLayer[]): { pairs: [Flat, Flat][]; hostTexts: number } {
  const a = flatten(variant);
  const b = flatten(host);
  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i][j] = a[i].token === b[j].token ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const pairs: [Flat, Flat][] = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i].token === b[j].token) {
      pairs.push([a[i], b[j]]);
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return { pairs, hostTexts: b.filter((x) => x.text !== undefined).length };
}

/**
 * The texts of the host that differ from the variant's, paired by aligning the two layer lists, so a host that shows one text
 * less or more than the variant still gets the overrides of the texts both have. `index` is the position among the texts of
 * the variant (the order `node.find` returns them in); `unpaired` counts the texts of the host that have no counterpart (they
 * cannot be shown by an instance).
 */
export function alignTextOverrides(variant: BuildLayer[], host: BuildLayer[]): { overrides: { index: number; characters: string; from: string; nth: number }[]; unpaired: number } {
  const { pairs, hostTexts } = alignLayers(variant, host);
  // `fcRaw`: the text a nested component has in its variant (see `expandOwn`): looked up by that, compared by `characters`
  const rawOf = (l: BuildLayer): string => String(l['fcRaw'] ?? l['characters'] ?? '');
  const variantTexts = flatten(variant).filter((f) => f.text !== undefined).map((f) => rawOf(f.layer));
  const overrides: { index: number; characters: string; from: string; nth: number }[] = [];
  let paired = 0;
  for (const [v, h] of pairs) {
    if (v.text === undefined || h.text === undefined) continue;
    paired++;
    const shown = String(v.layer['characters'] ?? '');
    const from = rawOf(v.layer);
    const to = String(h.layer['characters'] ?? '');
    // `node.find` matches by substring and case-insensitively: the position among the texts of the variant that contain this one
    if (shown !== to) overrides.push({ index: v.text, characters: to, from, nth: variantTexts.slice(0, v.text).filter((t) => t.toLowerCase().includes(from.toLowerCase())).length });
  }
  return { overrides, unpaired: hostTexts - paired };
}

/**
 * The corresponding layers of variant and host (a text alone in its parent is left out: it grows with its content) sit at the same place and have the
 * same size within `tolerance`: the same structure with another layout (a button centred by the parent instead of at the start)
 * is another state.
 */
export function positionsClose(variant: BuildLayer[], host: BuildLayer[], tolerance = 4, responsive = false): boolean {
  const close = (x: unknown, y: unknown) => Math.abs(Number(x ?? 0) - Number(y ?? 0)) <= tolerance;
  return alignLayers(variant, host).pairs.every(([v, h]) => {
    // A text has the type size of its component or it is another state (a placeholder at 16 px in the sheet, 14 px in its showcase).
    // (the line count only where the text has the same width: at another width it wraps differently by itself)
    if (v.text !== undefined && (!sameTextStyle(v.layer, h.layer) || (close(v.layer.width, h.layer.width) && lines(v.layer) !== lines(h.layer)))) return false;
    // A picture cannot reflow: its pixels belong to one size, so a layer with an image compares size and source whatever places it.
    if (hasPicture(v.layer) || hasPicture(h.layer)) {
      if (!close(v.layer.width, h.layer.width) || !close(v.layer.height, h.layer.height) || !samePicture(v.layer, h.layer)) return false;
    }
    // A different alignment, gap or padding of an auto layout frame is a different layout (a column centred or at the start).
    if (v.layer['layout'] && h.layer['layout'] && !sameLayout(v.layer, h.layer, tolerance)) return false;
    // In a responsive variant the layout decides the place and size of an auto layout frame and of its children.
    if (responsive && (v.layer['layout'] || (v.parent?.['layout'] && !v.layer['layoutAbsolute']))) return true;
    // a text in a row of runs (text, highlighted part, text) keeps its place and width only if the runs have the same widths
    if (v.text !== undefined) return !(v.sibling && h.sibling) || (close(v.layer.x, h.layer.x) && close(v.layer.width, h.layer.width));
    return close(v.layer.x, h.layer.x) && close(v.layer.y, h.layer.y) && close(v.layer.width, h.layer.width) && close(v.layer.height, h.layer.height);
  });
}

/**
 * The kit instances of variant and host that correspond are the same variant of the kit set with the same switches (a button that
 * is loading or disabled or not). Another text is no state: the texts of a kit instance are overridden (`kitInstanceOverrides`).
 */
export function kitInstancesSame(variant: BuildLayer[], host: BuildLayer[]): boolean {
  const key = (l: BuildLayer) => JSON.stringify([l['variants'] ?? {}, l['booleans'] ?? {}]);
  return alignLayers(variant, host).pairs.every(([v, h]) => v.layer.type !== 'instance' || h.layer.type !== 'instance' || key(v.layer) === key(h.layer));
}

/** A text of one line: its box is about one line high. */
export const singleLine = (text: BuildLayer): boolean => Number(text.height ?? 0) <= 1.6 * Number(text['lineHeight'] ?? Number(text['fontSize'] ?? 14) * 1.4);

/**
 * The texts of the kit instances inside the host that differ from the variant's (a form field's value, a button's label): these
 * are properties of the nested instance, not text layers. `nth` is the position among the instances of the variant whose name
 * contains this one (`node.find` matches by substring).
 */
export function kitInstanceOverrides(variant: BuildLayer[], host: BuildLayer[]): { name: string; nth: number; properties: Record<string, string>; iconColors?: Record<string, unknown>; size?: { width: number; height: number } }[] {
  const instances = flatten(variant).filter((f) => f.layer.type === 'instance');
  const out: { name: string; nth: number; properties: Record<string, string>; iconColors?: Record<string, unknown>; size?: { width: number; height: number } }[] = [];
  for (const [v, h] of alignLayers(variant, host).pairs) {
    if (v.layer.type !== 'instance' || h.layer.type !== 'instance') continue;
    const from = (v.layer['texts'] ?? {}) as Record<string, string>;
    const to = (h.layer['texts'] ?? {}) as Record<string, string>;
    const properties = Object.fromEntries(Object.entries(to).filter(([k, t]) => t && t !== from[k]));
    // the colour an icon is painted in (the app's primary instead of the kit's): the kit instance keeps its own unless it is overridden
    const colorsFrom = (v.layer['iconColors'] ?? {}) as Record<string, unknown>;
    const colorsTo = (h.layer['iconColors'] ?? {}) as Record<string, unknown>;
    const iconColors = Object.fromEntries(Object.entries(colorsTo).filter(([k, c]) => JSON.stringify(c) !== JSON.stringify(colorsFrom[k])));
    // a kit instance is as wide as its content (a button as its label): the other text makes another width
    const width = Number(h.layer.width ?? 0);
    const height = Number(h.layer.height ?? 0);
    const resized = Math.abs(width - Number(v.layer.width ?? 0)) > 1 || Math.abs(height - Number(v.layer.height ?? 0)) > 1;
    if (!Object.keys(properties).length && !Object.keys(iconColors).length && !resized) continue;
    const name = String(v.layer.name ?? '');
    const nth = instances.slice(0, instances.findIndex((f) => f.layer === v.layer)).filter((f) => String(f.layer.name ?? '').toLowerCase().includes(name.toLowerCase())).length;
    out.push({ name, nth, properties, ...(Object.keys(iconColors).length && { iconColors }), ...(resized && { size: { width, height } }) });
  }
  return out;
}

const near = (a: unknown, b: unknown, tolerance: number): boolean => Math.abs(Number(a ?? 0) - Number(b ?? 0)) <= tolerance;

/** The type size, line height, weight and family of two texts match. */
export function sameTextStyle(a: BuildLayer, b: BuildLayer): boolean {
  return near(a['fontSize'], b['fontSize'], 0.5) && near(a['lineHeight'], b['lineHeight'], 0.5) && near(a['fontWeight'], b['fontWeight'], 0) && (a['fontFamily'] ?? '') === (b['fontFamily'] ?? '');
}

/** Mode, alignment, gap and padding of two auto layout frames match. */
export function sameLayout(a: BuildLayer, b: BuildLayer, tolerance = 4): boolean {
  const pad = (l: BuildLayer) => ((l['padding'] as number[] | undefined) ?? [0, 0, 0, 0]).slice(0, 4);
  return a['layout'] === b['layout'] && (a['mainAlign'] ?? 'min') === (b['mainAlign'] ?? 'min') && (a['crossAlign'] ?? 'min') === (b['crossAlign'] ?? 'min') && near(a['gap'], b['gap'], tolerance) && pad(a).every((p, i) => near(p, pad(b)[i], tolerance));
}

/** The number of lines a text shows: a text that wraps at another width is another state. */
export function lines(text: BuildLayer): number {
  return Math.max(1, Math.round(Number(text.height ?? 0) / Number(text['lineHeight'] ?? Number(text['fontSize'] ?? 14) * 1.4)));
}

/** A raster or vector picture (an `img`, an svg, a background image) is drawn by this layer. */
export function hasPicture(l: BuildLayer): boolean {
  return l.type === 'image' || l.type === 'svg' || !!l['bgImage'];
}

/** What the picture is: the stored file of a raster, the markup of a vector. */
export function pictureOf(l: BuildLayer): string {
  const b = l['bgImage'] as { file?: string; src?: string } | undefined;
  return String(l['file'] ?? l['src'] ?? b?.file ?? b?.src ?? l['markup'] ?? '');
}

/** The stored file of a raster picture (an `img`, a canvas), undefined for a vector or a background image: only a raster can be replaced by an override. */
export function rasterFile(l: BuildLayer): string | undefined {
  const f = l.type === 'image' ? l['file'] : undefined;
  return typeof f === 'string' && f && !f.endsWith('.svg') ? f : undefined;
}

/** The same picture, or two rasters (an instance shows another file by an override of the image fill). */
const samePicture = (a: BuildLayer, b: BuildLayer): boolean => pictureOf(a) === pictureOf(b) || (rasterFile(a) !== undefined && rasterFile(b) !== undefined);

/**
 * The rasters of the host that show another file or fit than the variant's, paired by aligning the layers. Found in the node by
 * the layer name and the position among the pictures of the variant whose name contains it (`node.find` matches substrings).
 */
export function alignPictureOverrides(variant: BuildLayer[], host: BuildLayer[]): { name: string; nth: number; file: string; fit?: string }[] {
  const pictures = flatten(variant).filter((f) => rasterFile(f.layer) !== undefined);
  const out: { name: string; nth: number; file: string; fit?: string }[] = [];
  for (const [v, h] of alignLayers(variant, host).pairs) {
    const from = rasterFile(v.layer);
    const to = rasterFile(h.layer);
    if (!from || !to || (from === to && v.layer['fit'] === h.layer['fit'])) continue;
    const name = String(v.layer.name ?? '');
    out.push({ name, nth: pictures.slice(0, pictures.findIndex((f) => f.layer === v.layer)).filter((f) => String(f.layer.name ?? '').toLowerCase().includes(name.toLowerCase())).length, file: to, ...(h.layer['fit'] !== undefined && { fit: String(h.layer['fit']) }) });
  }
  return out;
}

/** Why a variant does not fit a host: one entry per failed criterion, with the layer path and both values. */
export interface FitReason {
  check: 'structure' | 'text' | 'text-style' | 'lines' | 'image' | 'kit-variant' | 'layout' | 'position';
  path?: string;
  prop?: string;
  variant?: unknown;
  use?: unknown;
  missing?: string[];
  extra?: string[];
}

const box = (l: BuildLayer) => `${Math.round(Number(l.x ?? 0))},${Math.round(Number(l.y ?? 0))} ${Math.round(Number(l.width ?? 0))}x${Math.round(Number(l.height ?? 0))}`;

/** Every criterion of the fit test (structure, texts, kit state, style, lines, pictures, layout, place) that fails, with where. */
export function explainFit(variant: BuildLayer[], host: BuildLayer[], tolerance = 4, responsive = false): FitReason[] {
  const out: FitReason[] = [];
  const a = flatten(variant);
  const b = flatten(host);
  const { pairs } = alignLayers(variant, host);
  // the layers themselves: `alignLayers` flattens on its own
  const inV = new Set(pairs.map(([v]) => v.layer));
  const inH = new Set(pairs.map(([, h]) => h.layer));
  const missing = a.filter((f) => !inV.has(f.layer)).map((f) => f.path as string);
  const extra = b.filter((f) => !inH.has(f.layer)).map((f) => f.path as string);
  if (missing.length || extra.length) out.push({ check: 'structure', missing: missing.slice(0, 8), extra: extra.slice(0, 8) });
  const unpaired = b.filter((f) => f.text !== undefined && !inH.has(f.layer));
  if (unpaired.length) out.push({ check: 'text', extra: unpaired.slice(0, 5).map((f) => `${f.path}: ${String(f.layer['characters'] ?? '').slice(0, 30)}`) });
  const close = (x: unknown, y: unknown) => Math.abs(Number(x ?? 0) - Number(y ?? 0)) <= tolerance;
  for (const [v, h] of pairs) {
    const path = v.path;
    if (v.text !== undefined) {
      if (!sameTextStyle(v.layer, h.layer)) out.push({ check: 'text-style', path, variant: `${v.layer['fontSize']}/${v.layer['lineHeight']}`, use: `${h.layer['fontSize']}/${h.layer['lineHeight']}` });
      if (close(v.layer.width, h.layer.width) && lines(v.layer) !== lines(h.layer)) out.push({ check: 'lines', path, variant: lines(v.layer), use: lines(h.layer) });
    }
    if (v.layer.type === 'instance' && h.layer.type === 'instance') {
      const k = (l: BuildLayer) => ({ variants: l['variants'] ?? {}, booleans: l['booleans'] ?? {} });
      if (JSON.stringify(k(v.layer)) !== JSON.stringify(k(h.layer))) out.push({ check: 'kit-variant', path, variant: k(v.layer), use: k(h.layer) });
    }
    if (hasPicture(v.layer) || hasPicture(h.layer)) {
      if (!close(v.layer.width, h.layer.width) || !close(v.layer.height, h.layer.height) || !samePicture(v.layer, h.layer)) {
        out.push({ check: 'image', path, variant: `${pictureOf(v.layer).slice(0, 12)}/${Math.round(Number(v.layer.width ?? 0))}`, use: `${pictureOf(h.layer).slice(0, 12)}/${Math.round(Number(h.layer.width ?? 0))}` });
      }
    }
    if (v.layer['layout'] && h.layer['layout'] && !sameLayout(v.layer, h.layer, tolerance)) {
      for (const prop of ['layout', 'mainAlign', 'crossAlign', 'gap', 'padding']) {
        if (JSON.stringify(v.layer[prop] ?? null) !== JSON.stringify(h.layer[prop] ?? null)) out.push({ check: 'layout', path, prop, variant: v.layer[prop], use: h.layer[prop] });
      }
    }
    const decided = responsive && (v.layer['layout'] || (v.parent?.['layout'] && !v.layer['layoutAbsolute']));
    if (!decided && v.text === undefined && !hasPicture(v.layer) && !(close(v.layer.x, h.layer.x) && close(v.layer.y, h.layer.y) && close(v.layer.width, h.layer.width) && close(v.layer.height, h.layer.height))) {
      out.push({ check: 'position', path, variant: box(v.layer), use: box(h.layer) });
    }
  }
  return out.slice(0, 25);
}
