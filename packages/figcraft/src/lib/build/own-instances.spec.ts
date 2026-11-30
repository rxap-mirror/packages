import { bestVariant, shapeOf, textOverrides, textsOf, MISMATCH_BELOW } from './own-instances';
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
