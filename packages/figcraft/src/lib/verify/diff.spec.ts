import { diffRasters, edgeMap, flattenOnto, hotRegions, DiffOptions } from './diff';
import { Raster } from './png';

const raster = (w: number, h: number, rgba: [number, number, number, number]): Raster => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};
const rect = (r: Raster, x0: number, y0: number, w: number, h: number, rgba: [number, number, number, number]) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) r.data.set(rgba, (y * r.width + x) * 4);
  return r;
};
const px = (r: Raster, x: number, y: number) => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));
const OPTS: DiffOptions = { bg: { r: 255, g: 255, b: 255 }, tile: 16, tileShare: 0.12, edge: 40 };
const WHITE: [number, number, number, number] = [255, 255, 255, 255];
const BLACK: [number, number, number, number] = [0, 0, 0, 255];

describe('flattenOnto', () => {
  it('composites transparency over the background and crops', () => {
    const r = raster(2, 2, [0, 0, 0, 0]);
    r.data.set([0, 0, 0, 255], 0);
    r.data.set([255, 0, 0, 128], 4);
    const out = flattenOnto(r, { r: 10, g: 20, b: 30 }, 2, 1);
    expect(Array.from(out)).toEqual([0, 0, 0, 255, 133, 10, 15, 255]);
  });
});

describe('edgeMap', () => {
  it('marks the pixels beside a luminance step over the threshold, not the border', () => {
    const r = rect(raster(8, 5, WHITE), 4, 0, 4, 5, BLACK);
    const e = edgeMap(r.data, 8, 5, 40);
    expect(e[2 * 8 + 3]).toBe(1);
    expect(e[2 * 8 + 4]).toBe(1);
    expect(e[2 * 8 + 1]).toBe(0);
    expect(e[2 * 8 + 6]).toBe(0);
    expect(e[0 * 8 + 3]).toBe(0);
  });

  it('ignores steps at or under the threshold', () => {
    const r = rect(raster(8, 5, WHITE), 4, 0, 4, 5, [200, 200, 200, 255]);
    expect(edgeMap(r.data, 8, 5, 60).every((v) => v === 0)).toBe(true);
  });
});

describe('hotRegions', () => {
  it('joins neighbouring hot tiles and sorts by pixels', () => {
    // 4x2 tiles of 16 px: hot = (0,0) (1,0) and (3,1)
    const tiles = new Uint16Array(8);
    tiles[0] = 100;
    tiles[1] = 50;
    tiles[7] = 200;
    const regions = hotRegions(tiles, 64, 32, 16, 0.12);
    expect(regions).toEqual([
      { x: 48, y: 16, width: 16, height: 16, tiles: 1, pixels: 200 },
      { x: 0, y: 0, width: 32, height: 16, tiles: 2, pixels: 150 },
    ]);
  });

  it('needs tileShare of the tile area (edge tiles are smaller)', () => {
    const tiles = new Uint16Array(2);
    tiles[0] = 30; // 30 < .12 * 256
    tiles[1] = 5; // right tile is 4 px wide: .12 * 16*4 = 7.68
    expect(hotRegions(tiles, 20, 16, 16, 0.12)).toEqual([]);
    tiles[1] = 8;
    expect(hotRegions(tiles, 20, 16, 16, 0.12)).toHaveLength(1);
  });
});

describe('diffRasters', () => {
  it('finds nothing in identical images', () => {
    const a = rect(raster(64, 32, WHITE), 8, 8, 20, 20, BLACK);
    const r = diffRasters(a, a, OPTS);
    expect(r).toMatchObject({ pixels: 0, ratio: 0, sizeDelta: 0, regions: [], width: 64, height: 32 });
    expect(px(r.diff, 0, 0)).toEqual([255, 255, 255, 64]);
  });

  it('forgives a colour change below the threshold and a one pixel shift of an edge', () => {
    const a = rect(raster(64, 32, WHITE), 8, 8, 20, 20, BLACK);
    const b = rect(raster(64, 32, WHITE), 9, 8, 20, 20, BLACK);
    const r = diffRasters(a, b, OPTS);
    expect(r.pixels).toBe(0);
    expect(r.regions).toEqual([]);
    const c = raster(4, 4, [100, 100, 100, 255]);
    const d = raster(4, 4, [103, 100, 100, 255]);
    expect(diffRasters(c, d, OPTS).pixels).toBe(0);
  });

  it('counts every pixel of a recoloured area and marks it red', () => {
    const r = diffRasters(raster(10, 10, WHITE), raster(10, 10, BLACK), OPTS);
    expect(r.pixels).toBe(100);
    expect(r.ratio).toBe(1);
    expect(px(r.diff, 3, 3)).toEqual([255, 0, 0, 255]);
  });

  it('reports a moved shape as hot regions and outlines them blue', () => {
    const a = rect(raster(128, 64, WHITE), 8, 8, 40, 40, BLACK);
    const b = rect(raster(128, 64, WHITE), 72, 8, 40, 40, BLACK);
    const r = diffRasters(a, b, OPTS);
    expect(r.pixels).toBeGreaterThan(0);
    expect(r.regions.length).toBeGreaterThanOrEqual(2);
    expect(r.regions[0].tiles).toBeGreaterThanOrEqual(2);
    const first = r.regions[0];
    expect(px(r.diff, first.x, first.y)).toEqual([0, 90, 255, 230]);
    expect(r.regions.some((g) => g.x <= 8 && 8 < g.x + g.width)).toBe(true);
    expect(r.regions.some((g) => g.x <= 72 && 72 < g.x + g.width)).toBe(true);
  });

  it('compares the common area and reports the size delta', () => {
    const r = diffRasters(raster(10, 10, WHITE), raster(12, 9, WHITE), OPTS);
    expect(r).toMatchObject({ width: 10, height: 9, sizeDelta: 2, pixels: 0 });
  });

  it('flattens transparency on the surface colour of the mode', () => {
    const a = raster(8, 8, [0, 0, 0, 0]);
    const b = raster(8, 8, [20, 30, 40, 255]);
    expect(diffRasters(a, b, { ...OPTS, bg: { r: 20, g: 30, b: 40 } }).pixels).toBe(0);
    expect(diffRasters(a, b, OPTS).pixels).toBe(64);
  });
});
