// Scenario (c): figcraft-verify, figcraft-changes and the design-to-code guard of figcraft-build.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createLibraryWorkspace } from '../support/design';
import { describeWith } from '../support/env';
import { expectExit } from '../support/expect';
import { nodesOf, readDoc, rewriteDoc } from '../support/figfile';
import { Workspace } from '../support/workspace';

const DESIGN = 'libs/ui-core/src/ui-core.figcraft';

describeWith(['playwright', 'chromium', 'figcraftCli', 'zip', 'kit'], 'verify and changes', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createLibraryWorkspace('verify-changes');
    expectExit(await ws.nx('run', 'ui-core:figcraft-build', '--outputStyle=static'), 0, 'nx run ui-core:figcraft-build');
  });
  afterAll(() => ws?.remove());

  it('figcraft-verify runs, writes its report and exits 0 (no findings) or 2 (findings)', async () => {
    const res = await ws.nx('run', 'ui-core:figcraft-verify', '--outputStyle=static');
    expectExit(res, [0, 1], 'nx run ui-core:figcraft-verify');
    const m = /(\d+) finding\(s\); report: (\S+)/.exec(res.output);
    expect(m).not.toBeNull();
    const report = m?.[2] as string;
    expect(fs.existsSync(report.startsWith('/') ? report : ws.path(report))).toBe(true);
    expect(fs.existsSync(ws.path('tmp/figcraft-cache/verify'))).toBe(true);
    // Nx maps the executor's `success: false` to exit 1: findings and exit code agree
    expect(res.code === 0).toBe(Number(m?.[1]) === 0);
  });

  it('figcraft-changes exits 0 right after the build', async () => {
    const res = await ws.nx('run', 'ui-core:figcraft-changes', '--outputStyle=static');
    expectExit(res, 0, 'nx run ui-core:figcraft-changes');
    expect(res.output).toContain('No design changes');
  });

  it('the build marks the generated layers (fcGenerated)', () => {
    const marked = Object.values(readDoc(ws.path(DESIGN)).nodes).filter((n) => n.plugin_data?.['fcGenerated']);
    expect(marked.length).toBeGreaterThan(0);
  });

  it('rebuilding a clean file keeps every layer id and leaves a sound tree and no open change', async () => {
    const res = await ws.nx('run', 'ui-core:figcraft-build', '--outputStyle=static');
    expectExit(res, 0, 'nx run ui-core:figcraft-build (rebuild)');
    // figcraft-cli >= 0.19 writes the ids as numbers: a match by string would keep none of them
    const m = /ids kept from \S+: (\d+) layers \((\d+) new, (\d+) removed\)/.exec(res.output);
    expect(m).not.toBeNull();
    expect(Number(m?.[1])).toBeGreaterThan(0);
    expect([m?.[2], m?.[3]]).toEqual(['0', '0']);
    const info = spawnSync('figcraft-cli', ['info', ws.path(DESIGN)], { encoding: 'utf8' });
    expect(`${info.stdout}${info.stderr}`).not.toMatch(/another parent|not listed in parent/);
    expectExit(await ws.nx('run', 'ui-core:figcraft-changes', '--outputStyle=static'), 0, 'nx run ui-core:figcraft-changes (after rebuild)');
  });

  describe('a designer edits a generated layer', () => {
    let edited: string;
    beforeAll(() => {
      rewriteDoc(ws.path(DESIGN), (doc) => {
        const target = Object.values(doc.nodes).find((n) => n.plugin_data?.['fcGenerated'] && n.type === 'frame' && Array.isArray(n.fills) && n.fills.length > 0);
        if (!target) throw new Error('no generated frame with a fill in the design file');
        edited = String(target.name);
        target.fills = [{ type: 'solid', color: '#FF00FF', opacity: 1, visible: true }];
      });
    });

    it('figcraft-changes lists the layer and exits non-zero', async () => {
      const res = await ws.nx('run', 'ui-core:figcraft-changes', '--outputStyle=static');
      expect(res.code).not.toBe(0);
      expect(res.output).toContain(edited);
      expect(res.output).toMatch(/fills/);
    });

    it('figcraft-build aborts instead of overwriting the change', async () => {
      const before = fs.readFileSync(ws.path(DESIGN));
      const res = await ws.nx('run', 'ui-core:figcraft-build', '--outputStyle=static');
      expect(res.code).not.toBe(0);
      expect(res.output).toContain('design change');
      expect(res.output).toContain(edited);
      expect(fs.readFileSync(ws.path(DESIGN)).equals(before)).toBe(true);
    });

    it('figcraft-build --keepDesignChanges succeeds and keeps the change', async () => {
      const res = await ws.nx('run', 'ui-core:figcraft-build', '--keepDesignChanges', '--outputStyle=static');
      expectExit(res, 0, 'nx run ui-core:figcraft-build --keepDesignChanges');
      const doc = readDoc(ws.path(DESIGN));
      const kept = Object.values(doc.nodes).find((n) => n.name === edited && JSON.stringify(n.fills ?? []).includes('FF00FF'));
      expect(kept).toBeDefined();
      expect(nodesOf(doc, 'page').map((p) => p.name)).toEqual(['Overview', '@e2e/ui-core']);
      // the change is still open: a rebuild with --keepDesignChanges does not accept it
      const changes = await ws.nx('run', 'ui-core:figcraft-changes', '--outputStyle=static');
      expect(changes.code).not.toBe(0);
    });
  });
});
