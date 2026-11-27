import { checkTiers, TierDoc } from './tiers';

const d = (name: string, mode: TierDoc['mode'], links: string[] = []): TierDoc => ({ name, mode, links });
const msgs = (docs: TierDoc[]) => checkTiers(docs).map((f) => `${f.check} ${f.item}: ${f.message}`);

describe('checkTiers', () => {
  it('is clean when dependencies point downward', () => {
    expect(msgs([d('kit', 'kit'), d('lib', 'library', ['kit']), d('app', 'application', ['lib', 'kit'])])).toEqual([]);
  });

  it('reports a library that links an application', () => {
    expect(msgs([d('kit', 'kit'), d('app', 'application', ['kit']), d('lib', 'library', ['app'])])).toEqual([
      'tiers lib: links "app" (application), which is above it: library -> application. Dependencies point downward (application > library > kit)',
    ]);
  });

  it('reports a kit that links anything and an application that links an application', () => {
    const out = msgs([d('kit', 'kit', ['lib']), d('lib', 'library'), d('a', 'application', ['b']), d('b', 'application')]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatch(/^tiers kit: links "lib" \(library\), which is above it/);
    expect(out[1]).toMatch(/^tiers a: links "b" \(application\), which is on the same tier/);
  });

  it('lets a library link another library but not itself or in a cycle', () => {
    expect(msgs([d('a', 'library', ['b']), d('b', 'library')])).toEqual([]);
    expect(msgs([d('a', 'library', ['a'])])).toEqual(['tiers a: links itself']);
    expect(msgs([d('a', 'library', ['b']), d('b', 'library', ['c']), d('c', 'library', ['a'])])).toEqual(['tiers a: link cycle a -> b -> c -> a']);
  });

  it('ignores links to files that are not design documents of the workspace (external kits)', () => {
    expect(msgs([d('app', 'application', ['angular-components'])])).toEqual([]);
  });
});
