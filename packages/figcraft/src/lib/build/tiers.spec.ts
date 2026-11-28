import type { CacheEntry, CaptureFile } from '../capture/cache-types';
import { testContext } from './testing';
import { resolveTiers, type AppIo } from './tiers';
import type { BuildProject } from './types';

const app: BuildProject = { name: 'app', root: 'apps/app', packageName: 'app' };

const entry = (className: string, selector: string | null, source = `apps/app/src/app/${className}.ts`): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector,
  source,
  sections: [],
  description: '',
  parts: [],
  states: [],
  variants: [{ index: 0, name: 'Default', description: null, template: null, inputs: null }],
  captures: [{ key: '0', variant: 0, state: null, width: 10, height: 10 }],
});

const files: Record<string, string> = {
  '/ws/apps/app/src/app/app.routes.ts': `export const routes = [{ path: 'a', loadComponent: () => import('./view-a').then((m) => m.ViewAComponent) }, { path: 'b', component: ViewBComponent }];`,
  '/ws/apps/app/src/app/Shell.ts': '@Component({ template: `<header></header><!-- <router-outlet/> --><router-outlet />` }) class Shell {}',
  '/ws/apps/app/src/app/Page.ts': "@Component({ templateUrl: './page.html' }) class Page {}",
  '/ws/apps/app/src/app/page.html': '<main><router-outlet></router-outlet></main>',
  '/ws/apps/app/src/app/opener.ts': 'this.dialog.open(ConfirmDialog, {});',
  '/ws/apps/app/src/app/Plain.ts': '@Component({ template: `<p>x</p>` }) class Plain {}',
};
const io: AppIo = {
  readFile: (f) => files[f],
  sourceFiles: () => ['/ws/apps/app/src/app/app.routes.ts', '/ws/apps/app/src/app/opener.ts', '/ws/apps/app/src/app/spec.spec.ts'].filter((f) => !/\.spec\.ts$/.test(f)),
};

const frameLayer = { type: 'frame', fcId: '1', name: 'div', fill: { r: 1, g: 1, b: 1, a: 1 } };
const textLayer = { type: 'text', fcId: '2', name: 'span' };
const captureOf = (children: unknown[]): CaptureFile => ({ tree: { width: 10, height: 10, children: children as never }, dark: {}, decl: {} });

function tiers(entries: CacheEntry[], capture: (e: CacheEntry) => CaptureFile = () => captureOf([textLayer]), config = {}) {
  const bc = testContext({
    projects: [app],
    config: { mode: 'application', rootSelector: 'app-root', routes: 'apps/app/src/app/app.routes.ts', sourceRoot: 'apps/app/src/app', ...config },
    captures: { app: { project: 'app', packageName: 'app', root: 'apps/app', capturedAt: '', entries } },
    readCapture: (_p, e) => capture(e),
  });
  return { bc, tierOf: resolveTiers(bc, app, io) };
}

describe('resolveTiers', () => {
  it('puts a component with a router-outlet in its template (not in a comment) on Layouts, also through templateUrl', () => {
    const { tierOf } = tiers([entry('Shell', 'x-shell'), entry('Page', 'x-page')]);
    expect(tierOf(entry('Shell', 'x-shell'))).toBe('Layouts');
    expect(tierOf(entry('Page', 'x-page'))).toBe('Layouts');
  });

  it('puts the bootstrapped root selector on Layouts', () => {
    const { tierOf } = tiers([entry('Root', 'app-root')]);
    expect(tierOf(entry('Root', 'app-root'))).toBe('Layouts');
  });

  it('puts route targets (loadComponent member, component:) on Views and classes opened as an overlay on Overlays', () => {
    const { tierOf } = tiers([]);
    expect(tierOf(entry('ViewAComponent', 'x-a'))).toBe('Views');
    expect(tierOf(entry('ViewBComponent', 'x-b'))).toBe('Views');
    expect(tierOf(entry('ConfirmDialog', 'x-c'))).toBe('Overlays');
  });

  it('puts a component that only arranges hosts of our components on Patterns, one with its own look on Components', () => {
    const arranging = captureOf([{ type: 'frame', fcId: '1', name: 'div', children: [{ type: 'frame', fcId: '2', name: 'x-card', host: 'x-card' }] }]);
    const painted = captureOf([{ ...frameLayer, children: [{ type: 'frame', fcId: '2', name: 'x-card', host: 'x-card' }] }]);
    const { tierOf, bc } = tiers([entry('Plain', 'x-plain'), entry('Arr', 'x-arr'), entry('Painted', 'x-painted')], (e) => (e.className === 'Arr' ? arranging : e.className === 'Painted' ? painted : captureOf([textLayer])));
    expect(tierOf(entry('Arr', 'x-arr'))).toBe('Patterns');
    expect(tierOf(entry('Painted', 'x-painted'))).toBe('Components');
    expect(tierOf(entry('Plain', 'x-plain'))).toBe('Components');
    expect(bc.report.tiers).toEqual({ 'x-arr': 'Patterns', 'x-painted': 'Components', 'x-plain': 'Components' });
  });

  it('does not count the own host of the component as a host of another one', () => {
    const own = captureOf([{ type: 'frame', fcId: '1', name: 'x-own', host: 'x-own' }]);
    const { tierOf } = tiers([entry('Own', 'x-own')], () => own);
    expect(tierOf(entry('Own', 'x-own'))).toBe('Components');
  });
});
