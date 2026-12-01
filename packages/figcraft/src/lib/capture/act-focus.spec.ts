import { actOn, openOverlay, type CaptureContext, type ScreenBox } from './capture';
import type { PwPage } from './playwright-types';

let sheetOpen = true;
const fakePage = () => {
  const calls: string[] = [];
  const page = {
    evaluate: jest.fn(async (fn: unknown) => {
      const text = String(fn);
      calls.push(`evaluate:${text.includes('blur') ? 'blur' : 'other'}`);
      return text.includes('mat-dialog-container') ? sheetOpen : undefined;
    }),
    setViewportSize: jest.fn(async () => undefined),
    waitForSelector: jest.fn(async () => undefined),
    mouse: { move: jest.fn(async (x: number, y: number) => void calls.push(`move:${x},${y}`)) },
    waitForTimeout: jest.fn(async () => undefined),
    waitForLoadState: jest.fn(async () => undefined),
  };
  return { page: page as unknown as PwPage, calls };
};

describe('actOn leaves no focus ring behind', () => {
  const ctx = {} as CaptureContext;
  const box = (extra: Partial<ScreenBox> = {}) => ({ act: [], width: 390, height: 844, ...extra }) as unknown as ScreenBox;

  it('blurs the focused element and moves the pointer away after the steps', async () => {
    const { page, calls } = fakePage();
    await actOn(page, ctx, box());
    expect(calls).toContain('evaluate:blur');
    expect(calls).toContain('move:1,1');
  });

  it('keeps the focus where the step left it with keepFocus', async () => {
    const { page, calls } = fakePage();
    await actOn(page, ctx, box({ keepFocus: true }));
    expect(calls).not.toContain('evaluate:blur');
    expect(calls).not.toContain('move:1,1');
  });
});

describe('openOverlay leaves no focus ring behind in a dialog or sheet', () => {
  const ctx = { timeout: 1000 } as CaptureContext;
  const box = (extra: Partial<ScreenBox> = {}) => ({ clicks: [], viewport: { width: 390, height: 844 }, width: 390, height: 844, ...extra }) as unknown as ScreenBox;

  it('blurs and moves the pointer when a dialog or a sheet is open', async () => {
    sheetOpen = true;
    const { page, calls } = fakePage();
    await openOverlay(page, ctx, box());
    expect(calls).toContain('evaluate:blur');
    expect(calls).toContain('move:1,1');
  });

  it('leaves a menu or select panel alone (its active option belongs to it), and keepFocus opts out', async () => {
    sheetOpen = false;
    const menu = fakePage();
    await openOverlay(menu.page, ctx, box());
    expect(menu.calls).not.toContain('move:1,1');
    sheetOpen = true;
    const kept = fakePage();
    await openOverlay(kept.page, ctx, box({ keepFocus: true }));
    expect(kept.calls).not.toContain('move:1,1');
  });
});
