import type { ScreensCatalog } from '../catalog/catalog';
import type { ScreensOutput } from '../capture/cache-types';
import { emitScreens } from './emit-screens';
import { BuildScript } from './script';
import { testContext, TEST_PROJECT } from './testing';
import type { BuildCatalogs } from './types';

const viewports = [
  { name: 'wide', width: 1000, height: 600 },
  { name: 'narrow', width: 400, height: 800 },
];
const catalog = (extra: Partial<ScreensCatalog>): ScreensCatalog => ({ viewports, hide: {}, storage: {}, screens: [], overlays: [], ...extra });
const captured = (screens: ScreensOutput['screens']): ScreensOutput => ({ screens });

function run(catalogs: BuildCatalogs, which: 'screens' | 'edge' = 'screens', ids: Record<string, number> = {}) {
  const bc = testContext({ options: { catalogs } });
  for (const [k, v] of Object.entries(ids)) bc.variantIds.set(k, v);
  const s = new BuildScript('t');
  const result = emitScreens(bc, s, TEST_PROJECT, which);
  return { bc, s, result, steps: JSON.parse(JSON.stringify(s.steps)) as { command: string; params: Record<string, any>; as?: string }[] };
}
type Step = { command: string; params: Record<string, any>; as?: string };
const cmds = (steps: Step[], name: string): Step[] => steps.filter((s) => s.command === name);

describe('emitScreens', () => {
  const chain = [{ class: 'Root' }, { class: 'View' }];
  const both = (route: string) => viewports.map((v) => ({ route, viewport: v.name, levels: [{ class: 'Root', key: 'a' }, { class: 'View', key: 'b' }] }));

  it('draws a section per group with one frame per screen and viewport, the chain inserted through the router-outlet slot', () => {
    const { steps, result, bc } = run(
      { screens: catalog({ screens: [{ route: '/a', group: 'main', chain }] }), captured: captured(both('/a')) },
      'screens',
      { 'Root/a': 11, 'View/b': 12 },
    );
    expect(result.count).toBe(1);
    expect(cmds(steps, 'node.create').filter((s) => s.params.type === 'section').map((s) => [s.params.name, s.params.width, s.params.height])).toEqual([['main', 40 * 2 + 1000 + 80 + 400, 40 * 2 + 800]]);
    const frames = cmds(steps, 'node.create').filter((s) => s.params.type === 'frame');
    expect(frames.map((f) => [f.params.name, f.params.x, f.params.y, f.params.width, f.params.height, f.params.props.overflow])).toEqual([
      ['/a @ 1000x600', 40, 40, 1000, 600, 'vertical'],
      ['/a @ 400x800', 1120, 40, 400, 800, 'vertical'],
    ]);
    const inst = cmds(steps, 'instance.create');
    expect(inst.map((i) => [i.params.component, i.params.x, i.params.y])).toEqual([[11, 0, 0], [11, 0, 0]]);
    expect(cmds(steps, 'instance.slotInsert').map((i) => [i.params.slot, i.params.component])).toEqual([['router-outlet', 12], ['router-outlet', 12]]);
    expect(bc.report.screens).toEqual({ drawn: ['/a @ 1000x600', '/a @ 400x800'], missing: [] });
  });

  it('keeps the prism keys of the sections and frames and the frame of every screen for the prototype wiring', () => {
    const { steps, s } = run({ screens: catalog({ screens: [{ route: '/a', group: 'main', chain }] }), captured: captured(both('/a')) }, 'screens', { 'Root/a': 11, 'View/b': 12 });
    const keys = cmds(steps, 'node.set').map((x) => x.params.props.pluginData?.prismKey).filter(Boolean);
    expect(keys).toEqual(['ui/screens/main', 'ui/screen//a@wide', 'ui/screen//a@narrow']);
    const frames = s.data['frames'] as Map<string, { frame?: string }>;
    expect([...frames.keys()]).toEqual(['/a@wide', '/a@narrow']);
    expect(frames.get('/a@wide')?.frame).toBeDefined();
  });

  it('leaves the column of a viewport the screen does not reach empty', () => {
    const { steps, s } = run({ screens: catalog({ screens: [{ route: '/w', group: 'g', chain, viewports: ['narrow'] }] }), captured: captured([{ route: '/w', viewport: 'narrow', levels: [{ class: 'Root', key: 'a' }, { class: 'View', key: 'b' }] }]) }, 'screens', { 'Root/a': 1, 'View/b': 2 });
    const frames = cmds(steps, 'node.create').filter((x) => x.params.type === 'frame');
    expect(frames.map((f) => [f.params.name, f.params.x])).toEqual([['/w @ 400x800', 1120]]);
    expect((s.data['frames'] as Map<string, unknown>).get('/w@wide')).toEqual({ absent: true });
  });

  it('reports a screen whose level was not captured and draws its empty frame only', () => {
    const { steps, bc } = run({ screens: catalog({ screens: [{ route: '/a', group: 'g', chain }] }), captured: captured(both('/a')) }, 'screens', { 'Root/a': 11 });
    expect(cmds(steps, 'instance.create')).toEqual([]);
    expect(bc.report.screens?.missing).toEqual(['/a @ 1000x600: no capture of View', '/a @ 400x800: no capture of View']);
    expect(cmds(steps, 'node.create').filter((s) => s.params.type === 'frame')).toHaveLength(2);
  });

  it('uses the keys of the screen capture and falls back to the chain classes without one', () => {
    const { steps } = run({ screens: catalog({ screens: [{ route: '/a', group: 'g', chain }] }) }, 'screens', {});
    expect(cmds(steps, 'instance.create')).toEqual([]);
  });

  it('draws an overlay screen: the overlay instance on top, the chain sent to the back', () => {
    const { steps, bc } = run(
      {
        screens: catalog({ viewports: [viewports[0]], screens: [{ route: '/a', group: 'g', chain }], overlays: [{ name: 'menu', over: ['/a'], level: [], click: [], class: 'Menu' }] }),
        captured: captured([
          { route: '/a', viewport: 'wide', levels: [{ class: 'Root', key: 'a' }, { class: 'View', key: 'b' }] },
          { route: '/a + menu', group: 'overlays', viewport: 'wide', levels: [{ class: 'Root', key: 'a' }, { class: 'View', key: 'b' }], overlay: { class: 'Menu', key: 'o', x: 30, y: 40 } },
        ]),
      },
      'screens',
      { 'Root/a': 1, 'View/b': 2, 'Menu/o': 3 },
    );
    const names = cmds(steps, 'node.create').filter((s) => s.params.type === 'section').map((s) => s.params.name);
    expect(names).toEqual(['g', 'overlays']);
    const overlayFrame = cmds(steps, 'node.create').find((s) => s.params.name === '/a + menu @ 1000x600');
    expect(overlayFrame?.params.props.overflow).toBe('none');
    const inst = cmds(steps, 'instance.create');
    expect(inst.map((i) => [i.params.component, i.params.x, i.params.y])).toEqual([[1, 0, 0], [3, 30, 40], [1, 0, 0]]);
    expect(cmds(steps, 'arrange.back')).toHaveLength(1);
    expect(bc.report.screens?.drawn).toContain('/a + menu @ 1000x600');
  });

  it('skips removed screens; edge screens go to the edge page only', () => {
    const screens = [
      { route: '/a', group: 'g', chain },
      { route: '/gone', group: 'g', chain, removed: true },
      { route: '/a (edge: long)', group: 'g', chain, edgeCase: true },
    ];
    const normal = run({ screens: catalog({ viewports: [viewports[0]], screens }) }, 'screens', { 'Root/a': 1, 'View/b': 2 });
    expect(normal.result.count).toBe(1);
    expect(cmds(normal.steps, 'node.create').filter((s) => s.params.type === 'frame').map((s) => s.params.name)).toEqual(['/a @ 1000x600']);
    const edge = run({ screens: catalog({ viewports: [viewports[0]], screens }) }, 'edge', { 'Root/a': 1, 'View/b': 2 });
    expect(edge.result.count).toBe(1);
    expect(cmds(edge.steps, 'node.create').filter((s) => s.params.type === 'frame').map((s) => s.params.name)).toEqual(['/a (edge: long) @ 1000x600']);
    expect(cmds(edge.steps, 'node.set').map((x) => x.params.props.pluginData?.prismKey).filter(Boolean)).toEqual(['ui/screens/edge/g', 'ui/screen//a (edge: long)@wide']);
  });

  it('draws nothing for an empty catalogue', () => {
    expect(run({ screens: catalog({}) }).result).toEqual({ count: 0, height: 0 });
  });
});
