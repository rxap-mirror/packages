import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { selectorClasses } from './selector-classes';

describe('selectorClasses', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-sel-'));
    const write = (rel: string, text: string) => {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    write('p/src/a.component.ts', `@Component({\n  selector: 'app-a',\n  template: ''\n})\nexport class AComponent {}`);
    write('p/src/b.directive.ts', `@Directive({ selector: '[appB],\n  [app-b]' })\nexport abstract class BDirective {}`);
    write('p/src/x.spec.ts', `@Component({ selector: 'spec' }) export class XSpec {}`);
    write('p/src/x.showcase.ts', `@Component({ selector: 'sc' }) export class XShowcase {}`);
    write('p/src/prism/y.ts', `@Component({ selector: 'pr' }) export class YPrism {}`);
    write('p/src/none.ts', `export class NoSelector {}`);
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('lists components and directives with a selector, specs and showcases left out', () => {
    const found = selectorClasses(dir, { root: 'p' }).sort((a, b) => a.className.localeCompare(b.className));
    expect(found).toEqual([
      { kind: 'component', selector: 'app-a', className: 'AComponent', source: path.join('p/src/a.component.ts') },
      { kind: 'directive', selector: '[appB], [app-b]', className: 'BDirective', source: path.join('p/src/b.directive.ts') },
    ]);
  });
});
