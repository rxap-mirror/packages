import type { CacheEntry, CaptureFile } from '../../capture/cache-types';
import { BuildScript } from '../script';
import { testContext, TEST_PROJECT } from '../testing';
import type { BuildProject, PageSpec } from '../types';
import { commonDir, LibraryMode } from './library-mode';

const lib = (name: string, extra: Partial<BuildProject> = {}): BuildProject => ({ name, root: `packages/angular/${name}`, packageName: `@rxap/${name}`, ...extra });
const mode = new LibraryMode();
const steps = (s: BuildScript) => JSON.parse(JSON.stringify(s.steps)) as { command: string; params: Record<string, any>; as?: string }[];

describe('LibraryMode.pages', () => {
  it('starts with the overview, then one page per library under its divider (groups sorted, libraries by npm name)', () => {
    const projects = [lib('table', { group: '- Material', packageName: '@rxap/material-table' }), lib('layout', { group: '- Angular' }), lib('forms', { group: '- Angular' }), lib('plain')];
    const bc = testContext({ projects });
    expect(mode.pages(bc).map((p) => [p.name, p.kind, p.select])).toEqual([
      ['Overview', 'overview', false],
      ['@rxap/plain', 'library', true],
      ['- Angular', 'divider', false],
      ['@rxap/forms', 'library', true],
      ['@rxap/layout', 'library', true],
      ['- Material', 'divider', false],
      ['@rxap/material-table', 'library', true],
    ]);
  });

  it('takes group and page name from the config for a file with one library, the project wins', () => {
    const one = testContext({ projects: [lib('a')], config: { group: '- Angular', pageName: 'A page' } });
    expect(mode.pages(one).map((p) => p.name)).toEqual(['Overview', '- Angular', 'A page']);
    const own = testContext({ projects: [lib('a', { pageName: 'Mine', group: '- X' })], config: { group: '- Angular', pageName: 'A page' } });
    expect(mode.pages(own).map((p) => p.name)).toEqual(['Overview', '- X', 'Mine']);
    const two = testContext({ projects: [lib('a'), lib('b')], config: { group: '- Angular', pageName: 'A page' } });
    expect(mode.pages(two).map((p) => p.name)).toEqual(['Overview', '@rxap/a', '@rxap/b']);
  });

  it('generates every page: there are no hand pages', () => {
    expect(mode.handPages(mode.pages(testContext({ projects: [lib('a')] })))).toEqual([]);
  });
});

describe('LibraryMode.validate', () => {
  it('needs a kit and a library', () => {
    expect(() => mode.validate(testContext())).not.toThrow();
    expect(() => mode.validate({ ...testContext(), projects: [] })).toThrow(/at least one library/);
  });
});

describe('LibraryMode.emitPage', () => {
  it('draws the library of the page and returns the number of classes', () => {
    const entry: CacheEntry = {
      className: 'Btn',
      title: 'Btn',
      kind: 'component',
      selector: 'x-btn',
      source: 'libs/ui/src/lib/btn.ts',
      sections: [],
      description: '',
      parts: [],
      states: [],
      variants: [{ index: 0, name: 'A', description: null, template: null, inputs: null }],
      captures: [{ key: '0', variant: 0, state: null, width: 10, height: 10 }],
    };
    const file: CaptureFile = { tree: { width: 10, height: 10, children: [] }, dark: {}, decl: {} };
    const bc = testContext({ captures: { ui: { project: 'ui', packageName: '@x/ui', root: 'libs/ui', capturedAt: '', entries: [entry] } }, readCapture: () => file });
    const s = new BuildScript('t');
    const page: PageSpec = { name: '@x/ui', kind: 'library', project: TEST_PROJECT, select: true };
    expect(mode.count(bc, page)).toBe(1);
    expect(mode.count(bc, { name: 'Overview', kind: 'overview', select: false })).toBe(0);
    expect(mode.emitPage(bc, s, page)).toBe(1);
    expect(s.steps.some((st) => st.command === 'component.combineVariants')).toBe(true);
  });
});

describe('commonDir', () => {
  it('is the folder that holds the library roots', () => {
    expect(commonDir(['packages/angular/layout'])).toBe('packages/angular');
    expect(commonDir(['packages/angular/layout', 'packages/angular/material/table'])).toBe('packages/angular');
    expect(commonDir(['libs/a', 'apps/b'])).toBe('.');
    expect(commonDir([])).toBe('.');
  });
});

describe('LibraryMode.emitOverview', () => {
  const textStyles = ['headline-medium', 'body-large', 'body-medium', 'title-medium'].map((n) => `mat-sys-${n}`);

  it('describes the file and lists one line per library page, in the kit text styles', () => {
    const bc = testContext({ projects: [lib('forms'), lib('layout')], kit: { styles: textStyles } });
    const pages = mode.pages(bc);
    pages[1].count = 3;
    const s = new BuildScript('t');
    mode.emitOverview(bc, s, pages);
    const st = steps(s);
    expect(st[0]).toEqual({ command: 'library.setVariableMode', params: { library: 'kit', collection: 'mat-sys', mode: 'Light' } });
    const texts = st.filter((x) => x.command === 'node.create' && x.params['type'] === 'text').map((x) => x.params['text'] as string);
    expect(texts).toEqual([
      'lib · Angular components and directives',
      'Generated from the ng-prism styleguides of packages/angular (@rxap/figcraft). Do not edit by hand: change the showcase or the component, then regenerate.',
      'One page per library, one section per source folder below src/lib, one component set per component or directive, named like its Angular selector. Variants are the ng-prism showcase variants times their states.',
      'Colours, type and elevation are bound to the kit library (Angular Material + CDK): switch mat-sys between Light and Dark to change the scheme.',
      'Libraries',
      '@rxap/forms (packages/angular/forms) · 3 components and directives',
      '@rxap/layout (packages/angular/layout) · 0 components and directives',
    ]);
    expect(st.filter((x) => x.command === 'library.applyStyle').map((x) => x.params['style'])).toEqual([
      'mat-sys-headline-medium',
      'mat-sys-body-large',
      'mat-sys-body-medium',
      'mat-sys-body-medium',
      'mat-sys-title-medium',
      'mat-sys-body-medium',
      'mat-sys-body-medium',
    ]);
    const section = st.find((x) => x.params['type'] === 'section');
    const lineH = (t: string, i: number) => (i === 0 ? 36 : 24) * Math.max(1, Math.ceil(t.length / 140));
    expect(section?.params).toMatchObject({ x: 0, y: 0, width: 1200, name: 'lib', height: 80 + texts.reduce((a, t, i) => a + lineH(t, i) + 16, 0) + 40 });
  });

  it('takes the source folder and the tool from the options', () => {
    const bc = testContext({ projects: [lib('forms')], options: { overview: { generatedFrom: 'the workspace', tool: 'the CI' } } });
    const s = new BuildScript('t');
    mode.emitOverview(bc, s, mode.pages(bc));
    expect(steps(s).some((x) => x.params['text'] === 'Generated from the ng-prism styleguides of the workspace (the CI). Do not edit by hand: change the showcase or the component, then regenerate.')).toBe(true);
  });
});
