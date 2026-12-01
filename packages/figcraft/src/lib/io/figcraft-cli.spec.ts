import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assertFigcraftCliVersion, createFigcraftCli, figcraftCliVersion, parseStepResults, probeFonts, probeFontsAsync, Script, type FigcraftCli, type ScriptStep } from './figcraft-cli';

describe('Script', () => {
  it('numbers refs and returns a $ref only for steps that are named', () => {
    const s = new Script('page-0');
    expect(s.ref()).toBe('r1');
    expect(s.ref()).toBe('r2');
    expect(s.add('page.add', { name: 'A' })).toBeUndefined();
    expect(s.add('node.create', { type: 'frame' }, 'r1')).toEqual({ $ref: 'r1' });
    expect(s.steps).toEqual([
      { command: 'page.add', params: { name: 'A' } },
      { command: 'node.create', params: { type: 'frame' }, as: 'r1' },
    ]);
  });

  it('builds references to a step result and to a variable', () => {
    expect(Script.ref('r3')).toEqual({ $ref: 'r3' });
    expect(Script.ref('r3', 'ids/0')).toEqual({ $ref: 'r3', field: 'ids/0' });
    expect(Script.variable('color/mat-sys-surface')).toEqual({ $var: 'color/mat-sys-surface' });
  });
});

describe('parseStepResults', () => {
  const script: ScriptStep[] = [
    { command: 'file.rename', params: { name: 'x' } },
    { command: 'page.add', params: { name: 'A' }, as: 'p' },
  ];

  it('skips lines that are not JSON and maps `as` to the id of the result', () => {
    const out = ['wrote x.figcraft', '{"command":"file.rename","ok":true,"result":{"ok":true},"step":0}', '{"command":"page.add","ok":true,"result":{"id":2},"step":1}', ''].join('\n');
    const results = parseStepResults(script, out);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ ok: true, step: 0, command: 'file.rename' });
    expect(results[1]).toMatchObject({ ok: true, step: 1, as: 'p', id: 2 });
  });
});

/** A stand-in for figcraft-cli: a shell script that prints what the test wants. */
function fakeBin(dir: string, body: string): string {
  const file = path.join(dir, 'fake-figcraft-cli');
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

describe('createFigcraftCli', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-cli-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('runs `run <script> --in --out`, writes the script and returns one result per step', () => {
    const argsFile = path.join(dir, 'args.txt');
    const bin = fakeBin(dir, `echo "$@" > ${argsFile}\ncat "$2" > ${path.join(dir, 'script-copy.json')}\necho '{"command":"page.add","ok":true,"result":{"id":7},"step":0}'`);
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts'), keepScripts: true });
    const results = cli.run([{ command: 'page.add', params: { name: 'A' }, as: 'r1' }], { in: 'a.figcraft', out: 'b.figcraft', label: 'page-1' }) as ReturnType<typeof parseStepResults>;
    expect(results).toEqual([expect.objectContaining({ ok: true, as: 'r1', id: 7 })]);
    const args = fs.readFileSync(argsFile, 'utf8').trim().split(' ');
    expect(args[0]).toBe('run');
    expect(args[1]).toBe(path.join(dir, 'scripts', 'page-1.json'));
    expect(args.slice(2)).toEqual(['--in', 'a.figcraft', '--out', 'b.figcraft']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'script-copy.json'), 'utf8'))).toEqual([{ command: 'page.add', params: { name: 'A' }, as: 'r1' }]);
    expect(fs.existsSync(path.join(dir, 'scripts', 'page-1.json'))).toBe(true);
  });

  it('passes --in-place when the result replaces the input (figcraft-cli >= 0.19 refuses otherwise)', () => {
    const argsFile = path.join(dir, 'args.txt');
    const bin = fakeBin(dir, `echo "$@" > ${argsFile}\necho '{"command":"x","ok":true,"result":{},"step":0}'`);
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts') });
    cli.run([{ command: 'x' }], { in: path.join(dir, 'a.figcraft'), out: path.join(dir, 'x', '..', 'a.figcraft') });
    expect(fs.readFileSync(argsFile, 'utf8').trim().split(' ').slice(2)).toEqual(['--in', path.join(dir, 'a.figcraft'), '--out', path.join(dir, 'x', '..', 'a.figcraft'), '--in-place']);
    cli.run([{ command: 'x' }], { in: 'a.figcraft', out: 'b.figcraft' });
    expect(fs.readFileSync(argsFile, 'utf8')).not.toContain('--in-place');
  });

  it('removes the script file unless keepScripts is set', () => {
    const bin = fakeBin(dir, `echo '{"command":"x","ok":true,"result":{},"step":0}'`);
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts') });
    cli.run([{ command: 'x' }], { label: 'gone' });
    expect(fs.existsSync(path.join(dir, 'scripts', 'gone.json'))).toBe(false);
  });

  it('throws with every failed step line when the process fails', () => {
    const bin = fakeBin(dir, `echo '{"command":"node.set","ok":false,"error":"no such node","step":3}'\nexit 1`);
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts') });
    expect(() => cli.run([{ command: 'node.set' }], { label: 'bad' })).toThrow(/figcraft-cli run bad failed:\n[\s\S]*"ok":false[\s\S]*no such node/);
  });

  it('kills a hanging figcraft-cli after the timeout and says which script it was', () => {
    const bin = fakeBin(dir, 'sleep 30');
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts'), timeoutMs: 300 });
    const started = Date.now();
    expect(() => cli.run([{ command: 'x' }], { label: 'stuck' })).toThrow(/figcraft-cli run stuck timed out after 300 ms/);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('lets one run override the timeout', () => {
    const bin = fakeBin(dir, 'sleep 30');
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts'), timeoutMs: 60000 });
    expect(() => cli.run([{ command: 'x' }], { label: 'slow', timeoutMs: 200 })).toThrow(/timed out after 200 ms/);
  });

  it('reports the duration of every run', () => {
    const bin = fakeBin(dir, `echo '{"command":"x","ok":true,"result":{},"step":0}'`);
    const seen: { label: string; ms: number; steps: number }[] = [];
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts'), onRun: (r) => seen.push(r) });
    cli.run([{ command: 'x' }], { label: 'timed' });
    expect(seen).toEqual([{ label: 'timed', ms: expect.any(Number), steps: 1 }]);
  });

  it('falls back to stderr when there is no failed step line', () => {
    const bin = fakeBin(dir, `echo boom >&2\nexit 2`);
    const cli = createFigcraftCli({ bin, scriptsDir: path.join(dir, 'scripts') });
    expect(() => cli.run([{ command: 'x' }])).toThrow(/boom/);
  });
});

describe('probeFonts', () => {
  it('asks text.fonts once and returns the families as a set', () => {
    const calls: ScriptStep[][] = [];
    const cli: FigcraftCli = {
      run(script) {
        calls.push(script);
        return [{ ok: true, step: 0, command: 'text.fonts', result: ['Roboto', 'Inter'] }];
      },
    };
    const fonts = probeFonts(cli);
    expect(calls).toEqual([[{ command: 'text.fonts', params: {} }]]);
    expect([...fonts].sort()).toEqual(['Inter', 'Roboto']);
  });

  it('is empty when the result is not a list', () => {
    const cli: FigcraftCli = { run: () => [{ ok: true, step: 0, command: 'text.fonts', result: {} }] };
    expect(probeFonts(cli).size).toBe(0);
  });
});

describe('probeFontsAsync', () => {
  it('works with a cli that answers asynchronously', async () => {
    const cli: FigcraftCli = { run: async () => [{ ok: true, step: 0, command: 'text.fonts', result: ['Inter'] }] };
    expect([...(await probeFontsAsync(cli))]).toEqual(['Inter']);
  });
});

describe('figcraft-cli version', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-ver-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = (out: string) => fakeBin(dir, `echo '${out}'`);

  it('reads the version `figcraft-cli --version` prints', () => {
    expect(figcraftCliVersion(bin('figcraft-cli 0.19.2'))).toBe('0.19.2');
    expect(figcraftCliVersion(bin('nothing useful'))).toBeUndefined();
    expect(figcraftCliVersion(path.join(dir, 'missing'))).toBeUndefined();
  });

  it('accepts 0.19.0 and newer', () => {
    expect(() => assertFigcraftCliVersion(bin('figcraft-cli 0.19.0'))).not.toThrow();
    expect(() => assertFigcraftCliVersion(bin('figcraft-cli 0.20.1'))).not.toThrow();
    expect(() => assertFigcraftCliVersion(bin('figcraft-cli 1.0.0'))).not.toThrow();
  });

  it('refuses an older one, and one that cannot be run, with the version needed', () => {
    expect(() => assertFigcraftCliVersion(bin('figcraft-cli 0.18.1'))).toThrow(/0\.18\.1[\s\S]*0\.19\.0/);
    expect(() => assertFigcraftCliVersion(path.join(dir, 'missing'))).toThrow(/figcraft-cli[\s\S]*0\.19\.0/);
  });
});
