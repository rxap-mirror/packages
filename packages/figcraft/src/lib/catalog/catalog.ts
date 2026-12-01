// The three catalogues a project keeps in `<projectRoot>/figcraft/`: screens.json, prototype.json and
// overrides.json. These pure functions are what the generators (`screen`, `link`, `record-finding`) apply;
// the build and verify read the same shapes.

export class CatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CatalogError';
  }
}

// ---------------------------------------------------------------------------------------------------------------
// screens.json

export interface Viewport {
  name: string;
  width: number;
  height: number;
}

export interface ChainLevel {
  class: string;
  /** showcase variant index, default 0 */
  variant?: number;
  /** steps a reader takes on this level before it is drawn (selectors, `click:`, ...) */
  act?: string[];
  /** keep the focus and the pointer where the last step left them (default: blurred, so a focus ring is no state) */
  keepFocus?: boolean;
  label?: string;
}

export interface ScreenEntry {
  route: string;
  group?: string;
  chain: ChainLevel[];
  viewports?: string[];
  storage?: Record<string, string>;
  edgeCase?: boolean;
  /** the route no longer exists in the router; verify reports it until the entry is deleted */
  removed?: boolean;
}

export interface OverlayEntry {
  name: string;
  label?: string;
  /** the routes it is opened over */
  over: string[];
  /** the chain levels it belongs to */
  level: string[];
  click: string[];
  class: string;
  /** keep the focus and the pointer where the last click left them (default: a dialog or sheet is blurred) */
  keepFocus?: boolean;
}

export interface ScreensCatalog {
  viewports: Viewport[];
  /** per class: selectors hidden while capturing */
  hide: Record<string, string[]>;
  storage: Record<string, string>;
  screens: ScreenEntry[];
  overlays: OverlayEntry[];
  /** route prefixes the same route tree is mounted under a second time (`/i/:token`): `sync-screens` adds no screen for them */
  aliasPrefixes?: string[];
}

export const emptyScreens = (): ScreensCatalog => ({
  viewports: [
    { name: '1440', width: 1440, height: 900 },
    { name: '390', width: 390, height: 844 },
  ],
  hide: {},
  storage: {},
  screens: [],
  overlays: [],
});

/** Adds a screen, or replaces the one with the same route. */
export function addScreen(catalog: ScreensCatalog, entry: ScreenEntry): ScreenEntry {
  if (!entry.chain?.length || !entry.chain[0].class) {
    throw new CatalogError(`screen ${entry.route}: the chain must start with the root class`);
  }
  const i = catalog.screens.findIndex((s) => s.route === entry.route);
  if (i >= 0) catalog.screens[i] = entry;
  else catalog.screens.push(entry);
  return entry;
}

export interface ScreenStateInput {
  /** the base route */
  route: string;
  label: string;
  act?: string[];
  viewports?: string[];
  edgeCase?: boolean;
  overlay?: { class: string; click: string[]; level: string[] };
}

/**
 * Adds a state of a route: a copy of its screen whose last chain level carries the `act` steps, or - with
 * `overlay` - an overlay opened over the route.
 */
export function addScreenState(catalog: ScreensCatalog, input: ScreenStateInput): void {
  const base = catalog.screens.find((s) => s.route === input.route);
  if (!base) throw new CatalogError(`unknown route ${input.route}; add the screen first`);

  if (input.overlay) {
    const { class: cls, click, level } = input.overlay;
    const existing = catalog.overlays.find((o) => o.class === cls && o.name === input.label);
    if (existing) {
      if (!existing.over.includes(input.route)) existing.over.push(input.route);
    } else {
      catalog.overlays.push({ name: input.label, label: input.label, over: [input.route], level, click, class: cls });
    }
    return;
  }

  const chain = structuredClone(base.chain);
  const last = chain[chain.length - 1];
  last.act = input.act ?? [];
  last.label = input.label;
  const state: ScreenEntry = { route: `${input.route} (${input.label})`, group: base.group, chain };
  if (input.viewports?.length) state.viewports = input.viewports;
  if (input.edgeCase) state.edgeCase = true;
  addScreen(catalog, state);
}

export interface DiscoveredRoute {
  route: string;
  /** components from the outermost layout to the view (without the root class) */
  classes: string[];
}

export interface SyncResult {
  added: string[];
  removed: string[];
  restored: string[];
}

const baseRoute = (route: string) => route.replace(/ \(.*\)$/, '');

/**
 * Brings the screens in line with the routes of the router: new routes get a screen (root class + chain),
 * screens of vanished routes are marked `removed` (never deleted: they may carry states a human wrote), and
 * a route that returns clears the mark. States (`<route> (<label>)`) follow their base route.
 */
export function syncScreens(catalog: ScreensCatalog, routes: DiscoveredRoute[], rootClass: string): SyncResult {
  const result: SyncResult = { added: [], removed: [], restored: [] };
  const live = new Set(routes.map((r) => r.route));
  for (const s of catalog.screens) {
    const exists = live.has(baseRoute(s.route));
    if (!exists && !s.removed) {
      s.removed = true;
      result.removed.push(s.route);
    } else if (exists && s.removed) {
      delete s.removed;
      result.restored.push(s.route);
    }
  }
  const aliased = (route: string) => (catalog.aliasPrefixes ?? []).some((p) => route === p || route.startsWith(`${p}/`));
  for (const r of routes) {
    // a state (`<route> (<label>)`) is a screen of its route as well
    if (catalog.screens.some((s) => baseRoute(s.route) === r.route) || aliased(r.route)) continue;
    catalog.screens.push({ route: r.route, chain: [{ class: rootClass }, ...r.classes.map((c) => ({ class: c }))] });
    result.added.push(r.route);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// prototype.json

export interface LinkEntry {
  /** the screen the click happens on */
  on: string;
  text?: string;
  layer?: string;
  to?: string;
  back?: boolean;
  url?: string;
  stay?: boolean;
  effect?: string;
  why?: string;
  exact?: boolean;
  nth?: number | 'all';
  viewport?: string;
  after?: number;
  scope?: string;
  backdrop?: boolean;
}

export interface PrototypeCatalog {
  flows: { route: string; name: string }[];
  links: LinkEntry[];
}

export const emptyPrototype = (): PrototypeCatalog => ({ flows: [], links: [] });

export interface LinkInput extends Omit<LinkEntry, 'on'> {
  screen: string;
}

/** Adds a prototype link, or replaces the one with the same click target (screen, text/layer, nth, viewport). */
export function addLink(catalog: PrototypeCatalog, input: LinkInput): LinkEntry {
  const { screen, ...rest } = input;
  if (!rest.text && !rest.layer) throw new CatalogError(`link on ${screen}: give the text or layer to click`);
  const targets = [rest.to !== undefined, rest.back === true, rest.url !== undefined, rest.stay === true].filter(Boolean);
  if (targets.length !== 1) {
    throw new CatalogError(`link on ${screen}: give exactly one of to, back, url or stay`);
  }
  if (rest.stay && (!rest.effect || !rest.why)) {
    throw new CatalogError(`link on ${screen}: stay needs an effect and why (a button must lead somewhere or say what it does)`);
  }
  const entry: LinkEntry = { on: screen, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
  const same = (l: LinkEntry) =>
    l.on === entry.on && l.text === entry.text && l.layer === entry.layer && l.nth === entry.nth && l.viewport === entry.viewport;
  const i = catalog.links.findIndex(same);
  if (i >= 0) catalog.links[i] = entry;
  else catalog.links.push(entry);
  return entry;
}

// ---------------------------------------------------------------------------------------------------------------
// overrides.json

export const ACCEPT_CATEGORIES = ['override', 'kit-gap', 'rendering', 'fixture'] as const;
export type AcceptCategory = (typeof ACCEPT_CATEGORIES)[number];

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AcceptEntry {
  /** a pattern on `<variant key> (<mode>)` */
  key: string;
  region?: Region;
  category: AcceptCategory;
  why: string;
  /** kit-gap: the kit set the gap is in */
  set?: string;
}

export interface OverridesCatalog {
  defaults: Record<string, number>;
  classes: Record<string, Record<string, unknown>>;
  accept: AcceptEntry[];
}

export const emptyOverrides = (): OverridesCatalog => ({
  defaults: { maxDiff: 0.1, minPixels: 200, tile: 16, tileShare: 0.12, minTiles: 4, edge: 40 },
  classes: {},
  accept: [],
});

/** Records a verify finding as known: an `accept` entry with a category and a reason. */
export function acceptFinding(catalog: OverridesCatalog, input: AcceptEntry): AcceptEntry {
  if (!ACCEPT_CATEGORIES.includes(input.category)) {
    throw new CatalogError(`category must be one of ${ACCEPT_CATEGORIES.join(', ')}`);
  }
  if (!input.why?.trim()) throw new CatalogError('why is required: name the cause of the difference');
  try {
    new RegExp(input.key);
  } catch {
    throw new CatalogError(`key ${input.key} is not a valid regular expression`);
  }
  if (input.category === 'kit-gap' && !input.set) throw new CatalogError('a kit-gap names the kit set (--set)');
  const entry: AcceptEntry = {
    key: input.key,
    ...(input.region && { region: input.region }),
    category: input.category,
    why: input.why.trim(),
    ...(input.set && { set: input.set }),
  };
  const same = (a: AcceptEntry) => a.key === entry.key && JSON.stringify(a.region) === JSON.stringify(entry.region);
  const i = catalog.accept.findIndex(same);
  if (i >= 0) catalog.accept[i] = entry;
  else catalog.accept.push(entry);
  return entry;
}
