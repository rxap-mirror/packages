import { matchToken, tokenTable } from './tokens';

const rgb = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });

const theme = {
  light: {
    colors: {
      surface: rgb(255, 255, 255),
      background: rgb(255, 255, 255),
      'on-surface': rgb(0, 0, 0),
      outline: rgb(10, 10, 10),
      scrim: rgb(0, 0, 0, 0.5),
      lonely: rgb(1, 2, 3),
    },
    raw: {},
  },
  dark: {
    colors: {
      surface: rgb(20, 20, 20),
      background: rgb(20, 20, 20),
      'on-surface': rgb(240, 240, 240),
      outline: rgb(200, 200, 200),
      scrim: rgb(0, 0, 0, 0.5),
    },
    raw: {},
  },
};

describe('tokenTable', () => {
  it('keeps only opaque colours that exist in light and dark', () => {
    const names = tokenTable(theme).list.map((t) => t.name);
    expect(names).toEqual(['surface', 'background', 'on-surface', 'outline']);
  });
});

describe('matchToken', () => {
  const table = tokenTable(theme);

  it('returns null without a light colour', () => {
    expect(matchToken(table, null, null)).toBeNull();
  });

  it('prefers a role over its aliases (background = surface)', () => {
    expect(matchToken(table, rgb(255, 255, 255), rgb(20, 20, 20))).toBe('surface');
  });

  it('requires the dark value to match as well', () => {
    expect(matchToken(table, rgb(255, 255, 255), rgb(1, 1, 1))).toBeNull();
  });

  it('returns null when light and dark alpha differ', () => {
    expect(matchToken(table, rgb(255, 255, 255, 1), rgb(20, 20, 20, 0.5))).toBeNull();
  });

  it('without dark uses the role hint: text prefers on-* tokens', () => {
    const t = tokenTable({
      light: { colors: { surface: rgb(9, 9, 9), 'on-primary': rgb(9, 9, 9) }, raw: {} },
      dark: { colors: { surface: rgb(1, 1, 1), 'on-primary': rgb(2, 2, 2) }, raw: {} },
    });
    expect(matchToken(t, rgb(9, 9, 9), null, 'text')).toBe('on-primary');
    expect(matchToken(t, rgb(9, 9, 9), null, 'fill')).toBe('surface');
  });

  it('stroke prefers outline tokens', () => {
    const t = tokenTable({
      light: { colors: { surface: rgb(9, 9, 9), outline: rgb(9, 9, 9) }, raw: {} },
      dark: { colors: { surface: rgb(1, 1, 1), outline: rgb(2, 2, 2) }, raw: {} },
    });
    expect(matchToken(t, rgb(9, 9, 9), null, 'stroke')).toBe('outline');
  });
});
