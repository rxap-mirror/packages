import { DEFAULT_OVERLAY_OPENERS, parseConfig, ConfigError } from './config';

describe('parseConfig', () => {
  it('applies the defaults of an application', () => {
    const c = parseConfig({ mode: 'application', docName: 'viewer', designFile: 'src/app.figcraft' });
    expect(c).toMatchObject({
      version: 1,
      mode: 'application',
      adapter: 'material',
      docName: 'viewer',
      designFile: 'src/app.figcraft',
      cacheDir: 'tmp/figcraft-cache',
      viewports: [1440, 390],
      hinting: 'none',
      fixedTime: '2026-01-15T10:00:00Z',
      libraries: [],
    });
    expect(c.overlayOpeners).toEqual(DEFAULT_OVERLAY_OPENERS);
    expect(c.thresholds).toEqual({ maxDiff: 0.1, tile: 16, tileShare: 0.12, edge: 40, minTiles: 4, minPixels: 0 });
  });

  it('keeps explicit values and merges partial thresholds', () => {
    const c = parseConfig({
      mode: 'library',
      docName: 'rxap',
      designFile: 'packages/angular/rxap.figcraft',
      viewports: [800],
      thresholds: { maxDiff: 0.2 },
      libraries: [{ name: 'angular-components', source: 'design/angular-components.figcraft', version: '32' }],
    });
    expect(c.viewports).toEqual([800]);
    expect(c.thresholds.maxDiff).toBe(0.2);
    expect(c.thresholds.tile).toBe(16);
    expect(c.libraries[0].name).toBe('angular-components');
  });

  it('reports every problem at once', () => {
    expect.assertions(2);
    try {
      parseConfig({ mode: 'weird', viewports: 'x', hinting: 'sideways' });
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as ConfigError).problems).toEqual(
        expect.arrayContaining([
          expect.stringContaining('mode'),
          expect.stringContaining('docName'),
          expect.stringContaining('designFile'),
          expect.stringContaining('viewports'),
          expect.stringContaining('hinting'),
        ]),
      );
    }
  });

  it('requires a kit definition only for kit and library modes that link one', () => {
    expect(() => parseConfig({ mode: 'kit', docName: 'k', designFile: 'k.figcraft' })).toThrow(/compose/);
    const kit = parseConfig({ mode: 'kit', docName: 'k', designFile: 'k.figcraft', compose: 'figcraft/compose.json' });
    expect(kit.compose).toBe('figcraft/compose.json');
  });

  it('rejects overlay openers with an invalid regular expression', () => {
    expect(() =>
      parseConfig({ mode: 'application', docName: 'a', designFile: 'a.figcraft', overlayOpeners: [{ name: 'x', pattern: '(' }] }),
    ).toThrow(/overlayOpeners/);
  });

  it('accepts overridesDoc and leaves it unset by default', () => {
    const base = { mode: 'application', docName: 'a', designFile: 'a.figcraft' };
    expect(parseConfig(base).overridesDoc).toBeUndefined();
    expect(parseConfig({ ...base, overridesDoc: 'docs/design/material-overrides.md' }).overridesDoc).toBe('docs/design/material-overrides.md');
  });

  it('rejects unknown top-level keys, so typos do not pass silently', () => {
    expect(() => parseConfig({ mode: 'application', docName: 'a', designFile: 'a.figcraft', desginFile: 'x' })).toThrow(/desginFile/);
  });

  it('default overlay openers cover rxap and material and compile', () => {
    const names = DEFAULT_OVERLAY_OPENERS.map((o) => o.name);
    expect(names).toEqual(expect.arrayContaining(['open-call', 'open-dialog-directive-token', 'open-dialog-directive-super']));
    for (const o of DEFAULT_OVERLAY_OPENERS) expect(() => new RegExp(o.pattern, 'g')).not.toThrow();
  });
});
