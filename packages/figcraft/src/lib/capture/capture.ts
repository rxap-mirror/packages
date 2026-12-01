// The browser-bound driver of the capture. Renders every ng-prism showcase variant (and state) of a static
// styleguide build and stores, per variant, the layer tree (`serialize-dom.js`), its colours in the dark scheme, the
// CSS declarations behind its colours and type, and PNGs in light and dark: `<cacheDir>/<project>/`.
//
// Port of the viewer's `capture.mjs`. Differences are in the options (no module globals, no `process.argv`, no
// `process.exit`: failures are returned as data) and in where the page-side code lives (`capture-page.js`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FigcraftConfig } from '../config/config';
import type { CaptureReferences, ReferencesIndex } from '../verify/references';
import { readJson, writeJson } from '../util/fs';
import type {
  CacheEntry,
  CaptureFile,
  CaptureIndex,
  CaptureRecord,
  Layer,
  LayerTree,
  OutletBox,
  ScreenOutput,
  TokensFile,
} from './cache-types';
import { launchChromium } from './browser';
import { declarations, Declarations } from './declared';
import { imageFileName, parseDataUrl } from './images';
import {
  CaptureJob,
  CaptureOverrides,
  ComposeJob,
  ComposeSets,
  OpenSpec,
  PrismManifest,
  buildJobs,
  cachePaths,
  captureBase,
  captureKey,
  captureMarker,
  captureUrl,
  mergePreviousIndex,
  sortCaptures,
} from './jobs';
import type { PwBrowser, PwPage, PwPageOptions, PwViewport } from './playwright-types';
import { capturePagePath, serializeDomPath } from './serialize-dom-path';
import { serveStatic, StaticServer } from './server';
import { mergeReferences, recordReferences } from './references';
import { sourceIndex } from './source-index';

// ---------------------------------------------------------------------------------------------------------------
// Options

/** A styleguide project: its Nx project name, root, package name and the folder of its static ng-prism build. */
export interface CaptureProject {
  name: string;
  /** relative to the workspace root */
  root: string;
  packageName: string;
  /** absolute folder of the static build (contains `index.html`) */
  dist: string;
}

/** One step a reader takes: a (Playwright) selector to click, or `{fill, text}` into a field. */
export type CaptureStep = string | { click?: string; fill?: string; text?: string; viewport?: string };

export interface ScreenLevel {
  class: string;
  variant?: number;
  act?: CaptureStep[];
  /** keep the focus and the pointer where the last step left them (default: the focus is blurred and the pointer moved away, so a focus ring is no state) */
  keepFocus?: boolean;
  label?: string;
}

/** The screen catalogue the capture renders (`screens.json` of the project). */
export interface CaptureScreens {
  viewports: { name: string; width: number; height: number }[];
  /** per class: selectors hidden while capturing */
  hide?: Record<string, string[]>;
  /** localStorage seed of every render; a `null` removes a key */
  storage?: Record<string, string | null>;
  screens: {
    route: string;
    group?: string;
    chain: ScreenLevel[];
    viewports?: string[];
    storage?: Record<string, string | null>;
  }[];
  overlays?: {
    name: string;
    label?: string;
    over: string | string[];
    level: string | string[];
    click: CaptureStep[];
  /** keep the focus and the pointer where the last click left them (default: a dialog or sheet is blurred) */
  keepFocus?: boolean;
    /** one class, or per viewport name */
    class: string | Record<string, string>;
  }[];
}

export interface CaptureOptions {
  workspaceRoot: string;
  config: FigcraftConfig;
  project: CaptureProject;
  /** capture only these classes; the others keep their previous captures */
  only?: Iterable<string>;
  /** parallel pages (default 4) */
  concurrency?: number;
  /** ms for navigation, selectors and steps (default 20000) */
  timeout?: number;
  /** screen chains to render (default: none) */
  screens?: CaptureScreens;
  /** per class: skip, open an overlay, fixed window size (overrides.json `classes`) */
  overrides?: CaptureOverrides;
  /** the kit's composition contract `sets` (selector -> set): elements that compose are serialized as instances */
  composition?: Record<string, unknown>;
  /** the kit's compose.json `sets`: showcase variants named `compose <set>: …` are captured as that set */
  compose?: ComposeSets;
  /** window of every render (default 1280x900) */
  viewport?: PwViewport;
  /** default `UTC` */
  timezoneId?: string;
  /** default `en-US` */
  locale?: string;
  /**
   * CSS that gives the stage the application baseline `ng add @angular/material` writes for body, instead of the
   * styleguide shell's own text colour and font. Default: Material's (`--mat-sys-on-surface`, `--mat-sys-body-medium`).
   */
  baselineCss?: string;
  /** progress messages (default: none) */
  log?: (message: string) => void;
}

export const DEFAULT_BASELINE_CSS =
  ':root .demo-wrap[data-prism-rendered] { color: var(--mat-sys-on-surface); font: var(--mat-sys-body-medium); }';

/** What every render shares. */
/** the layer format: 2 = flex rows carry `unmappedLayout`, spacers are frames, growing children `layoutSizingH/V` */
export const CAPTURE_LAYOUT = 2;

export interface CaptureContext {
  timeout: number;
  /** showcases that show today's date would change the design on every run: the clock stands still here */
  fixedTime: Date;
  pageOptions: PwPageOptions;
  serializer: string;
  pageScript: string;
  imagesDir: string;
  composition?: Record<string, unknown>;
  /** the element selectors of the project's own components: their hosts are marked in the layers (`host`), the build draws them as instances */
  ownSelectors?: string[];
  baselineCss: string;
  screens: CaptureScreens;
}

/** The element selectors (`ed-pdf`) of the components of a project: what a host layer of an own component is called. */
export function ownSelectorsOf(entries: { kind: string; selector: string | null }[]): string[] {
  return [...new Set(entries.flatMap((e) => (e.kind === 'component' && e.selector ? [e.selector.split(',')[0].trim()] : [])))].filter((s) => /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(s));
}

export function createContext(options: CaptureOptions): CaptureContext {
  return {
    timeout: options.timeout ?? 20000,
    fixedTime: new Date(options.config.fixedTime),
    pageOptions: {
      viewport: options.viewport ?? { width: 1280, height: 900 },
      timezoneId: options.timezoneId ?? 'UTC',
      locale: options.locale ?? 'en-US',
    },
    serializer: serializeDomPath(),
    pageScript: capturePagePath(),
    imagesDir: cachePaths(options.workspaceRoot, options.config.cacheDir, options.project.name).imagesDir,
    composition: options.composition,
    baselineCss: options.baselineCss ?? DEFAULT_BASELINE_CSS,
    screens: options.screens ?? { viewports: [], screens: [] },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Page helpers (the code runs in capture-page.js; these are thin calls). Closures handed to Playwright are
// serialized and run in the page, where istanbul's coverage counters do not exist: they are marked `istanbul ignore next`.

/** Calls a function of `window.__fcPage` (capture-page.js). */
export function pageCall<R = unknown>(page: PwPage, name: string, ...args: unknown[]): Promise<R> {
  return page.evaluate(/* istanbul ignore next */ (call: [string, unknown[]]) => (window as any).__fcPage[call[0]](...call[1]), [name, args]) as Promise<R>;
}

export const settle = (page: PwPage): Promise<void> => pageCall(page, 'settle');

export async function setScheme(page: PwPage, scheme: 'light' | 'dark'): Promise<void> {
  await pageCall(page, 'setScheme', scheme);
}

/**
 * Opens what the showcase only shows after an interaction (a menu, a select panel, a dialog), as configured in
 * overrides.json (`open: {action: click|hover|contextmenu|focus, selector}`).
 */
export async function openSurface(page: PwPage, open: OpenSpec): Promise<void> {
  await page.addStyleTag({ content: '.cdk-overlay-backdrop { opacity: 0 !important; }' });
  const target = page.locator(`.demo-wrap ${open.selector}`).first();
  const action = open.action ?? 'click';
  if (action === 'hover') await target.hover({ force: true });
  else if (action === 'focus') await target.focus();
  else if (action === 'contextmenu') await target.click({ button: 'right', force: true });
  else await target.click({ force: true });
  await page.waitForFunction(/* istanbul ignore next */ () => (window as any).__fcPage.overlayOpen(), undefined, { timeout: 3000 }).catch(() => {
    throw new Error(`open: no overlay after ${action} on ${open.selector}`);
  });
  await page.waitForFunction(/* istanbul ignore next */ () => (window as any).__fcPage.animationsAtRest(), undefined, { timeout: 3000, polling: 50 }).catch(() => undefined);
  await page.waitForTimeout(100);
  await settle(page);
}

/** Draws every animation at rest (finite ones played to their end, looping ones stopped at their start). */
export async function freeze(page: PwPage): Promise<void> {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  await pageCall(page, 'freezeAnimations');
}

/**
 * An <iframe> (the HTML/XHTML renditions show the document in one) is another document the serializer does not
 * enter. It is drawn as what it shows: a screenshot of the frame, placed as an <img> of the same box.
 */
export async function iframesToImages(page: PwPage): Promise<void> {
  const frames = await page.$$('.demo-wrap iframe, .cdk-overlay-container iframe');
  for (const frame of frames) {
    try {
      await frame.evaluate(/* istanbul ignore next */ (f) => (window as any).__fcPage.frameReady(f));
      const png = await frame.screenshot({ type: 'png' });
      await frame.evaluate(/* istanbul ignore next */ (f, src) => (window as any).__fcPage.frameToImage(f, src), `data:image/png;base64,${png.toString('base64')}`);
    } catch {
      // A frame that cannot be shot (zero size, detached): left out.
    }
  }
  await settle(page);
}

/** The box a screen level is drawn in. */
export interface ScreenBox {
  width: number;
  height: number;
  /** a layout is exactly the box's height; a view is at least that high and grows with its content */
  fixed?: boolean;
  /** height of the next level of the chain: an invisible block after the `<router-outlet>` */
  placeholder?: number;
  act?: CaptureStep[];
  keepFocus?: boolean;
  /** an overlay screen: the steps that open it, starting from the level on the screen */
  clicks?: CaptureStep[];
  /** the overlay's window */
  viewport?: PwViewport;
  storage?: Record<string, string | null>;
  vpName?: string;
  /** conditional parts that are off on a screen */
  hide?: string[];
}

/**
 * Screen mode. The window has the reference viewport's size (so breakpoints match the app); the component is drawn
 * in `box`, the outlet box of the level above it in the screen's chain: the stage is pinned to the top-left at the
 * box's width, a demo frame (`prism-frame`) takes the box's size (so `h-screen` / `min-h-screen` resolve to it), the
 * drawn element is a block of that width. A layout (`fixed`) is exactly the box's height, as the app's outlet or
 * window gives it (percentage heights inside need a definite height); a view is at least that height and grows with
 * its content. The window grows (height only) so nothing is cut. `box.placeholder` is the height of the next level of
 * the chain: an invisible block of that size is put after the `<router-outlet>`, so the layout flows around its view
 * as in the app. `hide` removes conditional parts that are off on a screen.
 */
export async function screenBox(page: PwPage, ctx: CaptureContext, box: ScreenBox, selector: string | null): Promise<void> {
  await pageCall(page, 'markRoot', selector ? selector.split(',')[0].trim() : null);
  const h = `${box.height}px`;
  await page.addStyleTag({
    content: `
      :root .demo-wrap[data-prism-rendered] { position: fixed !important; left: 0 !important; top: 0 !important;
        width: ${box.width}px !important; min-height: ${h} !important;
        margin: 0 !important; padding: 0 !important; z-index: 10000; background: var(--mat-sys-surface); }
      :root .demo-wrap prism-frame { width: 100% !important; max-width: none !important; height: ${h} !important;
        overflow: visible !important; border: 0 !important; border-radius: 0 !important;
        background: transparent !important; }
      :root .demo-wrap prism-backdrop { display: none !important; }
      :root [data-fc-root] { width: 100% !important; height: ${h} !important; }
      ${(box.hide ?? []).map((sel) => `:root .demo-wrap ${sel}`).join(', ') || ':root .fc-none'} { display: none !important; }
    `,
  });
  // An Angular host is `display: inline` unless the component styles it; only then it becomes a block (a host
  // the component makes a flex column keeps its own display).
  await pageCall(page, 'blockRoot');
  if (box.placeholder !== undefined) await pageCall(page, 'addPlaceholder', box.placeholder);
  await settle(page);
  await fitScreen(page, box);
}

/**
 * The drawn root and the window grow to the content: once the screen box is set up, and again after the reader's
 * steps (`act`), which can add content (search results).
 */
export async function fitScreen(page: PwPage, box: ScreenBox): Promise<void> {
  // A view starts at the box's height, so `h-full` / `height: 100%` inside resolve as in its outlet; when its
  // content is taller, it grows with it instead (a page that scrolls).
  if (!box.fixed) await pageCall(page, 'growRoot');
  await settle(page);
  // A layout fixed to the window's height may hold taller content that overflows it (a shell's footer below its
  // view): the window grows to the bottom of that content, not only of the host.
  const bottom = await pageCall<number>(page, 'contentBottom');
  const vp = page.viewportSize() as PwViewport;
  if (bottom > vp.height) {
    await page.setViewportSize({ width: vp.width, height: Math.min(8000, Math.ceil(bottom)) });
    await settle(page);
  }
}

/**
 * One step a reader takes: a CSS selector (Playwright's, so `:has-text()` works) is clicked, `{fill, text}` types
 * into a field, `{click}` clicks; `viewport` limits a step to one viewport (a control the other viewport hides).
 * Then the pointer moves away, so no tooltip or hover shows, and the page settles.
 */
export async function takeStep(page: PwPage, ctx: CaptureContext, s: CaptureStep, vpName?: string): Promise<void> {
  const step = typeof s === 'string' ? { click: s } : s;
  if (step.viewport && step.viewport !== vpName) return;
  const target = page.locator((step.fill ?? step.click) as string).first();
  if (step.fill !== undefined) await target.fill(step.text ?? '', { timeout: ctx.timeout });
  else await target.click({ timeout: ctx.timeout });
  await page.mouse.move(1, 1);
  if (step.fill !== undefined) {
    // A search runs after its debounce (500 ms). RxJS's debounceTime waits until `Date.now()` has moved past it,
    // and the capture holds the clock still (setFixedTime): the clock steps on for it, then back.
    await page.waitForTimeout(100);
    await page.clock.setFixedTime(new Date(ctx.fixedTime.getTime() + 5000));
    await page.waitForTimeout(1500);
    await page.clock.setFixedTime(ctx.fixedTime);
  } else await page.waitForTimeout(500);
  await settle(page);
}

/**
 * A state the reader reaches by acting on a screen level (`act`: a TOC chapter opened, a search typed, a hint
 * dismissed), taken before the level is drawn.
 */
export async function actOn(page: PwPage, ctx: CaptureContext, box: ScreenBox): Promise<void> {
  // The drawn root is pinned to the window: it grows after each step, so the next control is inside it.
  for (const s of box.act ?? []) {
    await takeStep(page, ctx, s, box.vpName);
    await fitScreen(page, box);
  }
  // What the last step clicked keeps the focus (and the pointer rests on it): the capture would show its focus ring and hover
  // colour, a state the reader leaves again. `keepFocus` on the level opts out.
  if (!box.keepFocus) await restFocus(page);
}

/** Takes the focus off whatever the last step used and moves the pointer away: the capture holds no focus ring and no hover colour. */
export async function restFocus(page: PwPage): Promise<void> {
  await page.evaluate(/* istanbul ignore next */ () => (document.activeElement as HTMLElement | null)?.blur?.());
  await page.mouse.move(1, 1);
  await settle(page);
}

/**
 * Opens an overlay the way a reader does: the window goes back to the screen's viewport (the overlay places itself
 * in it), then each trigger is clicked (a menu, then its item).
 */
export async function openOverlay(page: PwPage, ctx: CaptureContext, box: ScreenBox): Promise<void> {
  await page.setViewportSize(box.viewport as PwViewport);
  await settle(page);
  for (const sel of box.clicks ?? []) {
    await takeStep(page, ctx, sel, box.vpName);
    await pageCall(page, 'showSheets');
    await settle(page);
  }
  await page.waitForSelector(
    '.cdk-overlay-pane mat-dialog-container, .cdk-overlay-pane mat-bottom-sheet-container, .cdk-overlay-pane .mat-mdc-menu-panel, .cdk-overlay-pane .mat-mdc-select-panel',
    { timeout: ctx.timeout },
  );
  await pageCall(page, 'showSheets');
  await page.waitForTimeout(500);
  await settle(page);
  // A dialog or sheet the reader opened by clicking and typing keeps the focus on the last control (the card's focus ring, the
  // field's outline). A menu or select panel is left alone: its active option belongs to it. `keepFocus` opts out.
  const sheet = await page.evaluate(/* istanbul ignore next */ () => !!document.querySelector('.cdk-overlay-pane mat-dialog-container, .cdk-overlay-pane mat-bottom-sheet-container'));
  if (sheet && !box.keepFocus) await restFocus(page);
}

/**
 * The boxes a `<router-outlet>` in the drawn element would render into, in page coordinates (see capture-page.js).
 */
export async function measureOutlets(page: PwPage, selector: string | null): Promise<(OutletBox & { scroll: boolean })[]> {
  await pageCall(page, 'markRoot', selector ? selector.split(',')[0].trim() : null);
  return pageCall(page, 'measureOutlets');
}

// ---------------------------------------------------------------------------------------------------------------
// One render

export interface CaptureRequest {
  url: string;
  /** the element that appears when the variant is rendered */
  marker: string;
  /** `<base>.json`, `<base>.light.png`, `<base>.dark.png` are written next to it */
  outBase: string;
  open?: OpenSpec | null;
  /** a full-screen layout is drawn at this fixed window size (overrides.json `viewport`) */
  viewport?: PwViewport | null;
  /** the selector of the captured class; a demo page that shows it once is unwrapped to it */
  selector?: string | null;
  box?: ScreenBox | null;
  /** a composable variant of the kit: the marks of its set */
  compose?: ComposeJob | null;
}

export type CaptureOneResult =
  | { excluded: string }
  | { empty: true }
  | {
      tree: LayerTree;
      dark: Record<string, unknown>;
      decl: Declarations;
      hasOverlay: boolean;
      /** a dialog or sheet is placed in the window, not next to its trigger */
      global: boolean;
      outlets: (OutletBox & { scroll?: true })[];
    };

/** Renders one URL and stores its layer tree, dark colours and PNGs. */
export async function captureOne(page: PwPage, ctx: CaptureContext, req: CaptureRequest): Promise<CaptureOneResult> {
  const { url, marker, outBase } = req;
  const open = req.open ?? null;
  const viewport = req.viewport ?? null;
  const selector = req.selector ?? null;
  const box = req.box ?? null;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: ctx.timeout });
  await page.waitForSelector(marker, { state: 'attached', timeout: ctx.timeout });
  await page.addScriptTag({ path: ctx.pageScript });
  const excluded = await page.getAttribute(marker, 'data-prism-excluded');
  // DEVIATION: an attribute without a value (`data-prism-excluded`) is still an exclusion; the viewer copy stored
  // an empty reason and then crashed on the missing tree.
  if (excluded !== null) return { excluded: excluded || 'excluded' };
  await pageCall(page, 'quiet', marker);
  // Content larger than the window would be cut: grow the window until nothing sticks out. Full-screen layouts
  // (`viewport` in overrides.json) are drawn at a fixed screen size instead: they always fill the window.
  for (let round = 0; round < (viewport || box ? 0 : 4); round++) {
    const extent = await pageCall<{ left: number; top: number; right: number; bottom: number }>(page, 'extent');
    const vp = page.viewportSize() as PwViewport;
    const over = (lo: number, hi: number, size: number) => Math.max(0, -lo, hi - size);
    const dx = over(0, extent.right, vp.width);
    const dy = over(extent.top, extent.bottom, vp.height);
    if (!dx && !dy) break;
    const grow = (size: number, d: number) => (d ? Math.min(4000, Math.ceil(size + 2 * d) + 40) : size);
    const width = grow(vp.width, dx);
    const height = grow(vp.height, dy);
    if (width === vp.width && height === vp.height) break;
    await page.setViewportSize({ width, height });
    await settle(page);
  }
  // The application baseline `ng add @angular/material` writes for body, instead of the styleguide shell's own text
  // colour and font, which would otherwise leak into every component as literals.
  await page.addStyleTag({ content: ctx.baselineCss });
  // A full-screen layout sizes itself to the window (100vw/100vh): the stage, which ng-prism places next to its
  // navigation, takes the whole window, so the layout is seen as in an app.
  if (viewport) {
    await page.addStyleTag({
      content: `:root .demo-wrap[data-prism-rendered] { position: fixed !important; inset: 0 !important; z-index: 10000; margin: 0 !important; padding: 0 !important; background: var(--mat-sys-surface); }`,
    });
  }
  if (box) await screenBox(page, ctx, box, selector);
  if (box?.act?.length) await actOn(page, ctx, box);
  if (box?.clicks) await openOverlay(page, ctx, box);
  await page.waitForTimeout(150);
  await settle(page);
  if (open) await openSurface(page, open);
  if (req.compose) {
    const missing = await pageCall<string[]>(page, 'markCompose', req.compose.spec, req.compose.set, !!open, req.compose.props);
    if (missing.length) throw new Error(`compose ${req.compose.set}: ${missing.join(', ')}`);
  }
  await freeze(page);
  await iframesToImages(page);
  const outlets = box?.clicks ? [] : await measureOutlets(page, selector);
  await page.addScriptTag({ path: ctx.serializer });
  // Material elements that the kit can draw as a composable instance are serialized as `instance` layers.
  await page.evaluate(/* istanbul ignore next */ (sets: unknown) => ((window as any).__fcCompose = sets), ctx.composition);
  await page.evaluate(/* istanbul ignore next */ (own: unknown) => ((window as any).__fcOwn = own), ctx.ownSelectors ?? null);
  const result = await pageCall<{ tree: LayerTree; box?: { x: number; y: number; width: number; height: number }; hasOverlay: boolean; global?: boolean }>(
    page,
    'serializeDemo',
    !!open?.overlayOnly,
    selector ? selector.split(',')[0].trim() : null,
    !!box?.clicks,
    !!req.compose,
  );
  if (box && !box.clicks && (!result.box || !result.tree.width)) {
    // A layout that paints nothing of its own here is still the screen's root.
    const r = await pageCall<{ x: number; y: number; width: number; height: number } | undefined>(page, 'rootBox');
    if (r?.width) {
      result.box = r;
      result.tree = { ...(result.tree ?? {}), children: [], width: r.width, height: r.height };
    }
  }
  if (!result.box || !result.tree.width) return { empty: true };
  // Outlet boxes relative to the drawn root, as the build places its slot frame.
  const rel = outlets.map((o) => ({
    x: o.x - (result.box as { x: number }).x,
    y: o.y - (result.box as { y: number }).y,
    width: o.width,
    height: o.height,
    ...(o.scroll && { scroll: true as const }),
  }));
  await saveImages(page, ctx, result.tree);
  // The drawn tree can be larger than its root's box (content overflowing a layout of fixed height); the
  // reference image covers the whole tree, as the design draws it.
  const clip = {
    x: result.box.x,
    y: result.box.y,
    width: Math.max(1, result.box.width, result.tree.width ?? 0),
    height: Math.max(1, result.box.height, result.tree.height ?? 0),
  };
  const decl = await declarations(page);
  await page.evaluate(/* istanbul ignore next */ () => (window as any).__fcRestore());
  await settle(page);
  await page.screenshot({ path: `${outBase}.light.png`, clip, omitBackground: true });
  await setScheme(page, 'dark');
  const dark = await page.evaluate(/* istanbul ignore next */ () => (window as any).__fcColors());
  await page.screenshot({ path: `${outBase}.dark.png`, clip, omitBackground: true });
  return { tree: result.tree, dark, decl, hasOverlay: result.hasOverlay, global: !!result.global, outlets: rel };
}

/** Stores the bytes of every <img> layer in `<cacheDir>/images/<sha1>.<ext>` and links the layer to it. */
export async function saveImages(page: PwPage, ctx: CaptureContext, tree: LayerTree): Promise<void> {
  const imgs: { src?: string; file?: string }[] = [];
  const walkTree = (n: Layer): void => {
    if (n.type === 'image' && n.src) imgs.push(n);
    if (n.bgImage?.src) imgs.push(n.bgImage);
    (n.children ?? []).forEach(walkTree);
    // what a kit instance projects into its slots (a card image) is images too
    for (const sl of Object.values(n.slots ?? {})) (sl.children ?? []).forEach(walkTree);
  };
  tree.children.forEach(walkTree);
  for (const img of imgs) {
    try {
      let body: Buffer;
      let type: string;
      const data = parseDataUrl(img.src as string);
      if (data) ({ body, type } = data);
      else {
        const res = await page.request.get(img.src as string, { timeout: ctx.timeout });
        if (!res.ok()) continue;
        body = await res.body();
        type = res.headers()['content-type'] ?? '';
        // a missing asset gets the SPA fallback (index.html); draw the placeholder instead
        if (/html/.test(type)) continue;
      }
      const file = imageFileName(body, type);
      const dest = path.join(ctx.imagesDir, file);
      if (!fs.existsSync(dest)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, body);
      }
      img.file = file;
    } catch {
      // Unreachable image: the builder draws a placeholder.
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Screens

const firstLine = (e: unknown): string => String((e as Error)?.message ?? e).split('\n')[0];

/** One stored screen-level capture record. */
type ScreenRecord = CaptureRecord;

/**
 * Renders the levels of every screen chain (screens.json) at each reference viewport.
 *
 * Down: each layout is rendered in the outlet box of the level above (the root in the whole viewport) to find the
 * width its outlet gives the next level; the view is rendered at that width. Up: each layout is rendered again with
 * an invisible block of the next level's size after its `<router-outlet>`, so it flows around its content as in the
 * app (a centred column, a footer below the content), and its outlet is that block's box.
 *
 * A level is the capture `<variant>@<viewport>` of its class. A layout whose drawing depends on what its outlet holds
 * gets a capture per content: `<variant>@<viewport>:<next class>`. Which capture each screen uses is written to
 * `screens.json` in the cache, for the build.
 */
export async function captureScreens(
  browser: PwBrowser,
  server: StaticServer,
  entries: CacheEntry[],
  outDir: string,
  errors: string[],
  ctx: CaptureContext,
  only: ReadonlySet<string> | null = null,
  log: (message: string) => void = () => undefined,
  /** collects what each capture requested and logged (`references.json`) */
  references: CaptureReferences[] = [],
  /** the project name: the first segment of the reference keys */
  projectName = '',
): Promise<ScreenOutput[]> {
  const SCREENS = ctx.screens;
  const chains = SCREENS.screens.filter((sc) => !only || sc.chain.some((l) => only.has(l.class)));
  if (!chains.length) return [];
  const page = await browser.newPage(ctx.pageOptions);
  await page.clock.setFixedTime(ctx.fixedTime);
  // Every render starts as a first visit: what a component remembers in localStorage (a dismissed hint) would
  // otherwise make a capture depend on the renders before it. The screen's `storage` (over the catalogue's default
  // `storage`, a `null` removes a key) is seeded through the URL, so each render can start from its own.
  await page.addInitScript(/* istanbul ignore next */ () => {
    localStorage.clear();
    const seed = new URL(location.href).searchParams.get('fcStorage');
    if (!seed) return;
    for (const [k, v] of Object.entries(JSON.parse(seed))) if (v !== null) localStorage.setItem(k, v as string);
  });
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  const recorder = recordReferences(page);
  const shared = new Map<string, string>(); // `${class}/${variant}@${vp}` -> layer tree JSON of the stored capture
  const out: ScreenOutput[] = [];
  let n = 0;

  const render = async (entry: CacheEntry, variant: number, vp: { name: string; width: number; height: number }, box: ScreenBox, key: string) => {
    const seed = { ...SCREENS.storage, ...box.storage };
    const url = captureUrl(server.url, entry.className, variant, undefined, { fcStorage: JSON.stringify(seed) });
    const marker = captureMarker(entry.className, variant);
    const base = captureBase(outDir, entry.className, key);
    fs.mkdirSync(path.dirname(base), { recursive: true });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    n++;
    recorder.reset();
    const res = await captureOne(page, ctx, {
      url,
      marker,
      outBase: base,
      selector: entry.selector,
      box: { ...box, vpName: vp.name, hide: SCREENS.hide?.[entry.className] ?? [] },
    }).finally(() => {
      const refs = recorder.take(`${projectName}/${entry.className}/${key}`);
      if (refs) references.push(refs);
    });
    return { res, base };
  };
  const store = (entry: CacheEntry, key: string, variant: number, vp: { name: string }, res: CaptureOneResult, base: string, extra: Partial<CaptureRecord> = {}): ScreenRecord => {
    const rec: ScreenRecord = { key, variant, state: null, viewport: vp.name, ...extra };
    if ('excluded' in res) rec.excluded = res.excluded;
    else if ('empty' in res) rec.empty = true;
    else {
      const file: CaptureFile = { tree: res.tree, dark: res.dark, decl: res.decl, layout: CAPTURE_LAYOUT };
      writeJson(`${base}.json`, file);
      rec.width = res.tree.width;
      rec.height = res.tree.height;
      if (res.outlets?.length) rec.outlets = res.outlets;
    }
    entry.captures = entry.captures.filter((c) => c.key !== key);
    entry.captures.push(rec);
    return rec;
  };
  const rename = (from: string, to: string): void => {
    for (const ext of ['.json', '.light.png', '.dark.png']) if (fs.existsSync(from + ext)) fs.renameSync(from + ext, to + ext);
  };

  for (const sc of chains) {
    for (const vp of SCREENS.viewports) {
      // A state only one viewport reaches (a hint only the phone shows) is drawn at that viewport alone.
      if (sc.viewports && !sc.viewports.includes(vp.name)) continue;
      const levels = sc.chain.map((l) => ({
        entry: entries.find((e) => e.className === l.class) as CacheEntry,
        variant: l.variant ?? 0,
        class: l.class,
        act: l.act ?? [],
        keepFocus: l.keepFocus,
        label: l.label,
      }));
      const storage = sc.storage;
      const missing = levels.find((l) => !l.entry);
      if (missing) {
        errors.push(`screen ${sc.route}: no showcase ${missing.class}`);
        continue;
      }
      try {
        // Down: the box of every level.
        const boxes: { width: number; height: number }[] = [{ width: vp.width, height: vp.height }];
        for (const l of levels.slice(0, -1)) {
          const { res } = await render(l.entry, l.variant, vp, { ...boxes[boxes.length - 1], fixed: true, act: l.act, keepFocus: l.keepFocus, storage }, `tmp@${vp.name}`);
          const o = 'outlets' in res ? res.outlets[0] : undefined;
          if (!o) throw new Error(`${l.class} has no <router-outlet>`);
          boxes.push({ width: Math.round(o.width), height: Math.round(o.height) });
        }
        // The view.
        const view = levels[levels.length - 1];
        const keys: { class: string; key: string }[] = [];
        const placeholders: number[] = [];
        // A level the reader acted on is its own capture, `<variant>@<viewport>:<label>`.
        const tag = (l: { label?: string }) => (l.label ? `:${l.label}` : '');
        const vKey = `${view.variant}@${vp.name}${tag(view)}`;
        const v = await render(view.entry, view.variant, vp, { ...boxes[boxes.length - 1], act: view.act, keepFocus: view.keepFocus, storage }, vKey);
        let child = store(view.entry, vKey, view.variant, vp, v.res, v.base, {
          box: boxes[boxes.length - 1],
          ...(view.label && { outletFor: view.label }),
        });
        if (!child.width) throw new Error(`${view.class} drew nothing`);
        keys.unshift({ class: view.class, key: vKey });
        const recs: ScreenRecord[] = [];
        recs[levels.length - 1] = child;
        // Up: every layout around its content.
        for (let i = levels.length - 2; i >= 0; i--) {
          const l = levels[i];
          const plain = `${l.variant}@${vp.name}${tag(l)}`;
          placeholders[i] = child.height as number;
          const r = await render(
            l.entry,
            l.variant,
            vp,
            { ...boxes[i], fixed: true, placeholder: child.height, act: l.act, keepFocus: l.keepFocus, storage },
            `tmp@${vp.name}`,
          );
          const json = JSON.stringify('tree' in r.res ? r.res.tree : null);
          const id = `${l.class}/${plain}`;
          let key = plain;
          if (shared.has(id) && shared.get(id) !== json) key = `${plain}:${levels[i + 1].class}`;
          else shared.set(id, json);
          const base = captureBase(outDir, l.entry.className, key);
          rename(r.base, base);
          const outletFor = [l.label, key !== plain && levels[i + 1].class].filter(Boolean);
          child = store(l.entry, key, l.variant, vp, r.res, base, {
            box: boxes[i],
            ...(outletFor.length && { outletFor: outletFor.join(': ') }),
          });
          recs[i] = child;
          keys.unshift({ class: l.class, key });
        }
        out.push({ route: sc.route, group: sc.group, viewport: vp.name, levels: keys });
        // Overlays over this screen: its trigger level rendered as on the screen, then opened.
        for (const ov of SCREENS.overlays ?? []) {
          // `over` and `level` may list several: an overlay opened from more than one screen (the header's menu),
          // its trigger in whichever level of the chain holds it.
          if (!([] as string[]).concat(ov.over).includes(sc.route)) continue;
          const route = `${sc.route} + ${ov.name}`;
          try {
            const i = levels.findIndex((l) => ([] as string[]).concat(ov.level).includes(l.class));
            if (i < 0) throw new Error(`no level ${ov.level} in the chain`);
            const cls = typeof ov.class === 'string' ? ov.class : ov.class?.[vp.name];
            const target = entries.find((e) => e.className === cls);
            if (!target) throw new Error(`no showcase ${cls}`);
            const last = i === levels.length - 1;
            const r = await render(
              levels[i].entry,
              levels[i].variant,
              vp,
              {
                ...boxes[i],
                fixed: !last,
                ...(!last && { placeholder: placeholders[i] }),
                act: levels[i].act,
                keepFocus: ov.keepFocus ?? levels[i].keepFocus,
                storage,
                clicks: ov.click,
                viewport: { width: vp.width, height: vp.height },
              },
              `tmp@${vp.name}`,
            );
            // A panel that is part of another component's template (the header's menu) is a labelled variant of
            // that component: `<variant>@<viewport>:<label>`.
            const key = `0@${vp.name}${ov.label ? `:${ov.label}` : ''}`;
            const base = captureBase(outDir, target.className, key);
            rename(r.base, base);
            const rec = store(target, key, 0, vp, r.res, base, {
              overlayOver: sc.route,
              ...(ov.label && { outletFor: ov.label }),
            });
            if (!rec.width) throw new Error('nothing opened');
            // The overlay was opened in its level alone: placed where that level sits on the screen, the sum of the
            // outlet offsets of the layouts above it (a select's list under its field in the view). A dialog or
            // sheet is centred in the window, wherever its trigger sits: it stays at the origin.
            const global = 'global' in r.res && r.res.global;
            const at = global
              ? { x: 0, y: 0 }
              : recs.slice(0, i).reduce(
                  (a, rr) => ({ x: a.x + (rr?.outlets?.[0]?.x ?? 0), y: a.y + (rr?.outlets?.[0]?.y ?? 0) }),
                  { x: 0, y: 0 },
                );
            out.push({
              route,
              group: 'overlays',
              viewport: vp.name,
              levels: keys,
              overlay: { class: cls as string, key, ...at },
            });
          } catch (e) {
            errors.push(`screen ${route} @${vp.name}: ${firstLine(e)}`);
          }
        }
      } catch (e) {
        errors.push(`screen ${sc.route} @${vp.name}: ${firstLine(e)}`);
      }
    }
  }
  await page.close();
  for (const e of entries) {
    for (const ext of ['.json', '.light.png', '.dark.png']) {
      for (const vp of SCREENS.viewports) fs.rmSync(path.join(outDir, e.className, `tmp@${vp.name}${ext}`), { force: true });
    }
  }
  log(`screens: ${out.length} drawn, ${n} renders`);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// A project

export interface ProjectResult {
  project: string;
  /** classes in index.json */
  entries: number;
  /** captures in index.json */
  captures: number;
  /** one line per failed capture / page error / missing build; the old exit code 2 is `errors.length > 0` */
  errors: string[];
}

/** Captures one project (its styleguide build must exist). Failures are returned in `errors`, never thrown or exited. */
export async function captureProject(browser: PwBrowser, options: CaptureOptions): Promise<ProjectResult> {
  const { project } = options;
  const log = options.log ?? (() => undefined);
  const ctx = createContext(options);
  const only = options.only ? new Set(options.only) : null;
  const paths = cachePaths(options.workspaceRoot, options.config.cacheDir, project.name);
  if (!fs.existsSync(path.join(project.dist, 'index.html'))) {
    return {
      project: project.name,
      entries: 0,
      captures: 0,
      errors: [`${project.name}: no build in ${path.relative(options.workspaceRoot, project.dist)}; run pnpm nx run ${project.name}:prism-build`],
    };
  }
  const server = await serveStatic(project.dist);
  const errors: string[] = [];
  const references: CaptureReferences[] = [];
  try {
    const sources = sourceIndex(options.workspaceRoot, project);

    const boot = await browser.newPage({ viewport: ctx.pageOptions.viewport });
    boot.on('pageerror', (e) => errors.push(`(boot) ${e.message}`));
    await boot.goto(server.url, { waitUntil: 'domcontentloaded' });
    await boot.waitForFunction(/* istanbul ignore next */ () => (globalThis as any).__PRISM_MANIFEST__, undefined, { timeout: ctx.timeout });
    const manifest = await boot.evaluate<PrismManifest>(/* istanbul ignore next */ () => (globalThis as any).__PRISM_MANIFEST__);
    await boot.addScriptTag({ path: ctx.pageScript });
    await boot.addScriptTag({ path: ctx.serializer });
    const light = await boot.evaluate(/* istanbul ignore next */ () => (window as any).__fcTokens());
    await setScheme(boot, 'dark');
    const dark = await boot.evaluate(/* istanbul ignore next */ () => (window as any).__fcTokens());
    await boot.close();
    const tokens: TokensFile = { light, dark };
    writeJson(paths.tokensFile, tokens);

    const overrides = { ...options.overrides, classes: options.overrides?.classes ?? {} };
    const { entries, jobs } = buildJobs(manifest, sources, overrides, only, options.compose ?? null);
    ctx.ownSelectors = ownSelectorsOf(entries);

    let done = 0;
    const workers = Array.from({ length: options.concurrency ?? 4 }, async () => {
      const newPage = async () => {
        const pg = await browser.newPage(ctx.pageOptions);
        await pg.clock.setFixedTime(ctx.fixedTime);
        pg.on('pageerror', (e) => errors.push(`${pg.url()}: ${e.message}`));
        return { pg, recorder: recordReferences(pg) };
      };
      let { pg: p, recorder } = await newPage();
      for (let job: CaptureJob | undefined = jobs.shift(); job; job = jobs.shift()) {
        if (p.isClosed()) ({ pg: p, recorder } = await newPage());
        const { entry, variant, state, open, compose } = job;
        // The opened surface is an extra state after the showcase's own ones (key `<v>-open`).
        const prismState = open ? undefined : state;
        const key = compose ? String(variant) : captureKey(variant, state, !!open);
        const base = captureBase(paths.outDir, entry.className, key);
        fs.mkdirSync(path.dirname(base), { recursive: true });
        recorder.reset();
        try {
          const viewport = overrides.classes[entry.className]?.viewport ?? null;
          await p.setViewportSize(viewport ?? ctx.pageOptions.viewport ?? { width: 1280, height: 900 });
          const res = await captureOne(p, ctx, {
            url: captureUrl(server.url, entry.className, variant, prismState),
            marker: captureMarker(entry.className, variant, prismState),
            outBase: base,
            open,
            viewport,
            selector: entry.selector,
            compose,
          });
          const rec: CaptureRecord = { key, variant, state: state ?? null };
          if ('excluded' in res) rec.excluded = res.excluded;
          else if ('empty' in res) rec.empty = true;
          else {
            const file: CaptureFile = { tree: res.tree, dark: res.dark, decl: res.decl, layout: CAPTURE_LAYOUT };
            writeJson(`${base}.json`, file);
            rec.width = res.tree.width;
            rec.height = res.tree.height;
            if (res.hasOverlay) rec.overlay = true;
            if (res.outlets?.length) rec.outlets = res.outlets;
          }
          entry.captures.push(rec);
        } catch (e) {
          errors.push(`${entry.className} ${key}: ${firstLine(e)}`);
          entry.captures.push({ key, variant, state: state ?? null, error: firstLine(e) });
        }
        const refs = recorder.take(`${project.name}/${entry.className}/${key}`);
        if (refs) references.push(refs);
        if (++done % 25 === 0) log(`${project.name}: ${done} captured`);
      }
      if (!p.isClosed()) await p.close();
    });
    await Promise.all(workers);
    const screens = await captureScreens(browser, server, entries, paths.outDir, errors, ctx, only, log, references, project.name);
    if (ctx.screens.screens.length) writeJson(paths.screensFile, { screens });
    // What the pages requested and logged, for the `references` check; a run limited with `only` keeps the rest.
    writeJson(paths.referencesFile, mergeReferences(fs.existsSync(paths.referencesFile) ? readJson<ReferencesIndex>(paths.referencesFile) : undefined, references, only, project.name));

    mergePreviousIndex(entries, fs.existsSync(paths.indexFile) ? readJson<CaptureIndex>(paths.indexFile) : undefined, only);
    sortCaptures(entries);
    const index: CaptureIndex = {
      project: project.name,
      packageName: project.packageName,
      root: project.root,
      capturedAt: new Date().toISOString(),
      entries,
    };
    writeJson(paths.indexFile, index);
    const count = entries.reduce((s, e) => s + e.captures.length, 0);
    log(`${project.name}: ${entries.length} classes, ${count} captures, ${errors.length} errors`);
    return { project: project.name, entries: entries.length, captures: count, errors };
  } finally {
    await server.close();
  }
}

export interface CaptureRunOptions extends Omit<CaptureOptions, 'project'> {
  projects: CaptureProject[];
}

export interface CaptureRunResult {
  projects: ProjectResult[];
  /** all errors of all projects */
  errors: string[];
  /** what the old CLI exited with: 2 when anything failed, else 0 */
  exitCode: 0 | 2;
}

/** Launches Chromium and captures every project in turn. */
export async function runCapture(options: CaptureRunOptions): Promise<CaptureRunResult> {
  const browser = await launchChromium(options.config.hinting);
  const projects: ProjectResult[] = [];
  try {
    for (const project of options.projects) projects.push(await captureProject(browser, { ...options, project }));
  } finally {
    await browser.close();
  }
  const errors = projects.flatMap((p) => p.errors);
  return { projects, errors, exitCode: errors.length ? 2 : 0 };
}
