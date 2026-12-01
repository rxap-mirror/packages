// Component spec: `runUpdateTest` on a tiny kit with the real figcraft-cli (build the kit, link a consumer, rebuild and
// change the kit, accept the update, check the consumer). Skipped, with a warning, without figcraft-cli or zip.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasFigcraftCli } from '../io/figcraft-cli';
import { hasZipTools } from '../io/zip';
import { writeTinyKit } from './kit-fixture.test-support';
import { runUpdateTest } from './update-test';

const fixture = path.join(__dirname, '__fixtures__/kit-foundations');
const missing = [!hasFigcraftCli() && 'figcraft-cli', !hasZipTools() && 'zip/unzip'].filter(Boolean);
if (missing.length) console.warn(`[figcraft] update-test component spec skipped: ${missing.join(', ')} not available`);
const describeIfTools = missing.length ? describe.skip : describe;

describeIfTools('runUpdateTest (figcraft-cli)', () => {
  it('passes every check on a kit whose rebuild keeps the ids, and leaves the kit of the project alone', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-update-test-'));
    try {
      const options = writeTinyKit(dir, path.join(fixture, 'theme.json'));
      const lines: string[] = [];
      const result = await runUpdateTest({
        workspaceRoot: dir,
        config: options.config,
        sample: ['MatDivider'],
        changed: { variant: 'material/MatDivider/2', text: 'Divider (changed)' },
        composable: null,
        buildOptions: { compose: options.compose, forge: options.forge },
        log: (m) => lines.push(m),
      });
      expect(result.failures).toEqual([]);
      expect(result.exitCode).toBe(0);
      expect(lines.filter((l) => l.startsWith('ok')).length).toBeGreaterThanOrEqual(12);
      expect(lines.join('\n')).toContain('all checks passed');
      // the design file and the composition of the project were not written
      expect(fs.existsSync(path.join(dir, 'out/kit.figcraft'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'out/kit.composition.json'))).toBe(false);
      expect(fs.existsSync(path.join(result.dir, 'composition.json'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 240000);

  it('needs the capture of the kit', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-update-test-'));
    try {
      const options = writeTinyKit(dir, path.join(fixture, 'theme.json'));
      fs.rmSync(path.join(dir, 'tmp'), { recursive: true });
      await expect(runUpdateTest({ workspaceRoot: dir, config: options.config })).rejects.toThrow(/needs the capture of the kit/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
