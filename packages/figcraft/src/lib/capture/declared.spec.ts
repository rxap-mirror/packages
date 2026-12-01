import { CdpStyle, bindable, resolve, sourcesOf, winning } from './declared';

const style = (...props: [string, string, boolean?][]): CdpStyle => ({
  cssProperties: props.map(([name, value, important]) => ({ name, value, important })),
});

describe('winning', () => {
  it('takes the last declaration of the highest priority source', () => {
    expect(winning([style(['color', 'red']), style(['color', 'blue'])], 'color')).toBe('blue');
  });

  it('lets !important beat a later normal declaration', () => {
    expect(winning([style(['color', 'red', true]), style(['color', 'blue'])], 'color')).toBe('red');
  });

  it('skips disabled and unparsed declarations', () => {
    const s: CdpStyle = {
      cssProperties: [
        { name: 'color', value: 'red' },
        { name: 'color', value: 'blue', disabled: true },
        { name: 'color', value: 'green', parsedOk: false },
        { name: 'color' },
      ],
    };
    expect(winning([s], 'color')).toBe('red');
  });

  it('returns undefined when nothing declares the property', () => {
    expect(winning([style(['margin', '0'])], 'color')).toBeUndefined();
    expect(winning([], 'color')).toBeUndefined();
  });
});

describe('sourcesOf', () => {
  it('lists matched rules before the inline style', () => {
    const inline = style(['a', '1']);
    const rule = style(['b', '2']);
    expect(sourcesOf({ matchedCSSRules: [{ rule: { style: rule } }], inlineStyle: inline })).toEqual([rule, inline]);
    expect(sourcesOf({})).toEqual([]);
  });
});

describe('resolve', () => {
  it('returns the own declaration', () => {
    expect(resolve('background-color', [style(['background-color', 'var(--mat-sys-surface)'])], [])).toBe('var(--mat-sys-surface)');
  });

  it('inherits text properties from the nearest ancestor but not frame properties', () => {
    const parent = [style(['color', 'var(--mat-sys-on-surface)'], ['background-color', 'var(--x)'])];
    expect(resolve('color', [], [parent])).toBe('var(--mat-sys-on-surface)');
    expect(resolve('background-color', [], [parent])).toBeUndefined();
  });

  it('reads a token chain out of a shorthand, but ignores literal shorthands', () => {
    expect(resolve('background-color', [style(['background', 'var(--a) url(x)'])], [])).toBe('background: var(--a) url(x)');
    expect(resolve('background-color', [style(['background', 'red'])], [])).toBeUndefined();
  });
});

describe('bindable', () => {
  it.each(['var(--a)', 'color-mix(in srgb, red, blue)', 'currentColor', 'ButtonFace', ' canvas '])('keeps %s', (v) => {
    expect(bindable(v)).toBe(true);
  });
  it.each([undefined, 'red', '#fff', '12px'])('drops %s', (v) => {
    expect(bindable(v)).toBe(false);
  });
});
