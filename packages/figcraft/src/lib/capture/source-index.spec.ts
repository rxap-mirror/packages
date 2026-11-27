import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sectionPath, sourceIndex, toJs, loadTypescript } from './source-index';

const ts = loadTypescript();

function parse(expression: string) {
  const sf = ts.createSourceFile('x.ts', `const x = ${expression};`, ts.ScriptTarget.Latest, true);
  const decl = (sf.statements[0] as import('typescript').VariableStatement).declarationList.declarations[0];
  return { node: decl.initializer, sf };
}
const js = (expression: string) => {
  const { node, sf } = parse(expression);
  return toJs(ts, node, sf);
};

describe('toJs', () => {
  it('reads literals', () => {
    expect(js("'a'")).toBe('a');
    expect(js('`plain`')).toBe('plain');
    expect(js('42')).toBe(42);
    expect(js('-3')).toBe(-3);
    expect(js('true')).toBe(true);
    expect(js('false')).toBe(false);
    expect(js('null')).toBeNull();
  });

  it('keeps the source of a template expression without its backticks', () => {
    expect(js('`a ${b} c`')).toBe('a ${b} c');
  });

  it('reads arrays and objects, unquoting keys', () => {
    expect(js("{ a: 1, 'b-c': [1, 'x'], \"d\": { e: false } }")).toEqual({ a: 1, 'b-c': [1, 'x'], d: { e: false } });
  });

  it('looks through `as` and parentheses', () => {
    expect(js("({ a: 1 } as const)")).toEqual({ a: 1 });
  });

  it('gives null for what it cannot evaluate and for a missing node', () => {
    expect(js('someCall()')).toBeNull();
    expect(toJs(ts, undefined, undefined as never)).toBeNull();
  });

  it('skips spreads and shorthand properties of an object', () => {
    expect(js('{ a: 1, ...rest, b }')).toEqual({ a: 1 });
  });
});

describe('sectionPath', () => {
  const root = '/w/lib';
  it('is empty outside src', () => {
    expect(sectionPath(root, '/w/lib/other/a.ts')).toEqual([]);
  });

  it('uses the folders below src/lib and drops the class own folder', () => {
    // `lib` stays a section: only `src/app` is skipped (identical to the viewer copy)
    expect(sectionPath(root, '/w/lib/src/lib/button/primary/primary.component.ts')).toEqual(['lib', 'button']);
    expect(sectionPath(root, '/w/lib/src/lib/button/button.component.ts')).toEqual(['lib']);
    expect(sectionPath(root, '/w/lib/src/lib/forms/field.ts')).toEqual(['lib', 'forms']);
  });

  it('skips the app folder of an application', () => {
    expect(sectionPath(root, '/w/lib/src/app/header/header.component.ts')).toEqual([]);
    expect(sectionPath(root, '/w/lib/src/app/pages/home/page.ts')).toEqual(['pages', 'home']);
  });

  it('puts the secondary entry point folders first', () => {
    expect(sectionPath(root, '/w/lib/table/src/lib/cell/cell.component.ts')).toEqual(['table', 'lib']);
    expect(sectionPath(root, '/w/lib/table/src/lib/rows/cell/other.ts')).toEqual(['table', 'lib', 'rows', 'cell']);
  });
});

describe('sourceIndex', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-src-'));
    const write = (rel: string, text: string) => {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    write(
      'libs/ui/src/lib/button/button.component.ts',
      `@Showcase({
  description: 'A button',
  variants: [
    { name: 'Primary', description: 'filled', inputs: { label: 'Save', disabled: false }, content: 'Go' },
    { name: 'Hosted', host: { template: '<ui-button>x</ui-button>' } },
  ],
})
@Component({ selector: 'ui-button,  [uiButton]', template: '' })
export class ButtonComponent {}

export class NotShowcased {}
`,
    );
    write(
      'libs/ui/src/lib/dir/dir.directive.ts',
      `@Showcase({ variants: [{ name: 'A', template: '<div uiDir></div>' }, { name: 'Many items', edgeCase: true, template: '<div uiDir></div>' }] })
@Directive({ selector: '[uiDir]' })
export class DirDirective {}`,
    );
    write('libs/ui/src/lib/skip/skip.spec.ts', `@Showcase({}) @Component({selector:'x'}) export class SkipSpec {}`);
    write('libs/ui/src/lib/prism/p.ts', `@Showcase({}) @Component({selector:'x'}) export class InPrism {}`);
    write('libs/ui/src/lib/plain/plain.ts', `@Component({selector:'x'}) export class Plain {}`);
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('indexes showcased components and directives with selector, source, sections and variants', () => {
    const index = sourceIndex(dir, { root: 'libs/ui' });
    expect(Object.keys(index).sort()).toEqual(['ButtonComponent', 'DirDirective']);
    const button = index['ButtonComponent'];
    expect(button).toMatchObject({
      className: 'ButtonComponent',
      kind: 'component',
      selector: 'ui-button, [uiButton]',
      source: path.join('libs/ui/src/lib/button/button.component.ts'),
      sections: ['lib'],
      description: 'A button',
    });
    expect(button.variants).toEqual([
      { name: 'Primary', description: 'filled', template: null, inputs: { label: 'Save', disabled: false }, content: 'Go' },
      { name: 'Hosted', description: null, template: '<ui-button>x</ui-button>', inputs: null, content: null },
    ]);
    expect(index['DirDirective']).toMatchObject({ kind: 'directive', selector: '[uiDir]' });
    expect(index['DirDirective'].variants?.[0].template).toBe('<div uiDir></div>');
    // `edgeCase: true` of a showcase variant (an extreme: long text, many items) is kept, the default is not marked
    expect(index['DirDirective'].variants?.map((v) => v.edgeCase)).toEqual([undefined, true]);
  });
});
