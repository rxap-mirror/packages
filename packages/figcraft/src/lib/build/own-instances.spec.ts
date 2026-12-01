import { alignPictureOverrides, alignTextOverrides, bestVariant, explainFit, kitInstanceOverrides, kitInstancesSame, singleLine, layerKids, positionsClose, shapeOf, textOverrides, textsOf, MISMATCH_BELOW } from './own-instances';
import type { BuildLayer } from './types';

const frame = (name: string, children: BuildLayer[] = [], extra: Partial<BuildLayer> = {}): BuildLayer => ({ type: 'frame', name, children, width: 100, height: 40, ...extra });
const text = (characters: string): BuildLayer => ({ type: 'text', name: 'span', characters, width: 40, height: 16 });

const row = (label: string) => [frame('div.row', [frame('mat-icon.icon'), text(label)])];
const card = (label: string) => [frame('div.card', [frame('div.title', [text(label)]), frame('div.body')])];

describe('shapeOf and textsOf', () => {
  it('lists the layers depth first without their text content, and the texts in the same order', () => {
    const tree = row('Open');
    expect(shapeOf(tree)).toEqual(['frame:div.row', 'frame:mat-icon.icon', 'text:span']);
    expect(textsOf(tree)).toEqual(['Open']);
  });
});

describe('bestVariant', () => {
  const variants = [
    { key: 'row', tree: row('x'), width: 100, height: 40 },
    { key: 'card', tree: card('x'), width: 100, height: 40 },
  ];

  it('picks the variant with the same structure, whatever the texts say', () => {
    expect(bestVariant(row('Other'), variants)).toMatchObject({ key: 'row', exact: true });
    expect(bestVariant(card('Other'), variants)).toMatchObject({ key: 'card', exact: true });
  });

  it('breaks a tie by the closer size', () => {
    const v = [
      { key: 'small', tree: row('x'), width: 100, height: 40 },
      { key: 'large', tree: row('x'), width: 400, height: 40 },
    ];
    expect(bestVariant(row('x'), v, { width: 380, height: 40 })?.key).toBe('large');
  });

  it('still returns the nearest variant when none fits well, and says so (instance-mismatch)', () => {
    const odd = [frame('section.other', [frame('a'), frame('b'), frame('c')])];
    const best = bestVariant(odd, variants);
    expect(best?.exact).toBe(false);
    expect(best!.score).toBeLessThan(MISMATCH_BELOW);
  });

  it('is undefined without variants', () => {
    expect(bestVariant(row('x'), [])).toBeUndefined();
  });
});

describe('textOverrides', () => {
  it('lists the texts that differ, by position', () => {
    expect(textOverrides(['A', 'B', 'C'], ['A', 'X', 'C'])).toEqual([{ index: 1, characters: 'X' }]);
  });
  it('returns undefined when the number of texts differs (they cannot be paired)', () => {
    expect(textOverrides(['A'], ['A', 'B'])).toBeUndefined();
  });
});

describe('alignTextOverrides', () => {
  const t = (c: string, name = 'span'): BuildLayer => ({ type: 'text', name, characters: c });
  it('pairs the texts of equal structure by position', () => {
    expect(alignTextOverrides([frame('a', [t('x'), t('y')])], [frame('a', [t('x'), t('z')])])).toEqual({ overrides: [{ index: 1, characters: 'z', from: 'y', nth: 0 }], unpaired: 0 });
  });
  it('still pairs the texts both have when the host shows one text less or more', () => {
    const variant = [frame('a', [t('title', 'h'), frame('b', [t('body', 'p')]), t('footer', 'f')])];
    const less = [frame('a', [t('Other title', 'h'), t('Other footer', 'f')])];
    expect(alignTextOverrides(variant, less)).toEqual({ overrides: [{ index: 0, characters: 'Other title', from: 'title', nth: 0 }, { index: 2, characters: 'Other footer', from: 'footer', nth: 0 }], unpaired: 0 });
    const more = [frame('a', [t('title', 'h'), t('extra', 'e'), t('body2', 'p')])];
    const r = alignTextOverrides([frame('a', [t('title', 'h'), t('body', 'p')])], more);
    expect(r.overrides).toEqual([{ index: 1, characters: 'body2', from: 'body', nth: 0 }]);
    expect(r.unpaired).toBe(1);
  });
});

describe('slots and positions', () => {
  it('layerKids adds the content of the slots of a kit instance to its children', () => {
    const inst: BuildLayer = { type: 'instance', name: 'sheet', children: [frame('a')], slots: { body: { children: [frame('b')] }, foot: { children: [frame('c')] } } };
    expect(layerKids(inst).map((l) => l.name)).toEqual(['a', 'b', 'c']);
    expect(shapeOf([inst])).toEqual(['instance:sheet', 'frame:a', 'frame:b', 'frame:c']);
  });

  it('positionsClose: the same structure at another place or size is another state, texts are left out', () => {
    const at = (x: number) => [frame('row', [frame('btn', [], { x, width: 100 }), { type: 'text', name: 'span', characters: 'x', x: 5, width: 10 }])];
    expect(positionsClose(at(0), at(2))).toBe(true);
    expect(positionsClose(at(0), at(60))).toBe(false); // centred instead of at the start
    const text = (x: number, w: number) => [frame('row', [{ type: 'text', name: 'span', characters: 'x', x, width: w }])];
    expect(positionsClose(text(0, 10), text(40, 90))).toBe(true);
    // runs in a row: the highlighted part slides when the text before it is wider
    const runs = (w: number) => [frame('row', [{ type: 'text', name: 'span', characters: 'a', x: 0, width: w }, { type: 'text', name: 'mark', characters: 'b', x: w, width: 30 }])];
    expect(positionsClose(runs(100), runs(102))).toBe(true);
    expect(positionsClose(runs(100), runs(180))).toBe(false);
  });
});

describe('positionsClose of a responsive variant', () => {
  const row = (title: number, badge: number): BuildLayer[] => [
    frame('div.flex', [frame('span.truncate', [{ type: 'text', name: 'span', characters: 't', x: 0, width: title }], { x: 32, width: title }), frame('ed-count-badge', [], { x: badge, width: 23 })], { layout: 'horizontal', width: 300 }),
  ];
  it('ignores what the auto layout decides (width of the row, place of its children), another width of the title is the same state', () => {
    expect(positionsClose(row(89, 129), row(45, 85), 4, false)).toBe(false);
    expect(positionsClose(row(89, 129), row(45, 85), 4, true)).toBe(true);
  });
  it('still compares frames that no layout places', () => {
    const abs = (x: number) => [frame('wrap', [frame('child', [], { x, width: 20 }), frame('other', [], { x: 100, width: 20 })])];
    expect(positionsClose(abs(0), abs(50), 4, true)).toBe(false);
  });
});

describe('kitInstancesSame', () => {
  const button = (label: string, disabled = false): BuildLayer[] => [frame('footer', [{ type: 'instance', name: 'button', variants: { appearance: 'text', disabled }, texts: { label } }])];
  it('is the same state only with the same variant and switches of the kit instances (the texts are overridden)', () => {
    expect(kitInstancesSame(button('Show full content'), button('Show full content'))).toBe(true);
    expect(kitInstancesSame(button('Show full content'), button('Loading...', true))).toBe(false);
    expect(kitInstancesSame(button('Show full content'), button('Loading...'))).toBe(true); // another text is an override
  });
});

describe('kitInstanceOverrides and singleLine', () => {
  const field = (value: string, label = 'File name'): BuildLayer[] => [frame('dialog', [{ type: 'instance', name: 'mat-form-field', texts: { label, value } }, { type: 'instance', name: 'mat-form-field', texts: { label: 'Other', value: 'x' } }])];
  it('lists the texts of nested kit instances that differ, by the name and position of the instance', () => {
    expect(kitInstanceOverrides(field('manual-mx-9'), field('pump-station'))).toEqual([{ name: 'mat-form-field', nth: 0, properties: { value: 'pump-station' } }]);
    expect(kitInstanceOverrides(field('a'), field('a'))).toEqual([]);
  });
  it('a text of one line is about one line high', () => {
    expect(singleLine({ type: 'text', height: 20, lineHeight: 20 })).toBe(true);
    expect(singleLine({ type: 'text', height: 60, lineHeight: 20 })).toBe(false);
  });
});

describe('alignTextOverrides of nested content', () => {
  const t = (c: string, extra: Record<string, unknown> = {}): BuildLayer => ({ type: 'text', name: 'x', characters: c, ...extra });
  it('compares by what the main variant shows, finds by what the component has in its variant (fcRaw)', () => {
    // the nested badge is "3" in its component, a main variant sets it to "4"; the usage shows "3" again
    const variant = [frame('a', [t('4', { fcRaw: '3' })])];
    expect(alignTextOverrides(variant, [frame('a', [t('3')])]).overrides).toEqual([{ index: 0, characters: '3', from: '3', nth: 0 }]);
    // and nothing to override when the usage shows what the main variant shows
    expect(alignTextOverrides(variant, [frame('a', [t('4')])]).overrides).toEqual([]);
  });
});

describe('layout and text style decide the state', () => {
  const col = (crossAlign: string, fontSize = 14): BuildLayer[] => [frame('col', [{ type: 'text', name: 't', characters: 'x', fontSize, lineHeight: 20 }], { layout: 'vertical', mainAlign: 'min', crossAlign, gap: 0, padding: [0, 0, 0, 0] })];
  it('another alignment of an auto layout frame is another state, even in a responsive variant', () => {
    expect(positionsClose(col('center'), col('center'), 4, true)).toBe(true);
    expect(positionsClose(col('center'), col('min'), 4, true)).toBe(false);
  });
  it('another type size is another state', () => {
    expect(positionsClose(col('min', 14), col('min', 16), 4, true)).toBe(false);
  });
});

describe('a text that wraps differently is another state', () => {
  const para = (height: number): BuildLayer[] => [frame('p', [{ type: 'text', name: 't', characters: 'x', fontSize: 14, lineHeight: 20, height }], { layout: 'vertical', crossAlign: 'min', mainAlign: 'min', gap: 0, padding: [0, 0, 0, 0] })];
  it('one line against three lines derives a variant, even in a responsive variant', () => {
    expect(positionsClose(para(20), para(20), 4, true)).toBe(true);
    expect(positionsClose(para(20), para(60), 4, true)).toBe(false);
    // at another width a text wraps differently by itself: no reason to derive
    const wide = (w: number, height: number): BuildLayer[] => [frame('p', [{ type: 'text', name: 't', characters: 'x', fontSize: 14, lineHeight: 20, height, width: w }], { layout: 'vertical', crossAlign: 'min', mainAlign: 'min', gap: 0, padding: [0, 0, 0, 0] })];
    expect(positionsClose(wide(400, 20), wide(200, 60), 4, true)).toBe(true);
  });
});

describe('pictures decide the variant', () => {
  const img = (w: number, file: string): BuildLayer[] => [frame('col', [{ type: 'image', name: 'img.w-full', file, width: w, height: 100 }], { layout: 'vertical', crossAlign: 'min', mainAlign: 'min', gap: 0, padding: [0, 0, 0, 0] })];
  it('another size or another file of a picture is another state, even where a layout places it', () => {
    expect(positionsClose(img(324, 'a'), img(324, 'a'), 4, true)).toBe(true);
    expect(positionsClose(img(832, 'a'), img(324, 'a'), 4, true)).toBe(false);
    // a raster of another file at the same size is an override of the instance, not another state
    expect(positionsClose(img(324, 'a.png'), img(324, 'b.png'), 4, true)).toBe(true);
    expect(positionsClose(img(832, 'a.png'), img(324, 'b.png'), 4, true)).toBe(false);
    // a vector is markup of the variant: another one is another state
    expect(positionsClose(img(324, 'a.svg'), img(324, 'b.svg'), 4, true)).toBe(false);
  });
  it('lists the rasters the usage shows differently as picture overrides, found by name and position', () => {
    const two = (a: string, b: string): BuildLayer[] => [
      frame('col', [
        { type: 'image', name: 'img.w-full', file: a, fit: 'cover', width: 324, height: 100 },
        { type: 'image', name: 'img.w-full', file: b, fit: 'cover', width: 324, height: 100 },
      ]),
    ];
    expect(alignPictureOverrides(two('a.png', 'b.png'), two('a.png', 'c.png'))).toEqual([{ name: 'img.w-full', nth: 1, file: 'c.png', fit: 'cover' }]);
    expect(alignPictureOverrides(two('a.png', 'b.png'), two('a.png', 'b.png'))).toEqual([]);
    expect(alignPictureOverrides(img(324, 'a.svg'), img(324, 'b.svg'))).toEqual([]);
  });
  it('explainFit names a picture of another size but not of another raster file', () => {
    expect(explainFit(img(324, 'a.png'), img(324, 'b.png'), 4, true).filter((r) => r.check === 'image')).toEqual([]);
    expect(explainFit(img(324, 'a.png'), img(832, 'a.png'), 4, true).filter((r) => r.check === 'image')).toHaveLength(1);
  });
});

describe('kitInstanceOverrides of icon colours', () => {
  const btn = (iconColors?: Record<string, unknown>): BuildLayer[] => [frame('footer', [{ type: 'instance', name: 'button', texts: { label: 'Collapse' }, ...(iconColors && { iconColors }) }])];
  it('lists the icon colours of nested kit instances that the usage paints differently', () => {
    const primary = { icon: { r: 71, g: 127, b: 176, a: 1 } };
    expect(kitInstanceOverrides(btn(), btn(primary))).toEqual([{ name: 'button', nth: 0, properties: {}, iconColors: primary }]);
    // a kit instance as wide as its other label
    const sized = (w: number): BuildLayer[] => [frame('footer', [{ type: 'instance', name: 'button', width: w, height: 40, texts: { label: 'x' } }])];
    expect(kitInstanceOverrides(sized(165), sized(109))).toEqual([{ name: 'button', nth: 0, properties: {}, size: { width: 109, height: 40 } }]);
    expect(kitInstanceOverrides(btn(primary), btn(primary))).toEqual([]);
  });
});

describe('explainFit', () => {
  const row = (title: string, x: number, icon = 'html'): BuildLayer[] => [
    frame('div.flex', [{ type: 'instance', name: 'mat-icon', texts: { icon }, variants: {}, x: 0, width: 24, height: 24 }, { type: 'text', name: 't', characters: title, x, width: 80, height: 20, fontSize: 14, lineHeight: 20 }], { layout: 'horizontal', crossAlign: 'center', width: 253 }),
  ];
  it('lists nothing for a use that fits', () => {
    expect(explainFit(row('Intro', 32), row('Other', 32), 4, true)).toEqual([]);
  });
  it('names every failed criterion with the layer and both values', () => {
    const reasons = explainFit(row('Intro', 32), [frame('div.flex', [{ type: 'instance', name: 'mat-icon', variants: { size: 'l' }, texts: {}, x: 0, width: 24, height: 24 }, { type: 'text', name: 't', characters: 'x', x: 32, width: 80, height: 20, fontSize: 16, lineHeight: 24 }], { layout: 'horizontal', crossAlign: 'min', width: 253 })], 4, true);
    expect(reasons.map((r) => r.check).sort()).toEqual(['kit-variant', 'layout', 'text-style']);
    expect(reasons.find((r) => r.check === 'text-style')).toMatchObject({ path: 'div.flex/t', variant: '14/20', use: '16/24' });
    expect(reasons.find((r) => r.check === 'layout')).toMatchObject({ prop: 'crossAlign', variant: 'center', use: 'min' });
  });
  it('reports a layer the use does not have as missing and one it has too much as extra', () => {
    const reasons = explainFit([frame('a', [frame('b'), frame('c')])], [frame('a', [frame('b'), frame('d')])]);
    expect(reasons[0]).toMatchObject({ check: 'structure', missing: ['a/c'], extra: ['a/d'] });
  });
});
