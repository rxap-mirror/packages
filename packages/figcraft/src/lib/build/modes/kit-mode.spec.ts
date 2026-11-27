import type { CacheEntry, CaptureFile } from '../../capture/cache-types';
import type { ComposeSets } from '../../capture/jobs';
import { BuildScript } from '../script';
import { testContext } from '../testing';
import type { BuildProject } from '../types';
import { KitMode } from './kit-mode';

const material: BuildProject = { name: 'material', root: 'src/material', packageName: '@angular/material', group: '- Angular' };
const compose: ComposeSets = { 'mat-divider': { class: 'MatDivider' } };
const mode = new KitMode();

const entry = (className: string, variants: string[]): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector: `x-${className.toLowerCase()}`,
  source: `src/material/${className}.ts`,
  sections: ['divider'],
  description: '',
  parts: [],
  states: [],
  variants: variants.map((name, index) => ({ index, name, description: null, template: '<hr>', inputs: null })),
  captures: variants.map((_, i) => ({ key: String(i), variant: i, state: null, width: 100, height: 10 })),
});
const showcase: CaptureFile = { tree: { width: 100, height: 10, children: [{ type: 'frame', fcId: '1', name: 'hr', x: 0, y: 0, width: 100, height: 10, children: [] } as never] }, dark: {}, decl: {} };
const composeCapture: CaptureFile = { tree: { width: 100, height: 10, children: [{ type: 'frame', fcId: '1', name: 'mat-divider', x: 0, y: 0, width: 100, height: 10, composeRoot: true, children: [] } as never] }, dark: {}, decl: {} };

const context = () => {
  const entries = [entry('MatDivider', ['Default', 'compose mat-divider: ']), entry('Plain', ['Default'])];
  return testContext({
    projects: [material],
    config: { mode: 'kit', compose: 'figcraft/compose.json', composition: 'figcraft/composition.json', docName: 'angular-components' },
    options: { compose },
    captures: { material: { project: 'material', packageName: '@angular/material', root: 'src/material', capturedAt: '', entries } },
    readCapture: (_p, e, cap) => (e.variants.find((v) => v.index === cap.variant)?.name.startsWith('compose') ? composeCapture : showcase),
  });
};

describe('KitMode.pages', () => {
  it('starts with Foundations (selected), then the pages of the libraries under their group dividers', () => {
    expect(mode.pages(context()).map((p) => [p.name, p.kind, p.select])).toEqual([
      ['Foundations', 'overview', false],
      ['- Angular', 'divider', false],
      ['@angular/material', 'library', true],
    ]);
  });

  it('has no hand pages and draws the foundations last, so every component token they list is known', () => {
    const bc = context();
    expect(mode.handPages(mode.pages(bc))).toEqual([]);
    expect(mode.emitOrder(mode.pages(bc))).toEqual([1, 2, 0]);
  });
});

describe('KitMode.validate', () => {
  it('needs a library with a capture and the sets of compose.json', () => {
    expect(() => mode.validate(context())).not.toThrow();
    expect(() => mode.validate({ ...context(), projects: [] })).toThrow(/at least one library/);
    const none = context();
    expect(() => mode.validate(Object.assign(Object.create(none), { composeSpec: {} }))).toThrow(/compose.json with sets/);
  });
});

describe('KitMode.emitPage', () => {
  it('draws the Compose section above the component sets; the composable variants stay out of the sets of their class', () => {
    const bc = context();
    const page = mode.pages(bc).find((p) => p.kind === 'library')!;
    expect(mode.count(bc, page)).toBe(3);
    const s = new BuildScript('t');
    expect(mode.emitPage(bc, s, page)).toBe(3);
    const sections = s.steps.filter((st) => st.command === 'node.create' && (st.params as any).type === 'section').map((st) => [(st.params as any).name, (st.params as any).y]);
    expect(sections[0]).toEqual(['Compose', 0]);
    expect(sections[1][1]).toBeGreaterThan(0);
    const sets = s.steps.filter((st) => st.command === 'component.combineVariants');
    // MatDivider's showcase variant and Plain: two sets; the composable one is a single main component `Compose/mat-divider`
    expect(sets).toHaveLength(2);
    expect(s.steps.some((st) => (st.params as any)?.name === 'Compose/mat-divider')).toBe(true);
    expect([...bc.composed.keys()]).toEqual(['mat-divider']);
  });

  it('draws the foundations as the first page, from the tokens the pages registered', () => {
    const bc = context();
    const s = new BuildScript('t');
    mode.emitOverview(bc, s, mode.pages(bc));
    expect(s.steps[0]).toEqual({ command: 'page.select', params: { index: 0 } });
    expect(s.steps.some((st) => st.command === 'variable.createCollection' && (st.params as any).name === 'mat-sys')).toBe(true);
  });
});
