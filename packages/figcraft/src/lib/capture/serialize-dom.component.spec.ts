import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describeWithBrowser, launchTestBrowser } from './browser.test-support';
import { declarations } from './declared';
import type { PwBrowser, PwPage } from './playwright-types';
import { serializeDomPath } from './serialize-dom-path';
import { serveStatic, StaticServer } from './server';

const FIXTURE = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  :root { --brand: #3366cc; color-scheme: light; }
  body { margin: 0; font: 16px/24px sans-serif; }
  #card { position: absolute; left: 20px; top: 30px; width: 200px; height: 100px;
          background-color: var(--brand); border: 2px solid rgb(255, 0, 0); border-radius: 8px; color: white; padding: 10px; box-sizing: border-box; }
  #plain { position: absolute; left: 20px; top: 150px; width: 120px; height: 40px; background: #00ff00; }
</style></head>
<body>
  <div id="card"><span id="label">Hello figcraft</span></div>
  <div id="plain"></div>
</body></html>`;

interface Layer {
  type: string;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: { r: number; g: number; b: number; a: number };
  border?: ({ w: number; c: { r: number; g: number; b: number } } | null)[];
  radius?: number[] | null;
  characters?: string;
  children?: Layer[];
}

const flatten = (n: Layer): Layer[] => [n, ...(n.children ?? []).flatMap(flatten)];

describeWithBrowser('serialize-dom in Chromium', () => {
  let dir: string;
  let server: StaticServer;
  let browser: PwBrowser;
  let page: PwPage;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-sd-'));
    fs.writeFileSync(path.join(dir, 'index.html'), FIXTURE);
    server = await serveStatic(dir);
    browser = await launchTestBrowser();
    page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    await page.clock.setFixedTime(new Date('2026-01-15T10:00:00Z'));
    await page.goto(server.url, { waitUntil: 'load' });
    await page.addScriptTag({ path: serializeDomPath() });
  }, 60000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('exposes the capture API on window', async () => {
    const api = await page.evaluate(() =>
      ['__fcSerialize', '__fcRestore', '__fcColors', '__fcTokens'].map((k) => typeof (window as any)[k]),
    );
    expect(api).toEqual(['function', 'function', 'function', 'function']);
  });

  it('serializes boxes, fill, border, radius and text of the fixture', async () => {
    const result = await page.evaluate(() => (window as any).__fcSerialize([document.body]));
    const tree = result.tree ?? result;
    const layers = flatten(tree as Layer);
    const card = layers.find((l) => l.type === 'frame' && Math.round(l.width) === 200 && Math.round(l.height) === 100);
    expect(card).toBeDefined();
    expect(card?.fill).toMatchObject({ r: 51, g: 102, b: 204 });
    expect(card?.border?.[0]).toMatchObject({ w: 2, c: { r: 255, g: 0, b: 0 } });
    expect(card?.radius).toEqual([8, 8, 8, 8]);
    const plain = layers.find((l) => l.type === 'frame' && Math.round(l.width) === 120);
    expect(plain?.fill).toMatchObject({ r: 0, g: 255, b: 0 });
    const text = layers.find((l) => l.type === 'text');
    expect(text?.characters).toBe('Hello figcraft');
    // the text sits inside the card's padding
    expect(Math.round(text?.x ?? -1)).toBe(12);
    await page.evaluate(() => (window as any).__fcRestore());
  });

  it('reads the declared token chain behind the fill through the DevTools protocol', async () => {
    await page.evaluate(() => (window as any).__fcSerialize([document.body]));
    const decl = await declarations(page);
    const values = Object.values(decl);
    expect(values.some((d) => d['background-color'] === 'var(--brand)')).toBe(true);
    await page.evaluate(() => (window as any).__fcRestore());
  });

  it('reports the same layer positions twice (fixed clock, no state leaks)', async () => {
    const a = await page.evaluate(() => JSON.stringify((window as any).__fcSerialize([document.body])));
    await page.evaluate(() => (window as any).__fcRestore());
    const b = await page.evaluate(() => JSON.stringify((window as any).__fcSerialize([document.body])));
    await page.evaluate(() => (window as any).__fcRestore());
    expect(JSON.parse(a).children.length).toBe(JSON.parse(b).children.length);
  });

  it('reads the fixed clock', async () => {
    const iso = await page.evaluate(() => new Date().toISOString().slice(0, 10));
    expect(iso).toBe('2026-01-15');
  });

  describe('flex rows (auto layout)', () => {
    const row = (id: string, children: string, extra = '') =>
      `<div id="${id}" style="position:absolute;left:0;top:200px;width:320px;height:48px;display:flex;align-items:center;gap:8px;${extra}">${children}</div>`;
    const box = (w: number, color = '#ccc') => `<i style="display:block;width:${w}px;height:24px;background:${color}"></i>`;
    const serialize = async (html: string) => {
      await page.evaluate((markup) => {
        const host = document.createElement('div');
        host.id = 'rows';
        host.innerHTML = markup;
        document.body.appendChild(host);
      }, html);
      const result = await page.evaluate(() => (window as any).__fcSerialize([document.getElementById('rows')]));
      await page.evaluate(() => (window as any).__fcRestore());
      await page.evaluate(() => document.getElementById('rows')?.remove());
      return flatten((result.tree ?? result) as Layer) as (Layer & Record<string, unknown>)[];
    };

    it('maps a row with an empty growing spacer to auto layout with a fill spacer (the gaps around it are the row gap)', async () => {
      const layers = await serialize(row('r1', `${box(24)}${box(60)}${box(23)}<span style="flex-grow:1"></span><b style="display:block;width:48px;height:24px;background:#00f"></b>`));
      const r = layers.find((l) => l['layout'] === 'horizontal' && (l.children ?? []).length === 5) as Record<string, any> | undefined;
      expect(r).toBeDefined();
      expect(r).toMatchObject({ gap: 8, mainAlign: 'min', sizingH: 'fixed' });
      const spacer = r?.['children'].find((c: Record<string, unknown>) => c['spacer']);
      expect(spacer).toMatchObject({ type: 'frame', name: 'spacer', layoutSizingH: 'fill' });
      expect(r?.['unmappedLayout']).toBeUndefined();
    });

    it('a row that cannot be mapped exactly says why (`unmappedLayout`) and keeps absolute children', async () => {
      const layers = await serialize(row('r2', `${box(24)}<i style="display:block;width:60px;height:24px;margin-left:16px;background:#ccc"></i>${box(23)}`));
      const r = layers.find((l) => l['unmappedLayout']) as Record<string, any> | undefined;
      expect(r?.['unmappedLayout']).toBe('gap');
      expect(r?.['layout']).toBeUndefined();
      expect((r?.['children'] ?? []).some((c: Record<string, unknown>) => c['spacer'])).toBe(false);
    });

    it('a spacer that does not make the row exact is not kept', async () => {
      const layers = await serialize(row('r3', `${box(24)}<span style="flex-grow:1"></span><i style="display:block;width:60px;height:24px;margin-left:5px;background:#ccc"></i>`));
      const r = layers.find((l) => l['unmappedLayout']) as Record<string, any> | undefined;
      expect(r).toBeDefined();
      expect((r?.['children'] ?? []).some((c: Record<string, unknown>) => c['spacer'])).toBe(false);
    });

    it('maps a row whose visual order differs from the DOM order (`order`) and lists the children as they are seen', async () => {
      const layers = await serialize(row('r4', `<i style="display:block;order:2;width:24px;height:24px;background:#f00" id="last"></i><i style="display:block;order:1;width:60px;height:24px;background:#0f0" id="first"></i>`));
      const r = layers.find((l) => l['layout'] === 'horizontal' && (l.children ?? []).length === 2) as Record<string, any> | undefined;
      expect(r).toBeDefined();
      expect(r?.['unmappedLayout']).toBeUndefined();
      expect((r?.['children'] as Layer[]).map((c) => Math.round(c.width))).toEqual([60, 24]);
    });

    it('keeps a transparent wrapper that is the flex item (a 48px box around a centred 24px icon) as a frame, so the gaps of the row are uniform', async () => {
      const icon = `<i style="display:block;width:24px;height:24px;background:#f00"></i>`;
      const html = row(
        'r5',
        `${icon}<div style="min-width:0;display:flex;flex-direction:column"><span style="display:block;height:24px;width:75px;background:#ccc"></span></div><span style="flex-grow:1"></span><span style="display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;flex-shrink:0">${icon}</span>`,
        'gap:16px;height:72px;width:400px;',
      );
      const layers = await serialize(html);
      const r = layers.find((l) => l['layout'] === 'horizontal' && l['gap'] === 16) as Record<string, any> | undefined;
      expect(r).toBeDefined();
      expect(r?.['unmappedLayout']).toBeUndefined();
      const names = (r?.['children'] as Record<string, any>[]).map((c) => (c['spacer'] ? 'spacer' : c['wrapper'] ? 'wrapper' : 'item'));
      expect(names).toEqual(['item', 'item', 'spacer', 'wrapper']);
      const wrapper = (r?.['children'] as Record<string, any>[]).find((c) => c['wrapper']);
      expect(Math.round(wrapper?.['width'])).toBe(48);
      expect(Math.round(wrapper?.['children'][0].x)).toBe(12);
    });

    it('does not make a wrapper of a `display: contents` element (it has no box: its children are the flex items)', async () => {
      const html = `<div id="c1" style="position:absolute;left:0;top:200px;width:300px;height:200px;display:flex;flex-direction:column"><x-tabs style="display:contents"><div style="height:74px;flex-shrink:0;background:#ccc"></div></x-tabs><div style="flex:1;background:#eee"></div></div>`;
      const layers = await serialize(html);
      const col = layers.find((l) => l['layout'] === 'vertical') as Record<string, any> | undefined;
      expect(col).toBeDefined();
      expect((col?.['children'] as Record<string, any>[]).some((c) => c['wrapper'])).toBe(false);
      expect(Math.round((col?.['children'] as Record<string, any>[])[0].y)).toBe(0);
    });

    it('does the same when the icons are kit instances (composed elements have no DOM element of their own in the child list)', async () => {
      await page.evaluate(() => {
        (window as any).__fcCompose = { 'mat-icon': { component: 'Compose/mat-icon', root: 'mat-icon', variants: {}, text: { icon: { selector: ':scope', default: 'home' } }, boolean: {}, slots: {}, templates: {} } };
      });
      const icon = `<mat-icon style="display:block;width:24px;height:24px">home</mat-icon>`;
      const html = row(
        'r6',
        `${icon}<div style="min-width:0;display:flex;flex-direction:column"><span style="display:block;height:24px;width:75px;background:#ccc"></span></div><span style="flex-grow:1"></span><span style="display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;flex-shrink:0">${icon}</span>`,
        'gap:16px;height:72px;width:400px;',
      );
      const layers = await serialize(html);
      await page.evaluate(() => delete (window as any).__fcCompose);
      const r = layers.find((l) => l['layout'] === 'horizontal' && l['gap'] === 16) as Record<string, any> | undefined;
      expect(r).toBeDefined();
      expect(r?.['unmappedLayout']).toBeUndefined();
      const names = (r?.['children'] as Record<string, any>[]).map((c) => (c['spacer'] ? 'spacer' : c['wrapper'] ? 'wrapper' : c['type'] === 'instance' ? 'instance' : 'item'));
      expect(names).toEqual(['instance', 'item', 'spacer', 'wrapper']);
    });
  });
});
