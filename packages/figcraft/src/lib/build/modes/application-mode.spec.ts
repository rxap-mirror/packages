import type { CacheEntry, CaptureFile } from '../../capture/cache-types';
import { BuildScript } from '../script';
import { testContext } from '../testing';
import type { AppIo } from '../tiers';
import type { BuildProject } from '../types';
import { ApplicationMode } from './application-mode';

const app: BuildProject = { name: 'app', root: 'apps/app', packageName: 'app' };
const entry = (className: string, selector: string, sections: string[] = []): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector,
  source: `apps/app/src/app/${className}.ts`,
  sections,
  description: '',
  parts: [],
  states: [],
  variants: [{ index: 0, name: 'Default', description: null, template: null, inputs: null }],
  captures: [{ key: '0', variant: 0, state: null, width: 10, height: 10 }],
});
const files: Record<string, string> = {
  '/ws/apps/app/src/app/app.routes.ts': "export const routes = [{ path: 'a', component: HomeView }];",
  '/ws/apps/app/src/app/Shell.ts': '@Component({ template: `<router-outlet />` }) class Shell {}',
};
const io: AppIo = { readFile: (f) => files[f], sourceFiles: () => [] };
const file: CaptureFile = { tree: { width: 10, height: 10, children: [{ type: 'frame', fcId: '1', name: 'div', x: 0, y: 0, width: 5, height: 5, children: [] } as never] }, dark: {}, decl: {} };

const entries = [entry('Shell', 'x-shell', ['layout']), entry('HomeView', 'x-home', ['views']), entry('Card', 'x-card', ['ui'])];
const context = (extra: Record<string, unknown> = {}) =>
  testContext({
    projects: [app],
    config: { mode: 'application', rootSelector: 'app-root', routes: 'apps/app/src/app/app.routes.ts', ...extra },
    captures: { app: { project: 'app', packageName: 'app', root: 'apps/app', capturedAt: '', entries } },
    readCapture: () => file,
    selectorClasses: () => [
      { className: 'Gone', selector: 'x-gone', kind: 'component', source: 'apps/app/src/app/gone.ts' },
      { className: 'Card', selector: 'x-card', kind: 'component', source: 'apps/app/src/app/Card.ts' },
    ],
  });
const mode = new ApplicationMode(io);

describe('ApplicationMode.pages', () => {
  it('lists the pages of the design profile: Foundations, Third-party, the tiers around the separators, Screens, Edge Cases', () => {
    expect(mode.pages(context()).map((p) => [p.name, p.kind, p.select, p.tier])).toEqual([
      ['Foundations', 'overview', true, undefined],
      ['Third-party', 'hand', true, undefined],
      ['Components', 'tier', true, 'Components'],
      ['Patterns', 'tier', true, 'Patterns'],
      ['---', 'divider', false, undefined],
      ['Layouts', 'tier', true, 'Layouts'],
      ['Views', 'tier', true, 'Views'],
      ['Overlays', 'tier', true, 'Overlays'],
      ['- - -', 'divider', false, undefined],
      ['Screens', 'screens', true, undefined],
      ['Edge Cases', 'hand', true, undefined],
    ]);
  });

  it('carries the pages the build does not generate: everything but the tiers, Screens, Foundations and the separators', () => {
    const bc = context();
    expect(mode.handPages(mode.pages(bc))).toEqual(['Third-party', 'Edge Cases']);
  });
});

describe('ApplicationMode.postProcessors', () => {
  it('wires the prototype after the pages, then annotates the accepted overrides', () => {
    expect(mode.postProcessors(context()).map((p) => p.name)).toEqual(['wirePrototype', 'annotateMigrations']);
  });
});

describe('ApplicationMode.validate', () => {
  it('needs an application project with a capture', () => {
    expect(() => mode.validate(context())).not.toThrow();
    expect(() => mode.validate({ ...context(), projects: [] })).toThrow(/at least one project/);
  });
});

describe('ApplicationMode.count and emitPage', () => {
  it('counts the classes of the tier and draws them with sections mirroring the folders, rooted at the source folder', () => {
    const bc = context();
    const pages = mode.pages(bc);
    const byName = (n: string) => pages.find((p) => p.name === n)!;
    expect(mode.count(bc, byName('Layouts'))).toBe(1);
    expect(mode.count(bc, byName('Views'))).toBe(1);
    expect(mode.count(bc, byName('Components'))).toBe(1);
    expect(mode.count(bc, byName('Overlays'))).toBe(0);
    expect(bc.report.tiers).toEqual({ 'x-shell': 'Layouts', 'x-home': 'Views', 'x-card': 'Components' });
    const s = new BuildScript('t');
    expect(mode.emitPage(bc, s, byName('Components'))).toBe(1);
    const sections = s.steps.filter((st) => st.command === 'node.create' && (st.params as any).type === 'section').map((st) => (st.params as any).name);
    // the section of the folder, and the note for the class that has no showcase (only on Components)
    expect(sections).toEqual(['ui', 'Without a showcase']);
    const views = new BuildScript('v');
    mode.emitPage(bc, views, byName('Views'));
    expect(views.steps.some((st) => (st.params as any)?.name === 'Without a showcase')).toBe(false);
  });

  it('draws the Screens page through emitScreens', () => {
    const bc = context();
    const s = new BuildScript('t');
    const page = mode.pages(bc).find((p) => p.kind === 'screens')!;
    expect(mode.emitPage(bc, s, page)).toBe(0);
    expect(mode.count(bc, page)).toBe(0);
  });

  it('draws nothing for the overview, hand pages and separators', () => {
    const bc = context();
    for (const p of mode.pages(bc).filter((x) => ['overview', 'hand', 'divider'].includes(x.kind))) expect(mode.count(bc, p)).toBe(0);
  });
});

describe('ApplicationMode.emitOverview', () => {
  it('names the document and lists the tier pages with their component counts', () => {
    const bc = context();
    const pages = mode.pages(bc);
    for (const p of pages) p.count = mode.count(bc, p);
    const s = new BuildScript('t');
    mode.emitOverview(bc, s, pages);
    const texts = s.steps.filter((st) => st.command === 'node.create' && (st.params as any).type === 'text').map((st) => (st.params as any).text as string);
    expect(texts[0]).toBe('lib');
    expect(texts).toContain('Components · 1 components');
    expect(texts).toContain('Layouts · 1 components');
    expect(texts).toContain('Overlays · 0 components');
  });
});

describe('ApplicationMode with edge cases', () => {
  const edgeVariant = { index: 1, name: 'Many items', description: null, template: null, inputs: null, edgeCase: true as const };
  const withEdge = (): CacheEntry => ({
    ...entry('Card', 'x-card', ['ui']),
    variants: [entry('Card', 'x-card').variants[0], edgeVariant],
    captures: [
      { key: '0', variant: 0, state: null, width: 10, height: 10 },
      { key: '1', variant: 1, state: null, width: 10, height: 30 },
    ],
  });
  const edgeContext = (extra: Record<string, unknown> = {}) =>
    testContext({
      projects: [app],
      config: { mode: 'application', rootSelector: 'app-root', routes: 'apps/app/src/app/app.routes.ts' },
      captures: { app: { project: 'app', packageName: 'app', root: 'apps/app', capturedAt: '', entries: [withEdge()] } },
      readCapture: () => file,
      selectorClasses: () => [],
      ...extra,
    });
  const edgeScreen = { route: '/a (edge: long)', group: 'main', chain: [{ class: 'Shell' }], edgeCase: true };

  it('generates the Edge Cases page instead of carrying it when a variant or a screen is an edge case', () => {
    const bc = edgeContext();
    const edge = mode.pages(bc).find((p) => p.name === 'Edge Cases')!;
    expect([edge.kind, edge.tier]).toEqual(['tier', 'Edge Cases']);
    expect(mode.handPages(mode.pages(bc))).toEqual(['Third-party']);
    const screens = edgeContext({ options: { catalogs: { screens: { viewports: [{ name: 'w', width: 100, height: 100 }], hide: {}, storage: {}, screens: [edgeScreen], overlays: [] } } } });
    screens.captures['app'].entries = [];
    expect(mode.pages(screens).find((p) => p.name === 'Edge Cases')?.kind).toBe('tier');
  });

  it('draws the edge variant on the Edge Cases page and leaves it off the page of its tier', () => {
    const bc = edgeContext();
    const pages = mode.pages(bc);
    const page = (n: string) => pages.find((p) => p.name === n)!;
    expect(mode.count(bc, page('Components'))).toBe(1);
    expect(mode.count(bc, page('Edge Cases'))).toBe(1);
    const components = new BuildScript('c');
    mode.emitPage(bc, components, page('Components'));
    const edge = new BuildScript('e');
    expect(mode.emitPage(bc, edge, page('Edge Cases'))).toBe(1);
    const keys = (s: BuildScript) => s.steps.map((st) => (st.params as any)?.props?.pluginData?.prismKey).filter(Boolean);
    expect(keys(components)).toEqual(['app/section/ui', 'app/Card/0', 'app/Card']);
    expect(keys(edge)).toEqual(['app/edge/section/ui', 'app/Card/1', 'app/edge/Card']);
  });

  it('draws the edge screens above the edge sets', () => {
    const bc = edgeContext({ options: { catalogs: { screens: { viewports: [{ name: 'w', width: 100, height: 100 }], hide: {}, storage: {}, screens: [edgeScreen], overlays: [] } } } });
    const edge = new BuildScript('e');
    const page = mode.pages(bc).find((p) => p.name === 'Edge Cases')!;
    expect(mode.count(bc, page)).toBe(2);
    expect(mode.emitPage(bc, edge, page)).toBe(2);
    const sections = edge.steps.filter((st) => st.command === 'node.create' && (st.params as any).type === 'section').map((st) => [(st.params as any).name, (st.params as any).y]);
    expect(sections[0]).toEqual(['main', 0]);
    expect(sections[1][1]).toBeGreaterThan(280);
  });
});
