import { checkLayout } from './layout';
import { at, buildDoc, NodeSpec } from './doc.test-support';

const base: NodeSpec[] = [
  { id: 'p', type: 'page', name: 'Components' },
  { id: 'lp', type: 'page', name: 'Library components' },
];
const msgs = (d: ReturnType<typeof buildDoc>) => checkLayout(d).map((f) => `${f.item}: ${f.message}`);

describe('checkLayout', () => {
  it('is clean for siblings that touch', () => {
    const d = buildDoc(['p'], [base[0], { id: 'a', type: 'section', name: 'A', parent: 'p', ...at(0, 0, 100, 100) }, { id: 'b', type: 'section', name: 'B', parent: 'p', ...at(100, 0, 100, 100) }]);
    expect(checkLayout(d)).toEqual([]);
  });

  it('reports overlapping sections on a page, the Library components page included', () => {
    const mk = (page: NodeSpec) =>
      buildDoc([page.id], [page, { id: 'a', type: 'section', name: 'A', parent: page.id, ...at(0, 0, 100, 100) }, { id: 'b', type: 'section', name: 'B', parent: page.id, ...at(50, 50, 100, 100) }]);
    expect(msgs(mk(base[0]))).toEqual(['Components: "A" overlaps "B"']);
    expect(msgs(mk(base[1]))).toEqual(['Library components: "A" overlaps "B"']);
    expect(checkLayout(mk(base[1]))[0].check).toBe('layout');
  });

  it('checks sets inside sections and variants inside sets', () => {
    const d = buildDoc(['p'], [
      base[0],
      { id: 's', type: 'section', name: 'Sec', parent: 'p', ...at(0, 0, 300, 300) },
      { id: 'c1', type: 'componentSet', name: 'one', parent: 's', ...at(10, 10, 100, 100) },
      { id: 'c2', type: 'componentSet', name: 'two', parent: 's', ...at(60, 60, 100, 100) },
      { id: 'v1', type: 'component', name: 'v1', parent: 'c1', ...at(0, 0, 60, 60) },
      { id: 'v2', type: 'component', name: 'v2', parent: 'c1', ...at(30, 30, 60, 60) },
    ]);
    expect(msgs(d)).toEqual(['Components / Sec: "one" overlaps "two"', 'Components / Sec / one: "v1" overlaps "v2"']);
  });

  it('reports a child that sticks out of its section or set', () => {
    const d = buildDoc(['p'], [
      base[0],
      { id: 's', type: 'section', name: 'Sec', parent: 'p', ...at(0, 0, 100, 100) },
      { id: 'c', type: 'componentSet', name: 'wide', parent: 's', ...at(10, 10, 100, 50) },
      { id: 'v', type: 'component', name: 'tall', parent: 'c', ...at(0, 0, 40, 80) },
      { id: 'ok', type: 'component', name: 'tolerated', parent: 'c', ...at(60, 0, 40.4, 50.4) },
    ]);
    expect(msgs(d)).toEqual(['Components / Sec: "wide" sticks out of its section', 'Components / Sec / wide: "tall" sticks out of its set']);
  });

  const screens = (ov: { x: number; y: number; w: number; h: number }, frameName = '/a + dlg @ 1440') =>
    buildDoc(['sp'], [
      { id: 'sp', type: 'page', name: 'Screens' },
      { id: 'sec', type: 'section', name: 'g', parent: 'sp', ...at(0, 0, 5000, 5000) },
      { id: 'f', type: 'frame', name: frameName, parent: 'sec', ...at(0, 0, 1440, 900) },
      { id: 'o', type: 'frame', name: 'overlay', parent: 'f', ...at(ov.x, ov.y, ov.w, ov.h) },
      { id: 'bd', type: 'frame', name: 'div.cdk-overlay-backdrop.dim', parent: 'o', fills: [{ visible: true }], ...at(0, 0, 10, 10) },
    ]);

  it('reports an overlay larger than its screen frame', () => {
    expect(msgs(screens({ x: 0, y: 0, w: 1440, h: 900 }))).toEqual([]);
    expect(msgs(screens({ x: 100, y: 200, w: 800, h: 800 }))).toEqual(['/a + dlg @ 1440: the overlay (800x800 at 100,200) sticks out of the 1440x900 screen']);
    expect(msgs(screens({ x: -5, y: 0, w: 100, h: 100 }))).toHaveLength(1);
  });

  it('ignores overlays without a dimming backdrop and plain screens', () => {
    const d = screens({ x: 100, y: 200, w: 800, h: 800 });
    d.nodes['bd'].fills = [{ visible: false }];
    expect(checkLayout(d)).toEqual([]);
    expect(checkLayout(screens({ x: 100, y: 200, w: 800, h: 800 }, '/a @ 1440'))).toEqual([]);
  });
});
