import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { PrototypeCatalog } from '../catalog/catalog';
import { hasZipTools, pack } from '../io/zip';
import type { ScreenFrame } from './emit-screens';
import { wirePrototype } from './prototype';
import { BuildScript } from './script';
import { FakeFigcraftCli } from './testing';
import { testContext } from './testing';
import type { PostProcessContext } from './types';

const describeIfZip = hasZipTools() ? describe : describe.skip;
const viewports = [
  { name: 'wide', width: 1000, height: 600 },
  { name: 'narrow', width: 400, height: 800 },
];
type N = { id: string; type: string; name: string; parent?: string; children?: string[]; characters?: string };

/** A document with the Screens frames `/a@wide` (id 10) and `/b@wide` (id 20): in 10 a button (11) with a text (12), a link (13) with a text (14), a plain text (15). */
const nodes = (): Record<string, N> => ({
  '1': { id: '1', type: 'page', name: 'Screens', children: ['10', '20'] },
  '10': { id: '10', type: 'frame', name: '/a @ 1000x600', parent: '1', children: ['11', '13', '15'] },
  '11': { id: '11', type: 'frame', name: 'button.mdc-button', parent: '10', children: ['12'] },
  '12': { id: '12', type: 'text', name: 'span', parent: '11', characters: 'Go' },
  '13': { id: '13', type: 'frame', name: 'a.link', parent: '10', children: ['14'] },
  '14': { id: '14', type: 'text', name: 'span', parent: '13', characters: 'More' },
  '15': { id: '15', type: 'text', name: 'p', parent: '10', characters: 'Click Go to continue' },
  '20': { id: '20', type: 'frame', name: '/b @ 1000x600', parent: '1', children: [] },
});

type Step = { command: string; params: Record<string, any> };

describeIfZip('wirePrototype', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-proto-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function setup(prototype: Partial<PrototypeCatalog>, found: (step: { params: Record<string, any> }) => unknown = () => ({ ids: [] }), frames: Record<string, ScreenFrame> = {}) {
    const src = fs.mkdtempSync(path.join(dir, 'doc-'));
    fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify({ nodes: nodes(), pages: ['1'] }));
    const file = path.join(src, '..', `${path.basename(src)}.figcraft`);
    pack(src, file);
    const cli = new FakeFigcraftCli({ respond: (step) => (step.command === 'node.find' ? (found(step as never) as never) : undefined) });
    const bc = testContext({ options: { catalogs: { screens: { viewports: [viewports[0]], hide: {}, storage: {}, screens: [], overlays: [] }, prototype: { flows: [], links: [], ...prototype } } } });
    const script = new BuildScript('screens');
    script.data['frames'] = new Map<string, ScreenFrame>(Object.entries({ '/a@wide': { frame: 'fa' }, '/b@wide': { frame: 'fb' }, ...frames }));
    const ids = new Map<string, string | number | undefined>([['fa', 10], ['fb', 20]]);
    const context: PostProcessContext = {
      bc,
      file,
      cli,
      pages: [{ page: { name: 'Screens', kind: 'screens', select: true }, script, results: [], ids }],
      svgs: [],
      variantIds: new Map(),
    };
    const stepsOf = (label: string): Step[] => (cli.runs.find((r) => r.opts.label === label)?.script ?? []) as Step[];
    return { bc, cli, context, wire: () => stepsOf('prototype-wire'), find: () => stepsOf('prototype-find') };
  }

  it('puts the click on the button around the text, not on the text, navigating to the target screen', async () => {
    const t = setup({ links: [{ on: '/a', text: 'go', to: '/b' }] }, () => ({ ids: [12] }));
    await wirePrototype.run(t.context);
    expect(t.find()).toEqual([
      { command: 'page.select', params: { index: 0 } },
      { command: 'node.find', params: { root: 10, text: 'go', type: 'TEXT', limit: 200 } },
    ]);
    expect(t.wire()).toEqual([
      { command: 'page.select', params: { index: 0 } },
      { command: 'proto.interaction.add', params: { id: '11', trigger: { type: 'onClick' }, action: { type: 'navigate', dest: 20 }, transition: { type: 'instant' } } },
    ]);
    expect(t.bc.report.prototype).toEqual({ links: 1, flows: 0, missing: [] });
  });

  it('never clicks a sentence that only names the button: a text outside a clickable layer is reported', async () => {
    const t = setup({ links: [{ on: '/a', text: 'continue', to: '/b' }] }, () => ({ ids: [15] }));
    await wirePrototype.run(t.context);
    expect(t.wire().filter((s) => s.command === 'proto.interaction.add')).toEqual([]);
    expect(t.bc.report.prototype?.missing).toEqual(['/a @wide: no button or link with text "continue"']);
  });

  it('back, url and stay: the action, and the reason of a stay as plugin data', async () => {
    const t = setup(
      {
        links: [
          { on: '/a', text: 'go', back: true },
          { on: '/a', text: 'more', url: 'https://x.test' },
          { on: '/a', text: 'more', stay: true, effect: 'outside', why: 'a download', nth: 0 },
        ],
      },
      (step) => ({ ids: [step.params['text'] === 'go' ? 12 : 14] }),
    );
    await wirePrototype.run(t.context);
    const wire = t.wire();
    expect(wire.filter((s) => s.command === 'proto.interaction.add').map((s) => [s.params['id'], s.params['action']])).toEqual([
      ['11', { type: 'back' }],
      ['13', { type: 'openUrl', url: 'https://x.test' }],
    ]);
    // the stay link reaches a button that already has a link: the first one wins, nothing is wired twice
    expect(wire.some((s) => s.command === 'node.set')).toBe(false);
    const t2 = setup({ links: [{ on: '/a', text: 'more', stay: true, effect: 'outside', why: 'a download' }] }, () => ({ ids: [14] }));
    await wirePrototype.run(t2.context);
    expect(t2.wire().find((s) => s.command === 'node.set')).toEqual({ command: 'node.set', params: { ids: ['13'], props: { pluginData: { stay: 'outside: a download' } } } });
    expect(t2.wire().find((s) => s.command === 'proto.interaction.add')?.params['action']).toEqual({ type: 'navigate', dest: 10 });
  });

  it('a link with `after` is a delay on the frame; flows start at the screen of both viewports', async () => {
    const t = setup({ flows: [{ route: '/a', name: 'Main' }], links: [{ on: '/a', after: 1500, to: '/b' }] });
    await wirePrototype.run(t.context);
    expect(t.wire()).toEqual([
      { command: 'page.select', params: { index: 0 } },
      { command: 'proto.flow.add', params: { start: 10, name: 'Main 1000' } },
      { command: 'proto.interaction.add', params: { id: 10, trigger: { type: 'afterDelay', ms: 1500 }, action: { type: 'navigate', dest: 20 }, transition: { type: 'instant' } } },
    ]);
    expect(t.find().filter((s) => s.command === 'node.find')).toEqual([]);
    expect(t.bc.report.prototype).toEqual({ links: 1, flows: 1, missing: [] });
  });

  it('finds a layer by name, a backdrop in the overlay, a text of the screen scope; exact and nth narrow the hits', async () => {
    const t = setup(
      {
        links: [
          { on: '/a', layer: 'swatch', to: '/b' },
          { on: '/a + menu', backdrop: true, to: '/a' },
          { on: '/a', text: 'More', scope: 'screen', to: '/b', exact: true },
        ],
      },
      () => ({ ids: [14] }),
      { '/a + menu@wide': { frame: 'fa', overlay: 'ov' } },
    );
    t.context.pages[0].ids.set('ov', 30);
    await wirePrototype.run(t.context);
    expect(t.find().filter((s) => s.command === 'node.find').map((s) => s.params)).toEqual([
      { root: 10, name: 'swatch', limit: 200 },
      { root: 30, name: 'cdk-overlay-backdrop', limit: 1 },
      { root: 10, text: 'More', type: 'TEXT', limit: 200 },
    ]);
  });

  it('expands `on` lists and the {on} and {base} placeholders; links of another viewport or to a missing screen are left out', async () => {
    const t = setup(
      { links: [{ on: '/a', text: 'go', to: '{on}' }, { on: '/c', text: 'x', to: '/a' }, { on: '/a', text: 'go', to: '/b', viewport: 'narrow' }] },
      () => ({ ids: [12] }),
    );
    await wirePrototype.run(t.context);
    expect(t.wire().filter((s) => s.command === 'proto.interaction.add').map((s) => s.params['action'])).toEqual([{ type: 'navigate', dest: 10 }]);
    expect(t.bc.report.prototype?.missing).toEqual(['/c @wide -> /a: no such screen']);
  });

  it('does nothing without screens or without links and flows', async () => {
    const t = setup({});
    await wirePrototype.run(t.context);
    expect(t.cli.runs.filter((r) => /prototype/.test(r.opts.label ?? ''))).toEqual([]);
    expect(t.bc.report.prototype).toBeUndefined();
  });
});
