import {
  acceptFinding,
  addLink,
  addScreenState,
  addScreen,
  CatalogError,
  emptyOverrides,
  emptyPrototype,
  emptyScreens,
  syncScreens,
} from './catalog';

describe('screens catalog', () => {
  const base = () => {
    const c = emptyScreens();
    addScreen(c, { route: '/upload', group: 'upload', chain: [{ class: 'AppComponent' }, { class: 'UploadComponent' }] });
    return c;
  };

  it('starts empty with the default reference viewports', () => {
    expect(emptyScreens()).toMatchObject({ screens: [], overlays: [], hide: {}, storage: {} });
    expect(emptyScreens().viewports.map((v) => v.width)).toEqual([1440, 390]);
  });

  it('adds a screen once, identified by its route', () => {
    const c = base();
    addScreen(c, { route: '/upload', group: 'upload', chain: [{ class: 'AppComponent' }] });
    expect(c.screens).toHaveLength(1);
    expect(c.screens[0].chain).toHaveLength(1); // replaced, not duplicated
  });

  it('needs a chain that starts at a class', () => {
    expect(() => addScreen(emptyScreens(), { route: '/x', chain: [] })).toThrow(CatalogError);
  });

  it('adds a state as a copy of the route with act steps on the last level', () => {
    const c = base();
    addScreenState(c, { route: '/upload', label: 'add server', act: ["button:has-text('Save')"] });
    const state = c.screens.find((s) => s.route === '/upload (add server)')!;
    expect(state.group).toBe('upload');
    expect(state.chain[1]).toMatchObject({ class: 'UploadComponent', act: ["button:has-text('Save')"], label: 'add server' });
    expect(c.screens[0].chain[1]).not.toHaveProperty('act'); // the base screen is untouched
  });

  it('rejects a state for an unknown route', () => {
    expect(() => addScreenState(base(), { route: '/nope', label: 'x', act: [] })).toThrow(/unknown route/);
  });

  it('flags edge cases and extra viewports', () => {
    const c = base();
    addScreenState(c, { route: '/upload', label: 'very long title', act: [], edgeCase: true, viewports: ['390'] });
    expect(c.screens[1]).toMatchObject({ edgeCase: true, viewports: ['390'] });
  });

  it('adds an overlay opened over routes', () => {
    const c = base();
    addScreenState(c, {
      route: '/upload',
      label: 'qr',
      overlay: { class: 'QrCodeDialogComponent', click: ['[edQrCodeDialog]'], level: ['UploadComponent'] },
    });
    expect(c.overlays).toEqual([
      { name: 'qr', label: 'qr', over: ['/upload'], level: ['UploadComponent'], click: ['[edQrCodeDialog]'], class: 'QrCodeDialogComponent' },
    ]);
  });

  it('extends the routes of an existing overlay instead of duplicating it', () => {
    const c = base();
    const overlay = { class: 'D', click: ['a'], level: ['UploadComponent'] };
    addScreenState(c, { route: '/upload', label: 'd', overlay });
    addScreen(c, { route: '/other', chain: [{ class: 'AppComponent' }, { class: 'OtherComponent' }] });
    addScreenState(c, { route: '/other', label: 'd', overlay });
    expect(c.overlays).toHaveLength(1);
    expect(c.overlays[0].over).toEqual(['/upload', '/other']);
  });
});

describe('prototype catalog', () => {
  it('adds a link to a screen', () => {
    const p = emptyPrototype();
    addLink(p, { screen: '/', text: 'Open a manual', to: '/upload' });
    expect(p.links).toEqual([{ on: '/', text: 'Open a manual', to: '/upload' }]);
  });

  it('supports layer, exact, nth, back and url targets', () => {
    const p = emptyPrototype();
    addLink(p, { screen: '/', layer: 'button.logo', back: true, exact: true, nth: 2 });
    addLink(p, { screen: '/', text: 'Imprint', url: 'https://example.com' });
    expect(p.links[0]).toEqual({ on: '/', layer: 'button.logo', back: true, exact: true, nth: 2 });
    expect(p.links[1]).toEqual({ on: '/', text: 'Imprint', url: 'https://example.com' });
  });

  it('requires exactly one target', () => {
    expect(() => addLink(emptyPrototype(), { screen: '/', text: 'a' })).toThrow(/exactly one/);
    expect(() => addLink(emptyPrototype(), { screen: '/', text: 'a', to: '/x', back: true })).toThrow(/exactly one/);
  });

  it('requires text or layer', () => {
    expect(() => addLink(emptyPrototype(), { screen: '/', to: '/x' })).toThrow(/text or layer/);
  });

  it('stay needs an effect and a reason', () => {
    expect(() => addLink(emptyPrototype(), { screen: '/', text: 'a', stay: true })).toThrow(/effect and why/);
    const p = emptyPrototype();
    addLink(p, { screen: '/', text: 'a', stay: true, effect: 'same: toggles the menu', why: 'no navigation' });
    expect(p.links[0]).toMatchObject({ stay: true, effect: 'same: toggles the menu', why: 'no navigation' });
  });

  it('replaces the link with the same click target instead of duplicating it', () => {
    const p = emptyPrototype();
    addLink(p, { screen: '/', text: 'Go', to: '/a' });
    addLink(p, { screen: '/', text: 'Go', to: '/b' });
    expect(p.links).toEqual([{ on: '/', text: 'Go', to: '/b' }]);
  });

  it('keeps links with a different nth or viewport apart', () => {
    const p = emptyPrototype();
    addLink(p, { screen: '/', text: 'Go', to: '/a', nth: 1 });
    addLink(p, { screen: '/', text: 'Go', to: '/b', nth: 2 });
    addLink(p, { screen: '/', text: 'Go', to: '/c', viewport: '390' });
    expect(p.links).toHaveLength(3);
  });
});

describe('overrides catalog', () => {
  it('accepts a finding with category and reason', () => {
    const o = emptyOverrides();
    acceptFinding(o, { key: 'AppComponent/0 ', category: 'override', why: 'restyled with !important' });
    expect(o.accept).toEqual([{ key: 'AppComponent/0 ', category: 'override', why: 'restyled with !important' }]);
  });

  it('keeps the region and rejects an empty reason', () => {
    const o = emptyOverrides();
    acceptFinding(o, { key: 'X/0', category: 'rendering', why: 'hinting', region: { x: 1, y: 2, width: 3, height: 4 } });
    expect(o.accept[0].region).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    expect(() => acceptFinding(o, { key: 'Y/0', category: 'rendering', why: ' ' })).toThrow(/why/);
  });

  it('rejects unknown categories and invalid key patterns', () => {
    expect(() => acceptFinding(emptyOverrides(), { key: 'X', category: 'nope' as any, why: 'w' })).toThrow(/category/);
    expect(() => acceptFinding(emptyOverrides(), { key: '(', category: 'fixture', why: 'w' })).toThrow(/regular expression/);
  });

  it('updates the entry with the same key and region instead of duplicating it', () => {
    const o = emptyOverrides();
    acceptFinding(o, { key: 'X/0', category: 'rendering', why: 'a' });
    acceptFinding(o, { key: 'X/0', category: 'fixture', why: 'b' });
    expect(o.accept).toEqual([{ key: 'X/0', category: 'fixture', why: 'b' }]);
  });

  it('a kit-gap names the set', () => {
    expect(() => acceptFinding(emptyOverrides(), { key: 'X', category: 'kit-gap', why: 'w' })).toThrow(/set/);
    const o = emptyOverrides();
    acceptFinding(o, { key: 'X', category: 'kit-gap', why: 'w', set: 'Compose/mat-select' });
    expect(o.accept[0].set).toBe('Compose/mat-select');
  });
});

describe('syncScreens', () => {
  const found = [
    { route: '/', classes: ['HomeComponent'] },
    { route: '/a', classes: ['AComponent'] },
  ];

  it('does not add a route that a state of the screen (`<route> (<label>)`) already covers', () => {
    const c = emptyScreens();
    c.screens.push({ route: '/a (PDF)', chain: [{ class: 'AppComponent' }, { class: 'AComponent' }] });
    const result = syncScreens(c, found, 'AppComponent');
    expect(result.added).toEqual(['/']);
    expect(result.removed).toEqual([]);
  });

  it('skips the routes below an alias prefix (the same route tree mounted a second time)', () => {
    const c = emptyScreens();
    c.aliasPrefixes = ['/i/:token'];
    const result = syncScreens(c, [...found, { route: '/i/:token/a', classes: ['AComponent'] }, { route: '/i/:token', classes: [] }], 'AppComponent');
    expect(result.added).toEqual(['/', '/a']);
  });

  it('adds a screen per new route with the root class in front', () => {
    const c = emptyScreens();
    const result = syncScreens(c, found, 'AppComponent');
    expect(result).toEqual({ added: ['/', '/a'], removed: [], restored: [] });
    expect(c.screens[1].chain).toEqual([{ class: 'AppComponent' }, { class: 'AComponent' }]);
  });

  it('keeps existing screens untouched', () => {
    const c = emptyScreens();
    addScreen(c, { route: '/a', group: 'mine', chain: [{ class: 'AppComponent' }, { class: 'Custom' }] });
    syncScreens(c, found, 'AppComponent');
    expect(c.screens[0].chain[1].class).toBe('Custom');
    expect(c.screens).toHaveLength(2);
  });

  it('marks a screen removed when its route is gone, but not its states while the base route exists', () => {
    const c = emptyScreens();
    addScreen(c, { route: '/gone', chain: [{ class: 'AppComponent' }, { class: 'G' }] });
    addScreen(c, { route: '/a', chain: [{ class: 'AppComponent' }, { class: 'A' }] });
    addScreen(c, { route: '/a (open)', chain: [{ class: 'AppComponent' }, { class: 'A', act: ['x'] }] });
    const result = syncScreens(c, found, 'AppComponent');
    expect(result.removed).toEqual(['/gone']);
    expect(c.screens.find((s) => s.route === '/a (open)')!.removed).toBeUndefined();
  });

  it('marks the states of a removed route as removed too and restores them with the route', () => {
    const c = emptyScreens();
    addScreen(c, { route: '/gone', chain: [{ class: 'AppComponent' }, { class: 'G' }] });
    addScreen(c, { route: '/gone (x)', chain: [{ class: 'AppComponent' }, { class: 'G' }] });
    syncScreens(c, [], 'AppComponent');
    expect(c.screens.every((s) => s.removed)).toBe(true);
    const result = syncScreens(c, [{ route: '/gone', classes: ['G'] }], 'AppComponent');
    expect(result.restored).toEqual(['/gone', '/gone (x)']);
    expect(c.screens.some((s) => s.removed)).toBe(false);
  });

  it('reports no change when in sync', () => {
    const c = emptyScreens();
    syncScreens(c, found, 'AppComponent');
    expect(syncScreens(c, found, 'AppComponent')).toEqual({ added: [], removed: [], restored: [] });
  });
});
