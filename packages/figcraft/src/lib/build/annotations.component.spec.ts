// Component spec: the Migration annotation with the real figcraft-cli (the commands `annotation.addCategory` and
// `annotation.add`). Skipped, with a warning, without figcraft-cli or zip.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFigcraftCli, hasFigcraftCli, Script } from '../io/figcraft-cli';
import { hasZipTools } from '../io/zip';
import { annotateMigrations } from './annotations';
import { testContext } from './testing';
import type { PostProcessContext } from './types';

const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] annotations component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

describeIfTools('annotateMigrations (figcraft-cli)', () => {
  it('annotates the instance in the variant with the category Migration, creating the category', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-annot-cli-'));
    try {
      const cli = createFigcraftCli({ scriptsDir: path.join(dir, 'scripts') });
      const file = path.join(dir, 'a.figcraft');
      const s = new Script('doc');
      s.add('node.create', { type: 'component', x: 0, y: 0, width: 40, height: 20, name: 'A', select: false }, 'a');
      s.add('node.create', { type: 'component', x: 100, y: 0, width: 100, height: 50, name: 'variant=Default', select: false }, 'b');
      s.add('instance.create', { component: { $ref: 'a', field: 'id' }, parent: { $ref: 'b' }, x: 5, y: 5 }, 'i');
      const results = await cli.run(s.steps, { out: file, label: 'doc' });
      const variant = results[1].id as number;
      const instance = results[2].id as number;
      const bc = testContext({ options: { catalogs: { overrides: { defaults: {}, classes: {}, accept: [{ key: 'Card/0', category: 'override', why: 'restyled' }] } } } });
      const context: PostProcessContext = { bc, file, cli, pages: [], svgs: [], variantIds: new Map([['Card/0', variant]]) };
      await annotateMigrations.run(context);
      const q = await cli.run([{ command: 'annotation.list', params: { page: 'all' } }], { in: file, label: 'list' });
      const list = (q[0].result as { annotations: { id: number; label: string; category: { name: string } }[] }).annotations;
      expect(list.map((a) => [a.id, a.label, a.category.name])).toEqual([[instance, 'restyled', 'Migration']]);
      expect(bc.report.annotations).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
