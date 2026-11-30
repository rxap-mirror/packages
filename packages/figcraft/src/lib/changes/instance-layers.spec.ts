import { detectChanges } from './detect';
import { INSTANCE_LAYERS_KEY, stampInstanceLayers } from './instance-layers';
import { markGenerated } from './mark';
import { stampManifests } from './manifest';

// A frame with an instance of a kit button. The label inside the instance is an override: a layer with `source`, which
// inherits the plugin data of the kit component, so it cannot carry a marker of its own.
const doc = (): any => ({
  pages: ['p'],
  nodes: {
    p: { id: 'p', type: 'page', name: 'Views', children: ['f'] },
    f: { id: 'f', type: 'frame', name: 'form', parent: 'p', children: ['t', 'b1', 'b2'], width: 300, height: 100 },
    t: { id: 't', type: 'text', name: 'title', parent: 'f', characters: 'Hello' },
    b1: { id: 'b1', type: 'instance', name: 'Button', parent: 'f', component: 'k', width: 80, height: 32, children: ['l1'] },
    l1: { id: 'l1', type: 'text', name: 'label', parent: 'b1', source: 'kl', characters: 'Save', width: 30, height: 20 },
    b2: { id: 'b2', type: 'instance', name: 'Button', parent: 'f', component: 'k', width: 80, height: 32, children: ['l2'] },
    l2: { id: 'l2', type: 'text', name: 'label', parent: 'b2', source: 'kl', characters: 'Cancel', width: 40, height: 20 },
  },
});
const stamped = () => {
  const d = doc();
  markGenerated(d.nodes, { ids: ['f', 't'] });
  stampInstanceLayers(d.nodes, ['f']);
  stampManifests(d.nodes, ['p', 'f']);
  return d;
};

describe('instance layers', () => {
  it('stores a hash for the instances and the layers inside them on their generated container, by position (ids change on a rebuild)', () => {
    const d = stamped();
    const stored = JSON.parse(d.nodes.f.plugin_data[INSTANCE_LAYERS_KEY]);
    expect(Object.keys(stored).sort()).toEqual(['1', '1.0', '2', '2.0']);
    expect(Object.values(stored).every((h) => typeof h === 'string' && (h as string).length === 8)).toBe(true);
    expect(d.nodes.b1.plugin_data).toBeUndefined();
    expect(JSON.stringify(stored)).not.toContain('l1');
  });

  it('stores nothing on a container without instances', () => {
    const d = stamped();
    expect(d.nodes.t.plugin_data?.[INSTANCE_LAYERS_KEY]).toBeUndefined();
  });

  it('finds nothing in a file that was not edited', () => {
    expect(detectChanges(stamped())).toEqual([]);
  });

  it('reports a changed label inside an instance, on the layer, with the page', () => {
    const d = stamped();
    d.nodes.l2.characters = 'Abort';
    const changes = detectChanges(d);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ nodeId: 'l2', name: 'label', page: 'Views', property: '*', newValue: expect.objectContaining({ characters: 'Abort' }) });
  });

  it('reports an edit of the instance itself (size, visibility)', () => {
    const d = stamped();
    d.nodes.b1.visible = false;
    expect(detectChanges(d).map((c) => c.nodeId)).toEqual(['b1']);
  });

  it('does not report instance layers of a container whose children changed (the deleted or added layer is reported instead)', () => {
    const d = stamped();
    d.nodes.f.children = ['t', 'b2']; // the first button was deleted: positions shift
    d.nodes.b1.parent = undefined;
    const changes = detectChanges(d);
    expect(changes.map((c) => c.property)).toEqual(['deleted']);
  });
});
