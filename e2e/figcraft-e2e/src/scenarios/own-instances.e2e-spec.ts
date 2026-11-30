// Decision 6: an embedded component of the project itself is an instance of its set, never copied layers. Plain directory,
// the CLI of the installed @rxap/figcraft.
import * as fs from 'node:fs';
import { componentSource, prismSite, type ComponentSpec } from '../support/fixtures';
import { describeWith, KIT_FILE } from '../support/env';
import { expectExit } from '../support/expect';
import { readDoc } from '../support/figfile';
import { createPlainProject, Workspace } from '../support/workspace';

const ARGS = ['--root', '.', '--config', 'figcraft/figcraft.json'];
const DESIGN = 'demo.figcraft';
const COMPONENTS: ComponentSpec[] = [
  { className: 'DemoInnerComponent', selector: 'demo-inner', label: 'Inner', look: 'card' },
  // the outer component embeds the inner one with another text
  { className: 'DemoOuterComponent', selector: 'demo-outer', label: 'Outer', look: 'card', html: '<demo-inner>Other</demo-inner>' },
];

describeWith(['playwright', 'chromium', 'figcraftCli', 'zip', 'kit'], 'own components as instances', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createPlainProject('own-instances');
    ws.writeJson('figcraft/figcraft.json', { version: 1, mode: 'library', adapter: 'material', docName: 'demo', designFile: DESIGN, pageName: '@fork/demo', kit: 'design/angular-components.figcraft', prismOutputPath: 'dist/prism/demo' });
    ws.write('dist/prism/demo/index.html', prismSite(COMPONENTS));
    for (const c of COMPONENTS) ws.write(`src/lib/${c.selector}.component.ts`, componentSource(c));
    fs.mkdirSync(ws.path('design'), { recursive: true });
    fs.copyFileSync(KIT_FILE, ws.path('design/angular-components.figcraft'));
    expectExit(await ws.figcraft(['capture', ...ARGS]), 0, 'figcraft capture');
  });
  afterAll(() => ws?.remove());

  it('the outer set holds an instance of the inner set, not a copy of its layers', async () => {
    expectExit(await ws.figcraft(['build', ...ARGS]), 0, 'figcraft build');
    const doc = readDoc(ws.path(DESIGN));
    const nodes = Object.values(doc.nodes);
    const inner = nodes.find((n) => n.type === 'instance' && n.name === 'demo-inner');
    expect(inner).toBeDefined();
    const main = doc.nodes[String(inner?.component)];
    expect(main?.type).toBe('component');
    expect(doc.nodes[String(main?.parent)]?.name).toBe('demo-inner'); // the set of the inner component
    expect(nodes.filter((n) => n.type === 'frame' && n.name === 'demo-inner' && doc.nodes[String(n.parent)]?.type === 'frame')).toEqual([]);
  });

  it('the text that differs from the variant is an override of the instance', () => {
    const doc = readDoc(ws.path(DESIGN));
    const inner = Object.values(doc.nodes).find((n) => n.type === 'instance' && n.name === 'demo-inner');
    const texts: string[] = [];
    const walk = (id: string) => {
      const n = doc.nodes[id];
      if (n?.type === 'text') texts.push(String(n.characters));
      for (const c of n?.children ?? []) walk(String(c));
    };
    walk(String(inner?.id));
    expect(texts).toContain('Other');
  });

  it('verify finds no layer copy', async () => {
    const res = await ws.figcraft(['verify', ...ARGS, '--checks', 'instances']);
    expectExit(res, 0, 'figcraft verify --checks instances');
  });
});
