import { checkInstances } from './instances';
import type { VerifyDoc } from './doc';

const doc = (): VerifyDoc => ({
  pages: ['p'],
  nodes: {
    p: { id: 'p', type: 'page', name: 'Patterns', children: ['v'] },
    v: { id: 'v', type: 'component', name: 'variant=Default, state=default', parent: 'p', children: ['w'] },
    w: { id: 'w', type: 'frame', name: 'ed-host', parent: 'v', children: ['h', 'i', 'f'] },
    // the host of ed-pdf drawn as layers: a copy
    h: { id: 'h', type: 'frame', name: 'ed-pdf', parent: 'w', children: [] },
    // the same host as an instance: fine
    i: { id: 'i', type: 'instance', name: 'ed-pdf', parent: 'w', component: 'x' },
    // a frame that only has a similar name
    f: { id: 'f', type: 'frame', name: 'div.ed-pdf', parent: 'w', children: [] },
  },
});

describe('checkInstances', () => {
  it('reports a frame named like the host of an own component, inside a variant, as layer-copy', () => {
    const findings = checkInstances(doc(), { selectors: ['ed-pdf'] });
    expect(findings).toEqual([{ check: 'instances', item: 'Patterns / ed-host / ed-pdf', message: expect.stringContaining('layer-copy') }]);
  });

  it('does not report the root host of a component itself (directly in its variant) or hosts when there are no own selectors', () => {
    const d = doc();
    d.nodes['h'].parent = 'v';
    d.nodes['v'].children = ['h'];
    expect(checkInstances(d, { selectors: ['ed-pdf'] })).toEqual([]);
    expect(checkInstances(doc(), { selectors: [] })).toEqual([]);
  });

  it('does not report the own host inside a variant of the component itself (its showcase draws it as layers: that is the set)', () => {
    const d = doc();
    d.nodes['v'].plugin_data = { prismKey: 'ui/EdPdfComponent/0' };
    expect(checkInstances(d, { selectors: ['ed-pdf'], selectorOf: { EdPdfComponent: 'ed-pdf' } })).toEqual([]);
    expect(checkInstances(d, { selectors: ['ed-pdf'], selectorOf: { Other: 'ed-other' } })).toHaveLength(1);
  });

  it('does not report the layers inside an instance (they are the main component\'s own)', () => {
    const d = doc();
    d.nodes['i'].children = ['s'];
    d.nodes['s'] = { id: 's', type: 'frame', name: 'ed-pdf', parent: 'i', source: 'x', children: [] } as never;
    expect(checkInstances(d, { selectors: ['ed-pdf'] }).map((f) => f.item)).toEqual(['Patterns / ed-host / ed-pdf']);
  });

  it('reports what the build could not instance (layer-copy) and what fits no variant (instance-mismatch)', () => {
    const findings = checkInstances(doc(), { selectors: [], layerCopies: ['EdFoo: ed-bar (EdBar is not built yet)'], mismatches: ['EdFoo: ed-baz (0.50 of the structure of 0)'] });
    expect(findings.map((f) => [f.item, f.message.split(':')[0]])).toEqual([
      ['EdFoo: ed-bar (EdBar is not built yet)', 'layer-copy'],
      ['EdFoo: ed-baz (0.50 of the structure of 0)', 'instance-mismatch'],
    ]);
  });
});
