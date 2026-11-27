import type { AcceptEntry } from '../catalog/catalog';
import { matchAccept, overlayPanels, regionsMeet } from './accept';

const entry = (e: Partial<AcceptEntry> & { key: string }): AcceptEntry => ({ category: 'override', why: 'because', ...e });

describe('accept', () => {
  const accept: AcceptEntry[] = [
    entry({ key: 'Banner/0 ', why: 'whole variant' }),
    entry({ key: 'App/0 ', category: 'kit-gap', set: 'x', region: { x: 100, y: 100, width: 50, height: 50 } }),
    entry({ key: '(A|B)/', category: 'rendering' }),
  ];

  it('matches the key as a pattern on `<variant key> (<mode>)`', () => {
    expect(matchAccept(accept, 'proj/Banner/0 (light)', { x: 0, y: 0, width: 1, height: 1 })?.why).toBe('whole variant');
    expect(matchAccept(accept, 'proj/B/3 (dark)', { x: 0, y: 0, width: 1, height: 1 })?.category).toBe('rendering');
    expect(matchAccept(accept, 'proj/C/0 (light)', { x: 0, y: 0, width: 1, height: 1 })).toBeUndefined();
  });

  it('with a region the hot spot must intersect it', () => {
    expect(matchAccept(accept, 'p/App/0 (light)', { x: 120, y: 120, width: 10, height: 10 })?.category).toBe('kit-gap');
    expect(matchAccept(accept, 'p/App/0 (light)', { x: 150, y: 100, width: 10, height: 10 })).toBeUndefined();
    expect(matchAccept(accept, 'p/App/0 (light)', { x: 0, y: 0, width: 100, height: 100 })).toBeUndefined();
  });

  it('regionsMeet is an open-interval intersection', () => {
    expect(regionsMeet({ x: 0, y: 0, width: 10, height: 10 }, { x: 9, y: 9, width: 5, height: 5 })).toBe(true);
    expect(regionsMeet({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 5, height: 5 })).toBe(false);
  });

  it('overlayPanels keeps every child but the backdrop', () => {
    const tree = {
      children: [
        { name: 'div.cdk-overlay-backdrop.x', x: 0, y: 0, width: 900, height: 600 },
        { name: 'mat-dialog-container', x: 100, y: 50, width: 400, height: 300 },
        { x: 1, y: 2, width: 3, height: 4 },
      ],
    };
    expect(overlayPanels(tree)).toEqual([
      { x: 100, y: 50, width: 400, height: 300 },
      { x: 1, y: 2, width: 3, height: 4 },
    ]);
    expect(overlayPanels(undefined)).toEqual([]);
  });
});
