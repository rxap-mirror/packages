import { markGenerated } from './mark';
import { CHILDREN_KEY, childToken, diffManifest, MAX_MANIFEST_CHARS, readManifest, stampManifests } from './manifest';

const nodes = (): Record<string, any> => ({
  p: { id: 'p', type: 'page', name: 'Components', children: ['s'] },
  s: { id: 's', type: 'frame', name: 'section', parent: 'p', children: ['a', 'b', 'i'], width: 10 },
  a: { id: 'a', type: 'frame', name: 'a', parent: 's', children: [], width: 1 },
  b: { id: 'b', type: 'text', name: 'b', parent: 's', characters: 'hi' },
  i: { id: 'i', type: 'instance', name: 'icon', parent: 's', component: 'a', children: ['in'] },
  in: { id: 'in', type: 'frame', name: 'inside', parent: 'i', source: 'a' },
});
const stamped = () => {
  const n = nodes();
  markGenerated(n, { ids: ['s', 'a', 'b'] });
  stampManifests(n, ['p', 's', 'a', 'b']);
  return n;
};

describe('stampManifests', () => {
  it('stamps every given node that has a child list: the page, the container and an empty frame, not a text', () => {
    const n = stamped();
    expect(readManifest(n['p'])).toHaveLength(1);
    expect(readManifest(n['s'])).toHaveLength(3);
    expect(readManifest(n['a'])).toEqual([]);
    expect(n['b'].plugin_data[CHILDREN_KEY]).toBeUndefined();
  });

  it('lists a marked child by its marker and an unmarked one (an instance) by type and name', () => {
    const n = stamped();
    const [a, b, i] = readManifest(n['s']) ?? [];
    expect(a).toEqual({ hash: n['a'].plugin_data.fcGenerated.slice(0, 8), type: 'frame', name: 'a' });
    expect(b.name).toBe('b');
    expect(i).toEqual({ hash: childToken(n['i']), type: 'instance', name: 'icon' });
    expect(childToken(n['i'])).toMatch(/^~/);
    expect(childToken(n['i'])).toHaveLength(8);
  });

  it('is compact: one short entry per child', () => {
    const n = stamped();
    expect(n['s'].plugin_data[CHILDREN_KEY].length).toBeLessThan(120);
  });

  it('shortens names when the list is too long, and stores nothing when even the hashes do not fit', () => {
    const n: Record<string, any> = { p: { id: 'p', type: 'frame', name: 'p', children: [] } };
    for (let k = 0; k < 120; k++) {
      n[`c${k}`] = { id: `c${k}`, type: 'frame', name: `a quite long layer name number ${k} which goes on`, parent: 'p', children: [], plugin_data: { fcGenerated: `${String(k).padStart(8, '0')}00000000` } };
      n['p'].children.push(`c${k}`);
    }
    stampManifests(n, ['p']);
    const entries = readManifest(n['p']);
    expect(entries).toHaveLength(120);
    expect(entries?.[0].name.length).toBeLessThan(40);
    expect(n['p'].plugin_data[CHILDREN_KEY].length).toBeLessThanOrEqual(MAX_MANIFEST_CHARS);
    for (let k = 120; k < 2000; k++) {
      n[`c${k}`] = { id: `c${k}`, type: 'frame', name: 'x', parent: 'p', children: [], plugin_data: { fcGenerated: `${String(k).padStart(8, '0')}00000000` } };
      n['p'].children.push(`c${k}`);
    }
    stampManifests(n, ['p']);
    expect(readManifest(n['p'])).toBeUndefined();
  });
});

describe('diffManifest', () => {
  it('finds nothing in an untouched container, and nothing without a manifest', () => {
    const n = stamped();
    expect(diffManifest(n, n['s'])).toEqual({ deleted: [], added: [] });
    expect(diffManifest(nodes(), nodes()['s'])).toBeUndefined();
  });

  it('a deleted child is missing from the manifest list, an edited one is not (the marker keeps the build hash)', () => {
    const n = stamped();
    n['a'].width = 99;
    delete n['b'];
    n['s'].children = ['a', 'i'];
    const d = diffManifest(n, n['s']);
    expect(d?.deleted.map((e) => [e.type, e.name])).toEqual([['text', 'b']]);
    expect(d?.added).toEqual([]);
  });

  it('an unmarked child that is not in the manifest was added by hand, so is a copy of a generated one', () => {
    const n = stamped();
    n['h'] = { id: 'h', type: 'frame', name: 'by hand', parent: 's', children: [] };
    n['copy'] = { ...n['a'], id: 'copy', plugin_data: { ...n['a'].plugin_data } };
    n['s'].children = [...n['s'].children, 'h', 'copy'];
    expect(diffManifest(n, n['s'])?.added.map((x) => x.id)).toEqual(['h', 'copy']);
  });

  it('a renamed instance is a deleted and an added one (it has no marker, so it is known by type and name)', () => {
    const n = stamped();
    n['i'].name = 'renamed';
    const d = diffManifest(n, n['s']);
    expect(d?.deleted.map((e) => e.name)).toEqual(['icon']);
    expect(d?.added.map((x) => x.id)).toEqual(['i']);
  });

  it('a child that moved to another container is reported as deleted from the first', () => {
    const n = stamped();
    n['s'].children = ['b', 'i'];
    expect(diffManifest(n, n['s'])?.deleted.map((e) => e.name)).toEqual(['a']);
  });
});
