// Scenario (b): `nx run <lib>:figcraft-build` builds the libraries it depends on first, writes a .figcraft file
// and is a cache hit the second time; a changed library invalidates only itself and its dependents.
import * as fs from 'node:fs';
import { createLibraryWorkspace, taskLog } from '../support/design';
import { describeWith } from '../support/env';
import { expectExit } from '../support/expect';
import { nodesOf, readDoc } from '../support/figfile';
import { Workspace } from '../support/workspace';

const BUILD = 'ui-forms:figcraft-build';
const state = (log: ReturnType<typeof taskLog>, task: string) => log.find((t) => t.task === task);

describeWith(['playwright', 'chromium', 'figcraftCli', 'zip', 'kit'], 'library chain', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await createLibraryWorkspace('library-chain');
  });
  afterAll(() => ws?.remove());

  it('the task graph of ui-forms:figcraft-build starts with the dependency (--graph)', async () => {
    const res = await ws.nx('run', BUILD, '--graph=graph.json');
    expectExit(res, 0, 'nx run --graph');
    const deps = ws.json<{ tasks: { dependencies: Record<string, { id: string }[]> } }>('graph.json').tasks.dependencies;
    const of = (task: string) => deps[task].map((d) => d.id).sort();
    expect(of(BUILD)).toEqual(['ui-core:figcraft-build', 'ui-forms:figcraft-capture']);
    expect(of('ui-forms:figcraft-capture')).toEqual(['ui-forms:prism-build']);
    expect(of('ui-core:figcraft-build')).toEqual(['ui-core:figcraft-capture']);
    expect(of('ui-core:figcraft-capture')).toEqual(['ui-core:prism-build']);
    expect(of('ui-core:prism-build')).toEqual([]);
  });

  it('runs prism-build, capture and build of the dependency before the dependent and writes both design files', async () => {
    const res = await ws.nx('run', BUILD, '--outputStyle=static');
    expectExit(res, 0, 'nx run ui-forms:figcraft-build');
    const order = taskLog(res.output).map((t) => t.task);
    expect(order).toEqual(expect.arrayContaining(['ui-core:prism-build', 'ui-core:figcraft-capture', 'ui-core:figcraft-build', 'ui-forms:prism-build', 'ui-forms:figcraft-capture', BUILD]));
    // a task only starts when the ones it depends on are done
    const at = (t: string) => order.indexOf(t);
    expect(at('ui-core:prism-build')).toBeLessThan(at('ui-core:figcraft-capture'));
    expect(at('ui-core:figcraft-capture')).toBeLessThan(at('ui-core:figcraft-build'));
    expect(at('ui-core:figcraft-build')).toBeLessThan(at(BUILD));
    expect(at('ui-forms:figcraft-capture')).toBeLessThan(at(BUILD));

    // the capture of ui-forms went through the static styleguide
    const index = ws.json('tmp/figcraft-cache/ui-forms/index.json');
    expect(index.entries.map((e: { className: string }) => e.className)).toEqual(['FormCardComponent']);
    expect(index.entries[0]).toMatchObject({ selector: 'form-card', kind: 'component' });

    for (const [name, selector] of [['ui-core', 'core-button'], ['ui-forms', 'form-card']]) {
      const file = ws.path(`libs/${name}/src/${name}.figcraft`);
      expect(fs.statSync(file).size).toBeGreaterThan(10_000);
      const doc = readDoc(file);
      expect(nodesOf(doc, 'page').map((p) => p.name)).toEqual(['Overview', `@e2e/${name}`]);
      expect(nodesOf(doc, 'componentSet').map((s) => s.name)).toEqual([selector]);
    }
  });

  it('a second run reuses the styleguide builds and captures from the cache, but runs every build again', async () => {
    const res = await ws.nx('run', BUILD, '--outputStyle=static');
    expectExit(res, 0, 'nx run (second)');
    const log = taskLog(res.output);
    expect(log.length).toBeGreaterThanOrEqual(6);
    // a cached build would restore the old design file over whatever a designer changed since
    expect(log.filter((t) => t.task.endsWith(':figcraft-build') && t.cached)).toEqual([]);
    expect(log.filter((t) => !t.task.endsWith(':figcraft-build') && !t.cached)).toEqual([]);
    expect(res.output).toContain('[local cache]');
  });

  it('changing the dependent invalidates it, not its dependency', async () => {
    const file = 'libs/ui-forms/src/lib/form-card.component.ts';
    ws.write(file, ws.read(file).replace("label: 'Card'", "label: 'Card v2'"));
    const res = await ws.nx('run', BUILD, '--outputStyle=static');
    expectExit(res, 0, 'nx run (dependent changed)');
    const log = taskLog(res.output);
    expect(state(log, 'ui-core:figcraft-capture')?.cached).toBe(true);
    expect(state(log, 'ui-forms:figcraft-capture')?.cached).toBe(false);
    expect(state(log, BUILD)?.cached).toBe(false);
  });

  it('changing the dependency invalidates its own capture and build, not the styleguide', async () => {
    const file = 'libs/ui-core/src/lib/core-button.component.ts';
    ws.write(file, ws.read(file).replace("label: 'Save'", "label: 'Save v2'"));
    const res = await ws.nx('run', BUILD, '--outputStyle=static');
    expectExit(res, 0, 'nx run (dependency changed)');
    const log = taskLog(res.output);
    expect(state(log, 'ui-core:figcraft-capture')?.cached).toBe(false);
    expect(state(log, 'ui-core:figcraft-build')?.cached).toBe(false);
    // the styleguide itself did not change: prism-build stays cached
    expect(state(log, 'ui-core:prism-build')?.cached).toBe(true);
    expect(state(log, 'ui-forms:prism-build')?.cached).toBe(true);
  });

  it('changing the dependency invalidates the figcraft-build of its dependent', async () => {
    const file = 'libs/ui-core/src/lib/core-button.component.ts';
    ws.write(file, ws.read(file).replace("label: 'Save v2'", "label: 'Save v3'"));
    const res = await ws.nx('run', BUILD, '--outputStyle=static');
    expectExit(res, 0, 'nx run (dependency changed again)');
    const log = taskLog(res.output);
    expect(state(log, 'ui-core:figcraft-build')?.cached).toBe(false);
    expect(state(log, BUILD)?.cached).toBe(false);
  });

  it('a deleted design file is restored by the cache hit of figcraft-build', async () => {
    const file = ws.path('libs/ui-core/src/ui-core.figcraft');
    expectExit(await ws.nx('run', 'ui-core:figcraft-build', '--outputStyle=static'), 0, 'nx run ui-core:figcraft-build');
    fs.rmSync(file);
    const res = await ws.nx('run', 'ui-core:figcraft-build', '--outputStyle=static');
    expectExit(res, 0, 'nx run after deleting the design file');
    expect(fs.existsSync(file)).toBe(true);
  });

  it('figcraft-capture works with the overrides.json that init-library generated', async () => {
    expect(ws.exists('libs/ui-core/figcraft/overrides.json')).toBe(true);
    expectExit(await ws.nx('run', 'ui-core:figcraft-capture', '--skip-nx-cache', '--outputStyle=static'), 0, 'nx run ui-core:figcraft-capture');
  });
});
