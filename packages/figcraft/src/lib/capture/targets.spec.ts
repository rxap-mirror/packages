import * as path from 'node:path';
import { DEFAULT_OVERLAY_OPENERS } from '../config/config';
import { overlayTargets, routeTargets } from './targets';

describe('overlayTargets', () => {
  const sources = [
    `this.dialog.open(ConfirmDialogComponent, { width: '400px' });`,
    `this.sheet.open<FooSheet, Data>(FooSheet)`,
    `providers: [{ provide: OPEN_DIALOG_DIRECTIVE_COMPONENT_TOKEN, useValue: InfoDialog }]`,
    `class A extends OpenDialogDirective { constructor() { super(AboutDialog); } }`,
    `window.open('x')`,
    `list.open(lowercase)`,
  ];

  it('finds the classes the default openers see', () => {
    expect([...overlayTargets(sources, DEFAULT_OVERLAY_OPENERS)].sort()).toEqual([
      'AboutDialog',
      'ConfirmDialogComponent',
      'FooSheet',
      'InfoDialog',
    ]);
  });

  it('uses only the configured openers', () => {
    const only = [{ name: 'x', pattern: String.raw`show\(\s*([A-Z]\w+)` }];
    expect([...overlayTargets(['a.show(Panel)', 'b.open(Dialog)'], only)]).toEqual(['Panel']);
  });

  it('is empty without openers or sources', () => {
    expect(overlayTargets(sources, []).size).toBe(0);
    expect(overlayTargets([], DEFAULT_OVERLAY_OPENERS).size).toBe(0);
  });
});

describe('routeTargets', () => {
  const file = '/w/app/app.routes.ts';
  const files: Record<string, string> = {
    [path.resolve('/w/app', 'home/home.ts')]: 'export default class HomePage {}',
    [path.resolve('/w/app', 'about/about.ts')]: 'export class AboutComponent {}',
    [path.resolve('/w/app', 'none/none.ts')]: 'export const x = 1;',
  };
  const read = (f: string) => files[f];

  it('reads the member a `.then` picks', () => {
    const src = `{ path: 'a', loadComponent: () => import('./a/a').then((m) => m.ALazy) }`;
    expect([...routeTargets(file, src, read)]).toEqual(['ALazy']);
    expect([...routeTargets(file, `import('./a/a').then(m => m.Other)`, read)]).toEqual(['Other']);
  });

  it('reads the default or *Component export of a bare import', () => {
    const src = `import('./home/home'); import('./about/about'); import('./none/none'); import('./missing/m')`;
    expect([...routeTargets(file, src, read)].sort()).toEqual(['AboutComponent', 'HomePage']);
  });

  it('collects `component:` entries', () => {
    expect([...routeTargets(file, `{ path: '', component: ShellComponent }`, read)]).toEqual(['ShellComponent']);
  });
});
