import { DEFAULT_THRESHOLDS } from '../config/config';
import { emptyOverrides } from '../catalog/catalog';
import { evaluateVisual, resolveThresholds, VisualInput } from './visual';

const base = (over: Partial<VisualInput> = {}): VisualInput => ({
  key: 'proj/Btn/0',
  mode: 'light',
  className: 'Btn',
  overlay: false,
  diff: { ratio: 0.01, pixels: 500, sizeDelta: 0, regions: [] },
  panels: null,
  overrides: emptyOverrides(),
  thresholds: { ...DEFAULT_THRESHOLDS, minPixels: 200 },
  ...over,
});
const region = (x: number, y: number, tiles = 4) => ({ x, y, width: 32, height: 32, tiles, pixels: 100 });

describe('resolveThresholds', () => {
  it('lets overrides.json defaults win over the base', () => {
    const o = emptyOverrides();
    o.defaults = { maxDiff: 0.2, tile: 8 };
    expect(resolveThresholds(o, DEFAULT_THRESHOLDS)).toEqual({ ...DEFAULT_THRESHOLDS, maxDiff: 0.2, tile: 8 });
    expect(resolveThresholds(undefined, DEFAULT_THRESHOLDS)).toEqual(DEFAULT_THRESHOLDS);
  });
});

describe('evaluateVisual', () => {
  it('passes a close render', () => {
    const { entry, findings } = evaluateVisual(base());
    expect(findings).toEqual([]);
    expect(entry).toMatchObject({ key: 'proj/Btn/0', mode: 'light', ratio: 0.01, max: 0.1, spots: [], accepted: [] });
  });

  it('fails above maxDiff only with more than minPixels differing pixels', () => {
    expect(evaluateVisual(base({ diff: { ratio: 0.5, pixels: 100, sizeDelta: 0, regions: [] } })).findings).toEqual([]);
    const { findings } = evaluateVisual(base({ diff: { ratio: 0.5, pixels: 300, sizeDelta: 0, regions: [] } }));
    expect(findings).toEqual([{ check: 'visual', item: 'proj/Btn/0 (light)', message: '50.0 % of the pixels differ (allowed 10.0 %)' }]);
  });

  it('a class overrides maxDiff, minPixels and minTiles', () => {
    const overrides = emptyOverrides();
    overrides.classes['Btn'] = { maxDiff: 0.9, minPixels: 1000, minTiles: 1 };
    const r = evaluateVisual(base({ overrides, diff: { ratio: 0.5, pixels: 300, sizeDelta: 0, regions: [region(0, 0, 1)] } }));
    expect(r.entry.max).toBe(0.9);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0].message).toMatch(/1 region\(s\) differ locally/);
  });

  it('reports hot spots at or over minTiles, with the diff image', () => {
    const regions = [region(16, 32), region(200, 200, 3)];
    const { findings, entry } = evaluateVisual(base({ diffImage: 'tmp/x.diff.png', diff: { ratio: 0, pixels: 0, sizeDelta: 0, regions } }));
    expect(findings).toEqual([
      { check: 'visual', item: 'proj/Btn/0 (light)', message: '1 region(s) differ locally, worst 32x32 at 16,32 (diff image: tmp/x.diff.png)' },
    ]);
    expect(entry.spots).toHaveLength(1);
  });

  it('moves accepted hot spots out of the findings and keeps why and category', () => {
    const overrides = emptyOverrides();
    overrides.accept.push({ key: 'Btn/0 ', category: 'kit-gap', set: 's', why: 'kit lacks it' });
    const { findings, entry } = evaluateVisual(base({ overrides, diff: { ratio: 0, pixels: 0, sizeDelta: 0, regions: [region(0, 0)] } }));
    expect(findings).toEqual([]);
    expect(entry.spots).toEqual([]);
    expect(entry.accepted).toEqual([{ ...region(0, 0), why: 'kit lacks it', category: 'kit-gap' }]);
  });

  it('compares only the overlay panel of an overlay variant', () => {
    const regions = [region(0, 0), region(300, 300)];
    const panels = [{ x: 280, y: 280, width: 100, height: 100 }];
    const { entry } = evaluateVisual(base({ overlay: true, panels, diff: { ratio: 0, pixels: 0, sizeDelta: 0, regions } }));
    expect(entry.spots).toEqual([region(300, 300)]);
    // no panels known: everything counts
    expect(evaluateVisual(base({ overlay: true, panels: null, diff: { ratio: 0, pixels: 0, sizeDelta: 0, regions } })).entry.spots).toHaveLength(2);
  });

  it('keeps only the five worst spots in the entry but reports the full count', () => {
    const regions = Array.from({ length: 7 }, (_, i) => region(i * 40, 0));
    const { entry, findings } = evaluateVisual(base({ diff: { ratio: 0, pixels: 0, sizeDelta: 0, regions } }));
    expect(entry.spots).toHaveLength(5);
    expect(findings[0].message).toMatch(/^7 region/);
  });

  it('reports a size difference over 2 px', () => {
    expect(evaluateVisual(base({ diff: { ratio: 0, pixels: 0, sizeDelta: 2, regions: [] } })).findings).toEqual([]);
    expect(evaluateVisual(base({ diff: { ratio: 0, pixels: 0, sizeDelta: 3, regions: [] } })).findings[0].message).toBe('size differs by 3 px');
  });
});
