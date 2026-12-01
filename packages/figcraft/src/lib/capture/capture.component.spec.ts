import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DEFAULT_OVERLAY_OPENERS, FigcraftConfig, parseConfig } from '../config/config';
import { CaptureContext, captureOne, captureProject, createContext } from './capture';
import type { CaptureIndex, CaptureFile, ScreensOutput, TokensFile } from './cache-types';
import { describeWithBrowser, launchTestBrowser } from './browser.test-support';
import { captureMarker, captureUrl } from './jobs';
import type { PwBrowser, PwPage } from './playwright-types';
import { serveStatic, StaticServer } from './server';
import { checkReferences, type ReferencesIndex } from '../verify/references';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** A hand-written page that speaks the ng-prism protocol: the manifest and `.demo-wrap[data-prism-rendered]`. */
const PRISM_PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  :root { color-scheme: light; --mat-sys-surface: light-dark(#ffffff, #101010); --mat-sys-on-surface: light-dark(#111111, #eeeeee);
          --mat-sys-primary: light-dark(#3366cc, #99bbff); }
  body { margin: 0; }
  .demo-wrap { padding: 16px; }
  demo-button { display: block; width: 160px; height: 48px; line-height: 48px; text-align: center; border-radius: 24px;
                background-color: var(--mat-sys-primary); color: var(--mat-sys-surface); font: 16px/48px sans-serif; }
</style>
<script>
  window.__PRISM_MANIFEST__ = { components: [
    { className: 'DemoButton', title: 'Demo button', parts: [], states: [{ name: 'disabled', index: 0 }],
      variants: [{ index: 0, name: 'Primary' }, { index: 1, name: 'With image' }] },
    { className: 'Hidden', title: 'Hidden', variants: [{ index: 0, name: 'x' }] },
    { className: 'Shell', title: 'Shell', variants: [{ index: 0, name: 'x' }] },
    { className: 'View', title: 'View', variants: [{ index: 0, name: 'x' }] },
    { className: 'FieldDirective', title: 'Field directive', variants: [{ index: 0, name: 'x' }] },
  ] };
  window.addEventListener('DOMContentLoaded', () => {
    const q = new URLSearchParams(location.search);
    if (!q.get('capture')) return;
    const cls = q.get('component'), variant = q.get('variant'), state = q.get('state');
    const wrap = document.createElement('div');
    wrap.className = 'demo-wrap';
    wrap.setAttribute('data-prism-rendered', cls + ':' + variant + (state === null ? '' : ':' + state));
    if (cls === 'Hidden') wrap.setAttribute('data-prism-excluded', '');
    wrap.innerHTML = cls === 'Shell'
      ? '<shell-x style="display:block"><div style="height:40px;background:#cccccc">Header</div><router-outlet></router-outlet></shell-x>'
      : cls === 'FieldDirective' ? '<div class="field" style="position:relative;width:180px;height:24px"><label style="position:absolute;left:0;top:0;font:14px sans-serif">Search</label><input fooInput style="width:180px;height:24px;border:0"></div>'
      : cls === 'View' ? '<view-x style="display:block;padding:8px;box-sizing:border-box">Content</view-x>'
      : variant === '1'
      ? '<demo-button>Save</demo-button><img alt="" width="4" height="4" src="${PIXEL}">'
      : '<demo-button>' + (state === '0' ? 'Disabled' : 'Save') + '</demo-button>';
    document.body.appendChild(wrap);
    // what the references check reads: a console error, and a module the SPA fallback answers as text/html
    if (cls === 'DemoButton' && variant === '0' && state === null) { console.error('boom'); fetch('/chunk.mjs'); }
  });
</script></head><body></body></html>`;

const configFor = (cacheDir: string): FigcraftConfig =>
  parseConfig({ mode: 'library', docName: 'demo', designFile: 'demo.figcraft', cacheDir, overlayOpeners: DEFAULT_OVERLAY_OPENERS });

const flatten = (n: any): any[] => [n, ...(n.children ?? []).flatMap(flatten)];

describeWithBrowser('capture in Chromium (hand-written ng-prism page)', () => {
  let work: string;
  let server: StaticServer;
  let browser: PwBrowser;
  let page: PwPage;
  let ctx: CaptureContext;

  beforeAll(async () => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-cap-'));
    // the "built styleguide"
    fs.mkdirSync(path.join(work, 'dist/prism/demo'), { recursive: true });
    fs.writeFileSync(path.join(work, 'dist/prism/demo/index.html'), PRISM_PAGE);
    // the project source the capture indexes
    fs.mkdirSync(path.join(work, 'libs/demo/src/lib/button'), { recursive: true });
    fs.writeFileSync(
      path.join(work, 'libs/demo/src/lib/button/demo-button.component.ts'),
      `@Showcase({ description: 'A button', variants: [{ name: 'Primary', inputs: { label: 'Save' } }, { name: 'With image' }] })
@Component({ selector: 'demo-button', template: '' })
export class DemoButton {}
@Showcase({ variants: [{ name: 'x' }] })
@Component({ selector: 'hidden-thing', template: '' })
export class Hidden {}
@Showcase({ variants: [{ name: 'x' }] })
@Component({ selector: 'shell-x', template: '' })
export class Shell {}
@Showcase({ variants: [{ name: 'x' }] })
@Component({ selector: 'view-x', template: '' })
export class View {}`,
    );
    server = await serveStatic(path.join(work, 'dist/prism/demo'));
    browser = await launchTestBrowser();
    ctx = createContext({ workspaceRoot: work, config: configFor('tmp/cache'), project: { name: 'demo', root: 'libs/demo', packageName: '@x/demo', dist: path.join(work, 'dist/prism/demo') } });
    page = await browser.newPage(ctx.pageOptions);
    await page.clock.setFixedTime(ctx.fixedTime);
  }, 60000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    fs.rmSync(work, { recursive: true, force: true });
  });

  it('defaults to the viewer constants', () => {
    expect(ctx.timeout).toBe(20000);
    expect(ctx.fixedTime.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(ctx.pageOptions).toEqual({ viewport: { width: 1280, height: 900 }, timezoneId: 'UTC', locale: 'en-US' });
  });

  it('captureOne stores the layer tree, dark colours, declarations and both PNGs', async () => {
    const outBase = path.join(work, 'one', 'DemoButton', '0');
    fs.mkdirSync(path.dirname(outBase), { recursive: true });
    const res = await captureOne(page, ctx, {
      url: captureUrl(server.url, 'DemoButton', 0),
      marker: captureMarker('DemoButton', 0),
      outBase,
      selector: 'demo-button',
    });
    if (!('tree' in res)) throw new Error('expected a capture, got ' + JSON.stringify(res));
    expect(res.hasOverlay).toBe(false);
    const layers = flatten(res.tree);
    const button = layers.find((l) => l.type === 'frame' && Math.round(l.width) === 160);
    expect(button?.fill).toMatchObject({ r: 51, g: 102, b: 204 });
    expect(layers.find((l) => l.type === 'text')?.characters).toBe('Save');
    expect(Object.keys(res.dark).length).toBeGreaterThan(0);
    expect(Object.values(res.decl).some((d) => String(d['background-color']).includes('--mat-sys-primary'))).toBe(true);
    for (const ext of ['light', 'dark']) {
      const png = fs.readFileSync(`${outBase}.${ext}.png`);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
    }
  });

  it('a directive is drawn with the host it sits in (its label), not unwrapped to the bare element', async () => {
    const res = await captureOne(page, ctx, {
      url: captureUrl(server.url, 'FieldDirective', 0),
      marker: captureMarker('FieldDirective', 0),
      outBase: path.join(work, 'one', 'FieldDirective', '0'),
      selector: 'input[fooInput]',
    });
    if (!('tree' in res)) throw new Error('expected a capture, got ' + JSON.stringify(res));
    expect(flatten(res.tree).find((l) => l.type === 'text')?.characters).toBe('Search');
  });

  it('captureOne reports an excluded showcase and saves images by content hash', async () => {
    const hidden = await captureOne(page, ctx, {
      url: captureUrl(server.url, 'Hidden', 0),
      marker: captureMarker('Hidden', 0),
      outBase: path.join(work, 'one', 'Hidden', '0'),
    });
    expect(hidden).toEqual({ excluded: 'excluded' });

    const outBase = path.join(work, 'one', 'DemoButton', '1');
    const res = await captureOne(page, ctx, {
      url: captureUrl(server.url, 'DemoButton', 1),
      marker: captureMarker('DemoButton', 1),
      outBase,
      selector: 'demo-button',
    });
    if (!('tree' in res)) throw new Error('expected a capture');
    const img = flatten(res.tree).find((l) => l.type === 'image');
    expect(img?.file).toMatch(/^[0-9a-f]{40}\.png$/);
    expect(fs.existsSync(path.join(ctx.imagesDir, img.file))).toBe(true);
  });

  it('captureOne marks and draws a composable kit variant (compose root, text property)', async () => {
    const outBase = path.join(work, 'one', 'DemoButton', 'compose');
    fs.mkdirSync(path.dirname(outBase), { recursive: true });
    const res = await captureOne(page, ctx, {
      url: captureUrl(server.url, 'DemoButton', 0),
      marker: captureMarker('DemoButton', 0),
      outBase,
      selector: 'demo-button',
      compose: { set: 'demo-button', spec: { root: 'demo-button', text: { label: ':scope' } }, props: {} },
    });
    if (!('tree' in res)) throw new Error('expected a capture');
    const layers = flatten(res.tree);
    expect(layers.some((l) => l.composeRoot === true)).toBe(true);
    expect(layers.find((l) => l.type === 'text')).toMatchObject({ prop: 'label', name: 'label', characters: 'Save' });
    // a selector that matches nothing is an error, not a silently lost property
    await expect(
      captureOne(page, ctx, {
        url: captureUrl(server.url, 'DemoButton', 0),
        marker: captureMarker('DemoButton', 0),
        outBase,
        compose: { set: 'demo-button', spec: { root: 'demo-button', text: { icon: 'mat-icon' } }, props: {} },
      }),
    ).rejects.toThrow('nothing matches fcText icon');
  });

  it('captureProject writes index.json, tokens and a capture per variant and state', async () => {
    const result = await captureProject(browser, {
      workspaceRoot: work,
      config: configFor('tmp/cache'),
      project: { name: 'demo', root: 'libs/demo', packageName: '@x/demo', dist: path.join(work, 'dist/prism/demo') },
      concurrency: 2,
      timeout: 15000,
      screens: {
        viewports: [{ name: 'desk', width: 800, height: 600 }],
        screens: [{ route: '/x', group: 'g', chain: [{ class: 'Shell' }, { class: 'View' }] }],
      },
    });
    expect(result.errors).toEqual([]);
    const index: CaptureIndex = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/index.json'), 'utf8'));
    expect(index).toMatchObject({ project: 'demo', packageName: '@x/demo', root: 'libs/demo' });
    expect(index.entries.map((e) => e.className)).toEqual(['DemoButton', 'Hidden', 'Shell', 'View']);
    const btn = index.entries[0];
    expect(btn).toMatchObject({ selector: 'demo-button', states: ['disabled'], kind: 'component' });
    expect(btn.variants[0].template).toBe(`<demo-button [label]="'Save'"></demo-button>`);
    expect(btn.captures.map((c) => c.key)).toEqual(['0', '0-s0', '1', '1-s0']);
    expect(index.entries[1].captures).toEqual([{ key: '0', variant: 0, state: null, excluded: 'excluded' }]);
    const file: CaptureFile = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/DemoButton/0.json'), 'utf8'));
    expect(file.tree.width).toBeGreaterThan(0);
    const tokens: TokensFile = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/tokens.demo.json'), 'utf8'));
    expect(tokens.light.colors).toBeDefined();
    expect(tokens.dark.colors).toBeDefined();
    expect(fs.existsSync(path.join(work, 'tmp/cache/demo/DemoButton/0-s0.dark.png'))).toBe(true);
  }, 60000);

  it('captureProject records what the page logged and requested in references.json (console errors, wrong MIME types)', () => {
    const refs = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/references.json'), 'utf8')) as ReferencesIndex;
    const mine = refs.captures.find((c) => c.key === 'demo/DemoButton/0');
    expect(mine?.console).toContainEqual({ type: 'error', text: 'boom' });
    expect(checkReferences({ captures: refs.captures }).map((f) => f.message)).toContainEqual(expect.stringContaining('wrong MIME type for http://127.0.0.1'));
    // a clean capture has no entry
    expect(refs.captures.find((c) => c.key === 'demo/DemoButton/1')).toBeUndefined();
  });

  it('captureProject renders a screen chain into the outlet box of its layout and writes screens.json', async () => {
    const screens = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/screens.json'), 'utf8')) as ScreensOutput;
    expect(screens.screens).toEqual([
      { route: '/x', group: 'g', viewport: 'desk', levels: [{ class: 'Shell', key: '0@desk' }, { class: 'View', key: '0@desk' }] },
    ]);
    const index = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/index.json'), 'utf8')) as CaptureIndex;
    const shell = index.entries.find((e) => e.className === 'Shell')?.captures.find((c) => c.key === '0@desk');
    const view = index.entries.find((e) => e.className === 'View')?.captures.find((c) => c.key === '0@desk');
    expect(shell?.outlets).toHaveLength(1);
    // the view is drawn at the width of the layout's outlet: the full window width
    expect(view).toMatchObject({ viewport: 'desk', width: 800, box: { width: 800 } });
    expect(shell?.box).toMatchObject({ width: 800, height: 600 });
    expect(fs.existsSync(path.join(work, 'tmp/cache/demo/Shell/0@desk.light.png'))).toBe(true);
    expect(fs.existsSync(path.join(work, 'tmp/cache/demo/Shell/tmp@desk.json'))).toBe(false);
  });

  it('a run limited with `only` keeps the captures of the other classes', async () => {
    const before = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/index.json'), 'utf8')) as CaptureIndex;
    const result = await captureProject(browser, {
      workspaceRoot: work,
      config: configFor('tmp/cache'),
      project: { name: 'demo', root: 'libs/demo', packageName: '@x/demo', dist: path.join(work, 'dist/prism/demo') },
      only: ['Hidden'],
    });
    expect(result.errors).toEqual([]);
    const after = JSON.parse(fs.readFileSync(path.join(work, 'tmp/cache/demo/index.json'), 'utf8')) as CaptureIndex;
    expect(after.entries[0].captures).toEqual(before.entries[0].captures);
  }, 60000);

  it('reports a missing build as data instead of exiting', async () => {
    const result = await captureProject(browser, {
      workspaceRoot: work,
      config: configFor('tmp/cache'),
      project: { name: 'nobuild', root: 'libs/demo', packageName: 'x', dist: path.join(work, 'dist/prism/none') },
    });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('no build');
    expect(result.entries).toBe(0);
  });
});
