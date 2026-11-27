import * as path from 'node:path';
import type { CacheEntry } from './cache-types';
import {
  CaptureJob,
  buildJobs,
  cachePaths,
  captureBase,
  captureKey,
  captureMarker,
  captureUrl,
  composeVariant,
  mergePreviousIndex,
  sortCaptures,
} from './jobs';
import type { SourceInfo } from './source-index';

describe('captureKey', () => {
  it('is the variant, with the state or the opened surface appended', () => {
    expect(captureKey(2, undefined, false)).toBe('2');
    expect(captureKey(2, 1, false)).toBe('2-s1');
    expect(captureKey(0, 3, true)).toBe('0-open');
  });
});

describe('captureUrl / captureMarker', () => {
  it('builds the ng-prism capture URL', () => {
    expect(captureUrl('http://h:1/', 'ButtonComponent', 2)).toBe('http://h:1/?component=ButtonComponent&variant=2&capture=1');
    expect(captureUrl('http://h:1/', 'B', 0, 4)).toBe('http://h:1/?component=B&variant=0&state=4&capture=1');
  });

  it('appends extra parameters after capture=1, encoded', () => {
    expect(captureUrl('http://h/', 'B', 0, undefined, { fcStorage: '{"a":"b"}' })).toBe(
      'http://h/?component=B&variant=0&capture=1&fcStorage=%7B%22a%22%3A%22b%22%7D',
    );
  });

  it('marks the rendered demo wrap', () => {
    expect(captureMarker('B', 1)).toBe('.demo-wrap[data-prism-rendered="B:1"]');
    expect(captureMarker('B', 1, 2)).toBe('.demo-wrap[data-prism-rendered="B:1:2"]');
  });
});

describe('cachePaths / captureBase', () => {
  it('lays the cache out per project', () => {
    const p = cachePaths('/w', 'tmp/cache', 'ui');
    expect(p).toEqual({
      cacheRoot: path.join('/w', 'tmp/cache'),
      outDir: path.join('/w', 'tmp/cache', 'ui'),
      indexFile: path.join('/w', 'tmp/cache', 'ui', 'index.json'),
      referencesFile: path.join('/w', 'tmp/cache', 'ui', 'references.json'),
      screensFile: path.join('/w', 'tmp/cache', 'ui', 'screens.json'),
      tokensFile: path.join('/w', 'tmp/cache', 'tokens.ui.json'),
      imagesDir: path.join('/w', 'tmp/cache', 'images'),
    });
    expect(captureBase(p.outDir, 'Btn', '0-s1')).toBe(path.join(p.outDir, 'Btn', '0-s1'));
  });

  it('keeps an absolute cache dir', () => {
    expect(cachePaths('/w', '/abs/cache', 'ui').cacheRoot).toBe('/abs/cache');
  });
});

describe('composeVariant', () => {
  it('parses `compose <set>: a=b, c=d`', () => {
    expect(composeVariant('compose mat-card: appearance=raised, x=1')).toEqual({
      set: 'mat-card',
      name: 'appearance=raised, x=1',
      props: { appearance: 'raised', x: '1' },
    });
  });
  it('is null for other names', () => {
    expect(composeVariant('Primary')).toBeNull();
    expect(composeVariant(null)).toBeNull();
  });
});

const sources: Record<string, SourceInfo> = {
  A: {
    className: 'A',
    source: 'p/a.ts',
    sections: ['s'],
    kind: 'component',
    selector: 'ui-a',
    description: 'desc',
    variants: [
      { name: 'v0', description: 'd0', template: null, inputs: { x: 1 }, content: null },
      { name: 'v1', description: null, template: '<ui-a big/>', inputs: null, content: null, edgeCase: true },
    ],
  },
  B: { className: 'B', source: 'p/b.ts', sections: [], kind: 'directive', selector: '[b]', variants: [] },
};
const manifest = {
  components: [
    {
      className: 'A',
      title: 'A title',
      parts: [{ className: 'AP', selector: 'ui-ap' }],
      states: [
        { name: 'hover', index: 0 },
        { name: 'focus', index: 1 },
      ],
      variants: [
        { index: 0, name: 'v0' },
        { index: 1, name: 'v1' },
      ],
    },
    { className: 'B', title: 'B', variants: [{ index: 0, name: 'b0' }] },
    { className: 'Foreign', title: 'F', variants: [{ index: 0, name: 'f' }] },
  ],
};

describe('buildJobs', () => {
  it('builds an entry per known class and a job per variant and state', () => {
    const { entries, jobs } = buildJobs(manifest, sources, { classes: {} });
    expect(entries.map((e) => e.className)).toEqual(['A', 'B']);
    expect(entries[0]).toMatchObject({
      title: 'A title',
      kind: 'component',
      selector: 'ui-a',
      source: 'p/a.ts',
      sections: ['s'],
      description: 'desc',
      parts: [{ className: 'AP', selector: 'ui-ap' }],
      states: ['hover', 'focus'],
      captures: [],
    });
    expect(entries[0].variants).toEqual([
      { index: 0, name: 'v0', description: 'd0', template: '<ui-a [x]="1"></ui-a>', inputs: { x: 1 } },
      { index: 1, name: 'v1', description: null, template: '<ui-a big/>', inputs: null, edgeCase: true },
    ]);
    expect(jobs.map((j) => [j.entry.className, j.variant, j.state])).toEqual([
      ['A', 0, undefined],
      ['A', 0, 0],
      ['A', 0, 1],
      ['A', 1, undefined],
      ['A', 1, 0],
      ['A', 1, 1],
      ['B', 0, undefined],
    ]);
  });

  it('adds the opened surface as an extra state and job', () => {
    const open = { action: 'click' as const, selector: 'button', variants: [1] };
    const { entries, jobs } = buildJobs(manifest, sources, { classes: { A: { open } } });
    expect(entries[0].states).toEqual(['hover', 'focus', 'open']);
    const opened = jobs.filter((j: CaptureJob) => j.open);
    expect(opened.map((j) => [j.variant, j.state])).toEqual([[1, 2]]);
  });

  it('keeps entries but makes no jobs for classes outside --only or marked skip', () => {
    const only = buildJobs(manifest, sources, { classes: {} }, new Set(['B']));
    expect(only.entries.map((e) => e.className)).toEqual(['A', 'B']);
    expect(only.jobs.map((j) => j.entry.className)).toEqual(['B']);
    const skipped = buildJobs(manifest, sources, { classes: { A: { skip: true } } });
    expect(skipped.jobs.map((j) => j.entry.className)).toEqual(['B']);
  });

  it('turns a compose variant into one job without the states', () => {
    const m = { components: [{ className: 'A', title: 'A', states: [{ name: 's', index: 0 }], variants: [{ index: 0, name: 'compose card: tone=a' }] }] };
    const sets = { card: { root: 'mat-card', open: false } };
    const { jobs } = buildJobs(m, sources, { classes: {} }, null, sets);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].compose).toEqual({ set: 'card', spec: sets.card, props: { tone: 'a' } });
    expect(() => buildJobs(m, sources, { classes: {} }, null, {})).toThrow('names no set');
  });
});

describe('mergePreviousIndex / sortCaptures', () => {
  const entry = (className: string, captures: CacheEntry['captures']): CacheEntry =>
    ({ className, captures }) as CacheEntry;

  it('keeps the previous captures of classes that were not captured again', () => {
    const entries = [entry('A', [{ key: 'new', variant: 0, state: null }]), entry('B', [])];
    const previous = { entries: [entry('A', [{ key: 'old', variant: 0, state: null }]), entry('B', [{ key: 'b', variant: 0, state: null }])] };
    mergePreviousIndex(entries, previous, new Set(['A']));
    expect(entries[0].captures.map((c) => c.key)).toEqual(['new']);
    expect(entries[1].captures.map((c) => c.key)).toEqual(['b']);
  });

  it('does nothing without --only or a previous index', () => {
    const entries = [entry('B', [])];
    mergePreviousIndex(entries, { entries: [entry('B', [{ key: 'b', variant: 0, state: null }])] }, null);
    mergePreviousIndex(entries, undefined, new Set(['A']));
    expect(entries[0].captures).toEqual([]);
  });

  it('sorts by variant, then state (no state first)', () => {
    const e = entry('A', [
      { key: '1', variant: 1, state: null },
      { key: '0-s1', variant: 0, state: 1 },
      { key: '0', variant: 0, state: null },
      { key: '0-s0', variant: 0, state: 0 },
    ]);
    sortCaptures([e]);
    expect(e.captures.map((c) => c.key)).toEqual(['0', '0-s0', '0-s1', '1']);
  });
});
