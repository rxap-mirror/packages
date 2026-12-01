import { fits } from './own-derived';
import type { OwnVariant } from './own-instances';
import type { BuildLayer } from './types';

const col = (children: BuildLayer[], width: number): BuildLayer => ({
  type: 'frame',
  name: 'section',
  width,
  height: 120,
  x: 0,
  y: 0,
  layout: 'vertical',
  mainAlign: 'min',
  crossAlign: 'min',
  gap: 8,
  padding: [0, 0, 0, 0],
  sizingH: 'fixed',
  sizingV: 'hug',
  children,
});
const row = (width: number, extra: Partial<BuildLayer> = {}): BuildLayer => ({ type: 'frame', name: 'ed-row', host: 'ed-row', width, height: 72, x: 0, y: 0, children: [], ...extra });
const variant = (tree: BuildLayer[], width: number): OwnVariant => ({ key: '0', className: 'ListComponent', tree, width, height: 120, responsive: true }) as unknown as OwnVariant;
const host = (kids: BuildLayer[], width: number): BuildLayer => ({ type: 'frame', name: 'ed-list', width, height: 120, x: 0, y: 0, children: kids });

describe('fits: a responsive variant at another width', () => {
  it('follows the width when it reflows', () => {
    expect(fits(host([col([{ type: 'text', name: 't', characters: 'a', width: 30, height: 20, x: 0, y: 0, fontSize: 14, lineHeight: 20 }], 804)], 804), [variant([col([{ type: 'text', name: 't', characters: 'a', width: 30, height: 20, x: 0, y: 0, fontSize: 14, lineHeight: 20 }], 420)], 420)])).toBe(true);
  });
  it('does not claim to follow it when an embedded own component keeps its captured width (an instance is not laid out again)', () => {
    expect(fits(host([col([row(804)], 804)], 804), [variant([col([row(420)], 420)], 420)])).toBe(false);
  });
  it('follows it when the embedded own component fills its parent', () => {
    expect(fits(host([col([row(804, { layoutSizingH: 'fill' })], 804)], 804), [variant([col([row(420, { layoutSizingH: 'fill' })], 420)], 420)])).toBe(true);
  });
  it('does not mind an embedded own component of its own size in a row: the row moves it', () => {
    const header = (w: number, badge: number): BuildLayer => ({ ...col([row(badge), { type: 'text', name: 't', characters: 'a', width: 30, height: 20, x: 0, y: 0, fontSize: 14, lineHeight: 20 }], w), layout: 'horizontal', crossAlign: 'center' });
    expect(fits(host([header(798, 40)], 798), [variant([header(253, 40)], 253)])).toBe(true);
  });
  it('does not claim to follow the width when the embedded own component sits in a frame without auto layout', () => {
    const loose = (w: number): BuildLayer => ({ type: 'frame', name: 'section', width: w, height: 120, x: 0, y: 0, layout: 'vertical', sizingH: 'fixed', sizingV: 'hug', mainAlign: 'min', crossAlign: 'min', gap: 0, padding: [0, 0, 0, 0], children: [{ type: 'frame', name: 'plain', width: w, height: 80, x: 0, y: 0, children: [row(w - 20, { x: 10 })] }] });
    expect(fits(host([loose(804)], 804), [variant([loose(420)], 420)])).toBe(false);
  });
});
