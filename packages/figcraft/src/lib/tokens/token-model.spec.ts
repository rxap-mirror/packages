import { hexa, parseExpr, TokenModel } from './token-model';

const rgb = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });

const theme = {
  light: {
    colors: { surface: rgb(255, 255, 255), 'on-surface': rgb(0, 0, 0), primary: rgb(103, 80, 164) },
    raw: {
      '--mat-sys-body-large-font': 'Roboto, sans-serif',
      '--mat-sys-body-large-size': '1rem',
      '--mat-sys-body-large-weight': '400',
      '--mat-sys-corner-medium': '12px',
      '--mat-sys-hover-state-layer-opacity': '0.08',
    },
  },
  dark: {
    colors: { surface: rgb(20, 20, 20), 'on-surface': rgb(240, 240, 240), primary: rgb(208, 188, 255) },
    raw: {},
  },
};
const catalog = {
  'button-filled-container-color': { namespace: 'button-filled', key: 'container-color', mixin: 'mat.button-filled-overrides' },
  'card-elevated-container-shape': { namespace: 'card-elevated', key: 'container-shape', mixin: 'mat.card-elevated-overrides' },
};

describe('parseExpr', () => {
  it('returns null for undefined/null', () => {
    expect(parseExpr(undefined)).toBeNull();
    expect(parseExpr(null)).toBeNull();
  });
  it('parses literals and currentcolor', () => {
    expect(parseExpr(' #fff ')).toEqual({ literal: '#fff' });
    expect(parseExpr('currentColor')).toEqual({ current: true });
  });
  it('parses var with and without fallback', () => {
    expect(parseExpr('var(--mat-sys-surface)')).toEqual({ var: 'mat-sys-surface', fallback: null });
    expect(parseExpr('var(--a, var(--b, red))')).toEqual({
      var: 'a',
      fallback: { var: 'b', fallback: { literal: 'red' } },
    });
  });
  it('drops a `prop: value` shorthand prefix', () => {
    expect(parseExpr('color: var(--x)')).toEqual({ var: 'x', fallback: null });
  });
  it('parses color-mix with percentages', () => {
    expect(parseExpr('color-mix(in srgb, var(--mat-sys-on-surface) 38%, transparent)')).toEqual({
      mix: {
        a: { var: 'mat-sys-on-surface', fallback: null },
        b: { literal: 'transparent' },
        t: 0.38,
      },
    });
  });
  it('splits equally without percentages', () => {
    const e = parseExpr('color-mix(in srgb, red, blue)') as any;
    expect(e.mix.t).toBe(0.5);
  });
});

describe('hexa', () => {
  it('formats opaque and translucent colours uppercase', () => {
    expect(hexa(rgb(255, 0, 16))).toBe('#FF0010');
    expect(hexa(rgb(0, 0, 0, 0.5))).toBe('#00000080');
  });
  it('clamps channels', () => {
    expect(hexa(rgb(300, -4, 0))).toBe('#FF0000');
  });
});

describe('TokenModel', () => {
  const model = () => new TokenModel(theme, catalog);

  it('lists system variables: colours, typescale, shape, state', () => {
    const vars = model().sysVariables();
    const byName = Object.fromEntries(vars.map((v) => [v.name, v]));
    expect(byName['color/mat-sys-surface'].values).toEqual({ Light: '#FFFFFF', Dark: '#141414' });
    expect(byName['typescale/mat-sys-body-large-font'].value).toBe('Roboto');
    expect(byName['typescale/mat-sys-body-large-size'].value).toBe(16);
    expect(byName['shape/mat-sys-corner-medium'].value).toBe(12);
    expect(byName['state/mat-sys-hover-state-layer-opacity'].value).toBe(0.08);
  });

  it('evaluates colour chains per mode', () => {
    const m = model();
    expect(m.evalColor(parseExpr('var(--mat-sys-surface)'), 'dark', null)).toEqual(rgb(20, 20, 20));
    expect(m.evalColor(parseExpr('var(--mat-x, #112233)'), 'light', null)).toEqual(rgb(17, 34, 51));
    const mix = m.evalColor(parseExpr('color-mix(in srgb, var(--mat-sys-on-surface) 50%, transparent)'), 'light', null)!;
    expect(mix.a).toBeCloseTo(0.5);
    expect(mix.r).toBe(0);
  });

  it('binds a declared system colour that renders the captured value', () => {
    const m = model();
    const bound = m.color('var(--mat-sys-surface)', undefined, rgb(255, 255, 255), rgb(20, 20, 20), 'fill');
    expect(bound).toEqual({ var: 'color/mat-sys-surface', opacity: 1 });
    expect(m.stats.bound).toBe(1);
  });

  it('creates a component variable for a catalogued token with an alias fallback', () => {
    const m = model();
    const bound = m.color(
      'var(--mat-button-filled-container-color, var(--mat-sys-primary))',
      undefined,
      rgb(103, 80, 164),
      rgb(208, 188, 255),
      'fill',
    );
    expect(bound).toEqual({ var: 'button-filled/mat-button-filled-container-color', opacity: 1 });
    expect(m.comp.get('button-filled/mat-button-filled-container-color')).toMatchObject({
      type: 'color',
      value: { alias: 'color/mat-sys-primary' },
      css: '--mat-button-filled-container-color',
      mixin: 'mat.button-filled-overrides',
      key: 'container-color',
    });
  });

  it('falls back to the heuristic system colour, then to a raw colour', () => {
    const m = model();
    expect(m.color(undefined, undefined, rgb(255, 255, 255), rgb(20, 20, 20), 'fill')).toEqual({
      var: 'color/mat-sys-surface',
      opacity: 1,
    });
    expect(m.color(undefined, undefined, rgb(1, 2, 3), rgb(1, 2, 3), 'fill')).toEqual({ color: '#010203' });
    expect(m.stats).toMatchObject({ heuristic: 1, raw: 1 });
  });

  it('records CSS system colours as color-scheme variables and detects conflicts', () => {
    const m = model();
    const a = m.color('canvas', undefined, rgb(255, 255, 255), rgb(30, 30, 30), 'fill');
    expect(a).toEqual({ var: 'color-scheme/canvas', opacity: 1 });
    expect(m.scheme.get('color-scheme/canvas')!.values).toEqual({ Light: '#FFFFFF', Dark: '#1E1E1E' });
    // a different resolved value does not bind
    const b = m.color('canvas', undefined, rgb(9, 9, 9), rgb(30, 30, 30), 'fill');
    expect(b).not.toEqual({ var: 'color-scheme/canvas', opacity: 1 });
  });

  it('binds numbers only when the evaluated value equals the captured one', () => {
    const m = model();
    expect(m.number('var(--mat-sys-corner-medium)', 12)).toBe('shape/mat-sys-corner-medium');
    expect(m.number('var(--mat-sys-corner-medium)', 8)).toBeNull();
    expect(m.number('12px', 12)).toBeNull();
  });

  it('finds font roles and elevation levels', () => {
    const m = model();
    expect(m.fontRole('var(--mat-sys-body-large)')).toBe('mat-sys-body-large');
    expect(m.fontRole('var(--x, var(--mat-sys-title-small))')).toBe('mat-sys-title-small');
    expect(m.fontRole('12px Roboto')).toBeNull();
    expect(m.elevation('var(--mat-card-elevated-container-elevation, var(--mat-sys-level1))')).toBe('mat-sys-level1');
    expect(m.elevation(undefined)).toBeNull();
  });

  it('ignores tokens unknown to the catalogue', () => {
    expect(model().varFor('prism-own-token', null, 'color')).toBeNull();
  });

  it('converts a colour mix with transparent into an alpha value', () => {
    const m = model();
    const v = m.valueOf(
      parseExpr('color-mix(in srgb, var(--mat-sys-on-surface) 38%, transparent)'),
      'color',
    );
    expect(v).toEqual({ alpha: { variable: 'color/mat-sys-on-surface', opacity: 0.38 } });
  });
});
