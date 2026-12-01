import { checkPrototype } from './prototype';
import { at, buildDoc, NodeSpec } from './doc.test-support';

const frame = (name = '/home @ 1440', extra: Partial<NodeSpec> = {}): NodeSpec[] => [
  { id: 'sp', type: 'page', name: 'Screens' },
  { id: 'sec', type: 'section', name: 'g', parent: 'sp' },
  { id: 'f', type: 'frame', name, parent: 'sec', ...at(0, 0, 1440, 900), ...extra },
];
const text = (id: string, parent: string, s: string): NodeSpec => ({ id, type: 'text', name: 'span', parent, characters: s });
const run = (specs: NodeSpec[]) => checkPrototype(buildDoc(['sp'], specs)).map((f) => `${f.item}: ${f.message}`);
const click = [{ trigger: { type: 'onClick' } }];

describe('checkPrototype', () => {
  it('is clean when every button has a click', () => {
    expect(run([...frame(), { id: 'b', type: 'frame', name: 'button.mdc-button', parent: 'f', interactions: click }, text('t', 'b', 'Go')])).toEqual([]);
  });

  it('reports a click that sits on a text or frame, not a button or link', () => {
    expect(run([...frame(), { id: 'd', type: 'frame', name: 'div.row', parent: 'f', interactions: click }, text('t', 'd', 'Open it')])).toEqual([
      '/home @ 1440: click on frame "Open it", not on a button or link',
    ]);
  });

  it('lets the backdrop of an overlay take a click', () => {
    expect(run([...frame(), { id: 'd', type: 'frame', name: 'div.cdk-overlay-backdrop.x', parent: 'f', interactions: click }])).toEqual([]);
  });

  it('reports a stay without outside:/same:, once per route and label with the viewports', () => {
    const mk = (id: string, stay: string): NodeSpec => ({ id, type: 'frame', name: 'button', parent: 'f', interactions: click, plugin_data: { stay } });
    const out = run([...frame(), mk('b1', 'later: opens a dialog'), mk('b2', 'outside: logs out'), mk('b3', 'same: reloads')]);
    expect(out).toEqual(['/home: "button" leads nowhere: opens a dialog (1440)']);
    const none = run([...frame(), { ...mk('b1', ''), plugin_data: { stay: '' } }]);
    expect(none[0]).toContain('leads nowhere: no reason given');
  });

  it('reports reachable buttons, links, fields, panel headers and summaries without a click, per viewport', () => {
    const tags = ['a', 'button', 'mat-form-field', 'mat-select', 'mat-expansion-panel-header', 'summary'];
    const specs: NodeSpec[] = [...frame(), ...tags.map((t, i) => ({ id: `n${i}`, type: 'frame', name: t, parent: 'f' }) as NodeSpec)];
    const out = run(specs);
    expect(out).toHaveLength(6);
    expect(out[0]).toBe('/home: "a" has no click (1440)');
    // a toggle needs no click
    expect(run([...frame(), { id: 't', type: 'frame', name: 'mat-slide-toggle', parent: 'f' }])).toEqual([]);
    // a second viewport of the same route merges
    const both = buildDoc(['sp'], [...frame(), { id: 'f2', type: 'frame', name: '/home @ 390', parent: 'sec', ...at(0, 0, 390, 800) }, { id: 'b', type: 'frame', name: 'button', parent: 'f' }, { id: 'b2', type: 'frame', name: 'button', parent: 'f2' }]);
    expect(checkPrototype(both).map((f) => f.message)).toEqual(['"button" has no click (1440, 390)']);
  });

  it('skips hidden and disabled controls and the text label of a button', () => {
    const specs: NodeSpec[] = [
      ...frame(),
      { id: 'h', type: 'frame', name: 'button', parent: 'f', visible: false },
      { id: 'hc', type: 'frame', name: 'wrapper', parent: 'f', visible: false },
      { id: 'hb', type: 'frame', name: 'button', parent: 'hc' },
      { id: 'cmp', type: 'component', name: 'type=raised, disabled=true', parent: 'sp' },
      { id: 'd', type: 'instance', name: 'button', parent: 'f', component: 'cmp' },
    ];
    expect(run(specs)).toEqual([]);
  });

  it('a button needs one click even though it contains a form control; a field is one control', () => {
    const specs: NodeSpec[] = [
      ...frame(),
      { id: 'ff', type: 'frame', name: 'mat-form-field', parent: 'f', interactions: click },
      { id: 'sel', type: 'frame', name: 'mat-select', parent: 'ff' },
      { id: 'inp', type: 'frame', name: 'button', parent: 'ff' },
    ];
    expect(run(specs)).toEqual([]);
  });

  it('expects no clicks on a screen that moves on by itself', () => {
    expect(run([...frame('/load @ 1440', { interactions: [{ trigger: { type: 'afterDelay' } }] }), { id: 'b', type: 'frame', name: 'button', parent: 'f' }])).toEqual([]);
  });

  it('on an overlay screen only the top layer is reachable', () => {
    const specs: NodeSpec[] = [
      ...frame('/home + dialog @ 1440'),
      { id: 'under', type: 'frame', name: 'button', parent: 'f' },
      { id: 'over', type: 'frame', name: 'div.overlay', parent: 'f' },
      { id: 'ob', type: 'frame', name: 'button', parent: 'over' },
    ];
    const out = run(specs);
    expect(out).toEqual(['/home + dialog: "button" has no click (1440)']);
  });

  it('labels a layer by its visible text', () => {
    const out = run([...frame(), { id: 'b', type: 'frame', name: 'button', parent: 'f' }, text('t1', 'b', ' Save '), { ...text('t2', 'b', 'hidden'), visible: false }, text('t3', 'b', 'now')]);
    expect(out).toEqual(['/home: "Save now" has no click (1440)']);
  });

  it('is empty without a Screens page', () => {
    expect(checkPrototype(buildDoc(['p'], [{ id: 'p', type: 'page', name: 'Other' }]))).toEqual([]);
  });
});
