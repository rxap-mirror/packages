import { actOn, type CaptureContext, type ScreenBox } from './capture';
import type { PwPage } from './playwright-types';

const fakePage = () => {
  const calls: string[] = [];
  const page = {
    evaluate: jest.fn(async (fn: unknown) => {
      calls.push(`evaluate:${String(fn).includes('blur') ? 'blur' : 'other'}`);
    }),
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
