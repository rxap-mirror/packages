import { emitText, fontFamily } from './emit-text';
import { BuildScript } from './script';
import { testContext } from './testing';

describe('fontFamily', () => {
  it('keeps an installed family', () => {
    const bc = testContext({ fonts: ['Roboto'] });
    expect(fontFamily(bc, { fontFamily: 'Roboto' }, {})).toBe('Roboto');
    expect(bc.report.fontFallbacks).toEqual({});
  });

  it('falls back to the platform font the CSS names, then to fontconfig, then reports the family as missing', () => {
    const bc = testContext({ fonts: ['Arimo', 'DejaVu Sans'], fontMatch: (f) => (f === 'Verdana' ? 'DejaVu Sans' : null) });
    expect(fontFamily(bc, { fontFamily: 'Arial' }, { platformFont: 'Arimo' })).toBe('Arimo');
    expect(fontFamily(bc, { fontFamily: 'Verdana' }, {})).toBe('DejaVu Sans');
    expect(fontFamily(bc, { fontFamily: 'Comic' }, {})).toBe('Comic');
    expect(bc.report.fontFallbacks).toEqual({ 'Arial -> Arimo': 1, 'Verdana -> DejaVu Sans (fc-match)': 1 });
    expect(bc.report.missingFonts).toEqual({ Comic: 1 });
  });

  it('asks fontconfig once per family', () => {
    const calls: string[] = [];
    const bc = testContext({ fonts: [], fontMatch: (f) => (calls.push(f), null) });
    fontFamily(bc, { fontFamily: 'X' }, {});
    fontFamily(bc, { fontFamily: 'X' }, {});
    expect(calls).toEqual(['X']);
  });
});

const text = (extra: Record<string, unknown> = {}) => ({
  type: 'text',
  fcId: 't',
  name: 'label',
  x: 1,
  y: 2,
  width: 50,
  height: 20,
  characters: 'Hi',
  fontFamily: 'Roboto',
  fontStyle: 'Regular',
  fontSize: 14,
  letterSpacing: 0,
  textAlign: 'left',
  fontWeight: 400,
  color: { r: 1, g: 2, b: 3, a: 1 },
  ...extra,
});
const ctx = { owner: 'O', ownerName: 'o', backdrop: '#fff', decl: {}, dark: {} };

describe('emitText', () => {
  it('wraps a text that wraps: auto height and one pixel more width', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    emitText(bc, s, text({ wrap: true }), { $ref: 'r0' }, ctx);
    expect(s.steps[0].params?.['props']).toMatchObject({ textAutoResize: 'height', width: 51, fill: '#010203' });
  });

  it('applies the kit text style of the font role when the text renders exactly it', () => {
    const bc = testContext({
      kit: { styles: ['mat-sys-body-large'] },
      raw: {
        '--mat-sys-body-large-size': '16px',
        '--mat-sys-body-large-weight': '400',
        '--mat-sys-body-large-tracking': '0px',
        '--mat-sys-body-large-line-height': '24px',
        '--mat-sys-body-large-font': 'Roboto, sans-serif',
      },
    });
    const s = new BuildScript('t');
    emitText(bc, s, text({ fontSize: 16, lineHeight: 24 }), { $ref: 'r0' }, { ...ctx, decl: { t: { font: 'var(--mat-sys-body-large)' } } as never });
    expect(s.steps.map((st) => st.command)).toEqual(['node.create', 'library.applyStyle', 'node.set']);
    expect(s.steps[1].params).toEqual({ library: 'kit', style: 'mat-sys-body-large', ids: [{ $ref: 'r1' }] });
  });

  it('draws styled ranges after the text', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    emitText(bc, s, text({ ranges: [{ start: 0, end: 1, fontFamily: 'Roboto', fontStyle: 'Bold', fontSize: 14, textDecoration: 'none', color: { r: 255, g: 0, b: 0, a: 1 } }] }), { $ref: 'r0' }, ctx);
    const last = s.steps[s.steps.length - 1];
    expect(last.command).toBe('text.style');
    expect(JSON.parse(JSON.stringify(last.params))).toEqual({
      id: { $ref: 'r1' },
      start: 0,
      end: 1,
      fontFamily: 'Roboto',
      fontStyle: 'Bold',
      fontSize: 14,
      textDecoration: 'none',
      textFills: [{ type: 'solid', color: '#FF0000' }],
    });
  });

  it('leaves a placeholder text without typography bindings', () => {
    const bc = testContext();
    const s = new BuildScript('t');
    emitText(bc, s, text({ placeholder: true }), { $ref: 'r0' }, ctx);
    expect(s.steps).toHaveLength(1);
  });
});
