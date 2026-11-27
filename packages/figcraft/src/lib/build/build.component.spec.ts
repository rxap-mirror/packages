// Component spec: builds a two-component fixture capture with the real figcraft-cli into a temporary design file linking
// the real kit (packages/angular/angular-components.figcraft). Skipped, with a warning, without figcraft-cli, zip or the kit.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseConfig } from '../config/config';
import type { CacheEntry, CaptureIndex } from '../capture/cache-types';
import { hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools, readFigcraftDoc } from '../io/zip';
import { buildProject } from './build';
import { tinyTheme } from './testing';

const repoRoot = path.resolve(__dirname, '../../../../..');
const kit = path.join(repoRoot, 'packages/angular/angular-components.figcraft');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip', !fs.existsSync(kit) && 'the kit file'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] build component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

const text = (fcId: string, characters: string) => ({
  type: 'text',
  fcId,
  name: 'label',
  x: 12,
  y: 10,
  width: 60,
  height: 20,
  characters,
  fontFamily: 'DejaVu Sans',
  fontStyle: 'Book',
  fontSize: 14,
  letterSpacing: 0,
  textAlign: 'left',
  fontWeight: 400,
  color: { r: 0, g: 0, b: 0, a: 1 },
});
const frame = (fcId: string, children: unknown[]) => ({
  type: 'frame',
  fcId,
  name: 'box',
  x: 0,
  y: 0,
  width: 120,
  height: 40,
  fill: { r: 255, g: 255, b: 255, a: 1 },
  radius: [8, 8, 8, 8],
  clip: true,
  children,
});
const entry = (className: string, selector: string, variants: string[], states: string[], sections: string[]): CacheEntry => ({
  className,
  title: className,
  kind: 'component',
  selector,
  source: `libs/ui/src/lib/${className.toLowerCase()}.ts`,
  sections,
  description: `${className} fixture`,
  parts: [],
  states,
  variants: variants.map((name, index) => ({ index, name, description: null, template: `<${selector}></${selector}>`, inputs: null })),
  captures: variants.flatMap((_, v) => [
    { key: `${v}`, variant: v, state: null, width: 120, height: 40 },
    ...states.map((__, st) => ({ key: `${v}-s${st}`, variant: v, state: st, width: 120, height: 40 })),
  ]),
});

describeIfTools('buildProject with the real figcraft-cli', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-component-'));
    const cache = path.join(dir, 'cache');
    const index: CaptureIndex = {
      project: 'ui',
      packageName: '@x/ui',
      root: 'libs/ui',
      capturedAt: '2026-01-01T00:00:00.000Z',
      entries: [entry('ButtonComponent', 'x-button', ['Primary', 'Secondary'], [], []), entry('CardComponent', 'x-card', ['Default'], ['Hover'], ['cards'])],
    };
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(cache, 'tokens.ui.json'), JSON.stringify(tinyTheme()));
    fs.mkdirSync(path.join(cache, 'ui'), { recursive: true });
    fs.writeFileSync(path.join(cache, 'ui/index.json'), JSON.stringify(index));
    for (const e of index.entries) {
      fs.mkdirSync(path.join(cache, 'ui', e.className), { recursive: true });
      for (const c of e.captures) {
        const data = {
          tree: { width: 120, height: 40, children: [frame('1', [text('2', `${e.className} ${c.key}`)])] },
          dark: { '1': { fill: { r: 0, g: 0, b: 0, a: 1 } }, '2': { text: { r: 255, g: 255, b: 255, a: 1 } } },
          decl: { '1': { 'background-color': 'var(--mat-sys-surface)' }, '2': { color: 'var(--mat-sys-on-surface)' } },
        };
        fs.writeFileSync(path.join(cache, 'ui', e.className, `${c.key}.json`), JSON.stringify(data));
      }
    }
    fs.mkdirSync(path.join(dir, 'libs/ui'), { recursive: true });
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const options = (output: string) => ({
    workspaceRoot: dir,
    config: parseConfig({ mode: 'library', docName: 'fixture', designFile: 'fixture.figcraft', kit, cacheDir: 'cache' }),
    projects: [{ name: 'ui', root: 'libs/ui', packageName: '@x/ui' }],
    output,
    forge: { kind: 'none' as const },
  });

  type Doc = { nodes: Record<string, { id: number; type: string; name: string; children?: number[]; plugin_data?: Record<string, string> }> };
  const named = (doc: Doc, type: string) => Object.values(doc.nodes).filter((n) => n.type === type);

  it('draws the overview page and one page per library with a component set per class and a variant per capture', async () => {
    const out = path.join(dir, 'a.figcraft');
    const result = await buildProject(options(out));
    expect(result.errors).toEqual([]);
    expect(result.pages.map((p) => [p.name, p.classes])).toEqual([
      ['Overview', 0],
      ['@x/ui', 2],
    ]);
    const doc = readFigcraftDoc<Doc>(out);
    expect(named(doc, 'page').map((p) => p.name)).toEqual(['Overview', '@x/ui']);
    const sets = named(doc, 'componentSet');
    expect(sets.map((s) => s.name).sort()).toEqual(['x-button', 'x-card']);
    const variants = (name: string) => (sets.find((s) => s.name === name)?.children ?? []).map((id) => doc.nodes[String(id)].name).sort();
    expect(variants('x-button')).toEqual(['variant=Primary, state=default', 'variant=Secondary, state=default']);
    expect(variants('x-card')).toEqual(['variant=Default, state=Hover', 'variant=Default, state=default']);
    expect(sets.find((s) => s.name === 'x-card')?.plugin_data?.['prismKey']).toBe('ui/CardComponent');
    const sections = named(doc, 'section').map((s) => s.name);
    expect(sections).toEqual(expect.arrayContaining(['fixture', 'ui', 'cards']));
    expect(fs.existsSync(path.join(dir, 'cache/build-report.json'))).toBe(true);
  });

  it('keeps the ids of the previous file when it is built again', async () => {
    const out = path.join(dir, 'b.figcraft');
    await buildProject(options(out));
    const first = readFigcraftDoc<Doc>(out);
    await buildProject(options(out));
    const second = readFigcraftDoc<Doc>(out);
    const idOf = (doc: Doc, name: string) => named(doc, 'componentSet').find((s) => s.name === name)?.id;
    expect(idOf(second, 'x-card')).toBeDefined();
    expect(idOf(second, 'x-card')).toBe(idOf(first, 'x-card'));
    expect(idOf(second, 'x-button')).toBe(idOf(first, 'x-button'));
  });
});
