import type { HotSpot } from './types';
import type { Raster } from './png';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface DiffOptions {
  /** the surface colour of the mode both images are flattened on */
  bg: Rgb;
  /** edge of a hot-spot tile in pixels */
  tile: number;
  /** share of a tile's pixels that are an unmatched edge for it to be hot */
  tileShare: number;
  /** a luminance step (0..255) between a pixel's neighbours that makes it an edge */
  edge: number;
}

export interface DiffOutcome {
  /** differing pixels / compared pixels */
  ratio: number;
  /** differing pixels */
  pixels: number;
  width: number;
  height: number;
  /** the larger difference of the two images' widths and heights */
  sizeDelta: number;
  /** hot-spot regions, the worst (most unmatched edge pixels) first */
  regions: HotSpot[];
  /** the diff image: differing pixels red, unmatched edges magenta, the rest the first image in grey */
  diff: Raster;
}

/** Composites an image over `bg` and crops it to `w` x `h`; the result is opaque RGBA. */
export function flattenOnto(r: Raster, bg: Rgb, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * r.width + x) * 4;
      const o = (y * w + x) * 4;
      const a = r.data[s + 3];
      out[o] = Math.round((r.data[s] * a + bg.r * (255 - a)) / 255);
      out[o + 1] = Math.round((r.data[s + 1] * a + bg.g * (255 - a)) / 255);
      out[o + 2] = Math.round((r.data[s + 2] * a + bg.b * (255 - a)) / 255);
      out[o + 3] = 255;
    }
  return out;
}

/**
 * Edges (a luminance step over `edge` to the horizontal or vertical neighbours): where shapes and glyphs are,
 * whatever their colour. The outermost row and column are never edges.
 */
export function edgeMap(rgba: Uint8Array, w: number, h: number, edge: number): Uint8Array {
  const g = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) g[k] = rgba[k * 4] * 0.299 + rgba[k * 4 + 1] * 0.587 + rgba[k * 4 + 2] * 0.114;
  const e = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x;
      if (Math.max(Math.abs(g[k + 1] - g[k - 1]), Math.abs(g[k + w] - g[k - w])) > edge) e[k] = 1;
    }
  return e;
}

/**
 * Hot spots: tiles where many edges have no counterpart in the other image (`tiles` counts them per tile),
 * joined with their 4-neighbours into regions. A share of the whole image hides a wrong part (a label over the
 * value, a missing padding, text 8px to the side) in a large view; a region does not.
 */
export function hotRegions(tiles: Uint16Array, w: number, h: number, T: number, tileShare: number): HotSpot[] {
  const tw = Math.ceil(w / T);
  const th = Math.ceil(h / T);
  const hot = new Uint8Array(tw * th);
  for (let k = 0; k < tiles.length; k++) {
    const cw = Math.min(T, w - (k % tw) * T);
    const ch = Math.min(T, h - Math.floor(k / tw) * T);
    if (tiles[k] >= tileShare * cw * ch) hot[k] = 1;
  }
  const regions: HotSpot[] = [];
  const seen = new Uint8Array(tw * th);
  for (let k = 0; k < hot.length; k++) {
    if (!hot[k] || seen[k]) continue;
    const stack = [k];
    seen[k] = 1;
    let x0 = tw;
    let y0 = th;
    let x1 = 0;
    let y1 = 0;
    let count = 0;
    let px = 0;
    while (stack.length) {
      const c = stack.pop() as number;
      const cx = c % tw;
      const cy = Math.floor(c / tw);
      count++;
      px += tiles[c];
      x0 = Math.min(x0, cx);
      y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx);
      y1 = Math.max(y1, cy);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const ny = cy + dy;
        const nk = ny * tw + nx;
        if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
        if (hot[nk] && !seen[nk]) {
          seen[nk] = 1;
          stack.push(nk);
        }
      }
    }
    regions.push({ x: x0 * T, y: y0 * T, width: (x1 - x0 + 1) * T, height: (y1 - y0 + 1) * T, tiles: count, pixels: px });
  }
  regions.sort((p, q) => q.pixels - p.pixels);
  return regions;
}

// A YIQ colour distance like pixelmatch's, threshold 0.15; antialiased edges are not excused, so the number is a
// little stricter.
const yiq = (r: number, g: number, b: number): [number, number, number] => [
  r * 0.29889531 + g * 0.58662247 + b * 0.11448223,
  r * 0.59597799 - g * 0.2741761 - b * 0.32180189,
  r * 0.21147017 - g * 0.52261711 + b * 0.31114694,
];
const MAX_DELTA = 35215 * 0.15 * 0.15;
const delta = (p: Uint8Array, i: number, q: Uint8Array, j: number): number => {
  const [y1, i1, q1] = yiq(p[i], p[i + 1], p[i + 2]);
  const [y2, i2, q2] = yiq(q[j], q[j + 1], q[j + 2]);
  return 0.5053 * (y1 - y2) ** 2 + 0.299 * (i1 - i2) ** 2 + 0.1957 * (q1 - q2) ** 2;
};

/**
 * Compares two images (the common top-left area), both flattened on the mode's surface colour. A pixel differs
 * when its colour distance exceeds the threshold and no pixel of the other image within one pixel matches it
 * (glyph positioning differs a pixel between Chrome and FigCraft). Edges without a counterpart within a pixel
 * count per tile and become hot-spot regions.
 */
export function diffRasters(ra: Raster, rb: Raster, opts: DiffOptions): DiffOutcome {
  const w = Math.min(ra.width, rb.width);
  const h = Math.min(ra.height, rb.height);
  const pa = flattenOnto(ra, opts.bg, w, h);
  const pb = flattenOnto(rb, opts.bg, w, h);
  const T = opts.tile;
  const tw = Math.ceil(w / T);
  const th = Math.ceil(h / T);
  const tiles = new Uint16Array(tw * th);

  const near = (p: Uint8Array, q: Uint8Array, x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        if (delta(p, (y * w + x) * 4, q, (yy * w + xx) * 4) <= MAX_DELTA) return true;
      }
    return false;
  };
  const ea = edgeMap(pa, w, h, opts.edge);
  const eb = edgeMap(pb, w, h, opts.edge);
  const nearEdge = (e: Uint8Array, x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && e[yy * w + xx]) return true;
      }
    return false;
  };

  const out = new Uint8Array(w * h * 4);
  let n = 0;
  for (let i = 0; i < pa.length; i += 4) {
    const k = i / 4;
    const x = k % w;
    const y = Math.floor(k / w);
    const g = (pa[i] + pa[i + 1] + pa[i + 2]) / 3;
    const differs = delta(pa, i, pb, i) > MAX_DELTA && (!near(pa, pb, x, y) || !near(pb, pa, x, y));
    // An edge in one image with none within a pixel in the other: a part moved, grew or is missing.
    const moved = (ea[k] && !nearEdge(eb, x, y)) || (eb[k] && !nearEdge(ea, x, y));
    if (moved) tiles[Math.floor(y / T) * tw + Math.floor(x / T)]++;
    if (differs) {
      n++;
      out.set(moved ? [255, 0, 160, 255] : [255, 0, 0, 255], i);
    } else if (moved) out.set([255, 0, 160, 255], i);
    else out.set([g, g, g, 64], i);
  }
  const regions = hotRegions(tiles, w, h, T, opts.tileShare);
  // The worst regions outlined in blue (2 px, inside the region) on the diff image.
  for (const r of regions.slice(0, 5))
    for (let y = r.y; y < Math.min(h, r.y + r.height); y++)
      for (let x = r.x; x < Math.min(w, r.x + r.width); x++)
        if (x < r.x + 2 || y < r.y + 2 || x >= r.x + r.width - 2 || y >= r.y + r.height - 2) out.set([0, 90, 255, 230], (y * w + x) * 4);
  return {
    ratio: n / Math.max(1, w * h),
    pixels: n,
    width: w,
    height: h,
    sizeDelta: Math.max(Math.abs(ra.width - rb.width), Math.abs(ra.height - rb.height)),
    regions,
    diff: { width: w, height: h, data: out },
  };
}
