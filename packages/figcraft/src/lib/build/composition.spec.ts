import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ComposeSets } from '../capture/jobs';
import { buildComposition, COMPOSITION_DOC, writeCompact, writeCompositionFile } from './composition';
import { hasZipTools, pack } from '../io/zip';
import type { BuildProject, ComposedSet } from './types';

/** The sets of the real kit's composition.json (angular/components, branch claude/figcraft-composable-kit) and its compose.json. */
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__/composition/composition.golden.json'), 'utf8'));
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '__fixtures__/composition/compose.json'), 'utf8')).sets as ComposeSets;
/** the golden but for the `_doc` text, which names this package (a documented deviation) */
const expected = { ...golden, _doc: COMPOSITION_DOC };
const material: BuildProject = { name: 'material', root: 'src/material', packageName: '@angular/material' };

type GoldenSet = { component: string; id: number; type: string; import: string; variants: Record<string, { options: string[] }>; text: Record<string, { default: unknown }> };

/** What the build knows after it drew the sets: the `composed` map, the document and the manifest of the published library. */
function inputsFrom() {
  const composed = new Map<string, ComposedSet>();
  const nodes: Record<string, any> = {};
  let next = 100000;
  for (const [key, g] of Object.entries(golden.sets as Record<string, GoldenSet>)) {
    const s = spec[key];
    composed.set(key, {
      project: material,
      className: s['class'] as string,
      name: g.component,
      prismKey: `material/compose/${key}`,
      mainRef: 'r',
      variants: Object.fromEntries(Object.entries(g.variants).map(([n, v]) => [n, v.options])),
      text: Object.keys(g.text),
      boolean: Object.keys(s.boolean ?? {}),
      slot: Object.keys(s.slots ?? {}),
      entrySections: [g.import.replace('@angular/material/', '')],
    });
    // text defaults: kept as property defaults of the (first) variant, or - for mat-card - only as the text of the layer
    const viaProps = key !== 'mat-card';
    const props = viaProps ? Object.fromEntries(Object.entries(g.text).map(([n, t]) => [n, { default: t.default }])) : {};
    const texts = viaProps ? [] : Object.entries(g.text).map(([n, t]) => ({ id: String(next++), type: 'text', name: n, characters: t.default }));
    for (const t of texts) nodes[t.id] = t;
    const variant = { id: String(next++), type: 'component', name: 'v', props, children: texts.map((t) => t.id) };
    if (g.type === 'componentSet') {
      nodes[variant.id] = variant;
      nodes[String(g.id)] = { id: g.id, type: 'componentSet', name: g.component, plugin_data: { prismKey: `material/compose/${key}` }, children: [variant.id] };
    } else nodes[String(g.id)] = { ...variant, id: g.id, name: g.component, plugin_data: { prismKey: `material/compose/${key}` } };
  }
  return { composed, doc: { nodes }, manifest: golden.library as { id: string; version: number } };
}

describe('buildComposition', () => {
  it('has the shape of the kit branch composition.json: library, then per selector component, id, type, class, import, root, variants, text, boolean, slots, templates', () => {
    const { composed, doc, manifest } = inputsFrom();
    const out = buildComposition({ spec, composed, doc, manifest, libraryName: 'angular-components' });
    expect(out).toEqual(expected);
    // the key order of the file people read
    expect(Object.keys(out)).toEqual(['_doc', 'library', 'sets']);
    expect(Object.keys(out.sets['button[matButton]'])).toEqual(['component', 'id', 'type', 'class', 'import', 'root', 'variants', 'text', 'boolean', 'slots', 'templates']);
    expect(Object.keys(out.sets['button[matButton]'].variants['appearance'])).toEqual(['default', 'options', 'match']);
  });

  it('omits the sets that were not drawn, names `root` after the key unless given, marks a set that needs an opened surface', () => {
    const { composed, doc, manifest } = inputsFrom();
    composed.delete('mat-card');
    const out = buildComposition({ spec: { ...spec, 'mat-menu': { ...spec['mat-menu'], open: true } }, composed, doc, manifest, libraryName: 'angular-components' });
    expect(Object.keys(out.sets)).toEqual(['button[matButton]', 'mat-icon', 'mat-menu']);
    expect(out.sets['mat-icon'].root).toBe('mat-icon');
    expect(out.sets['mat-menu'].open).toBe(true);
  });

  it('adds the placeholder properties after the text ones', () => {
    const { composed, doc, manifest } = inputsFrom();
    const out = buildComposition({ spec: { 'mat-icon': { ...spec['mat-icon'], placeholder: { hint: ':scope > .hint' } } }, composed, doc, manifest, libraryName: 'angular-components' });
    expect(Object.keys(out.sets['mat-icon'])).toEqual(['component', 'id', 'type', 'class', 'import', 'root', 'variants', 'text', 'placeholder', 'boolean', 'slots', 'templates']);
    expect(out.sets['mat-icon'].placeholder.hint.selector).toBe(':scope > .hint');
  });
});

describe('writeCompact', () => {
  it('writes short lists of plain values on one line, as prettier does', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-compact-'));
    try {
      const file = path.join(dir, 'c.json');
      writeCompact(file, { a: ['x', 'y', 1, true], b: [{ c: 1 }], long: Array.from({ length: 30 }, (_, i) => `value-number-${i}`) });
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('"a": ["x", "y", 1, true]');
      expect(text).toContain('"b": [\n    {\n      "c": 1\n    }\n  ]');
      expect(text.split('\n').filter((l) => l.includes('value-number')).length).toBe(30);
      expect(text.endsWith('}\n')).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

const describeIfZip = hasZipTools() ? describe : describe.skip;
describeIfZip('writeCompositionFile', () => {
  it('reads the document and the manifest of the built library and writes composition.json next to it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-composition-'));
    try {
      const { composed, doc, manifest } = inputsFrom();
      const src = path.join(dir, 'lib');
      fs.mkdirSync(path.join(src, 'library'), { recursive: true });
      fs.writeFileSync(path.join(src, 'document.json'), JSON.stringify(doc));
      fs.writeFileSync(path.join(src, 'library/manifest.json'), JSON.stringify(manifest));
      const file = path.join(dir, 'angular-components.figcraft');
      pack(src, file);
      const out = path.join(dir, 'angular-components.composition.json');
      const count = writeCompositionFile({ spec, composed, file, out, libraryName: 'angular-components' });
      expect(count).toBe(4);
      expect(JSON.parse(fs.readFileSync(out, 'utf8'))).toEqual(expected);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
