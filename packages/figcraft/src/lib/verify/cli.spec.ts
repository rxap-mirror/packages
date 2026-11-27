import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createFigcraftCli } from './cli';

describe('createFigcraftCli', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-cli-spec-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  /** A stand-in for figcraft-cli: records its arguments and the script it was given, prints `stdout`. */
  const fake = (stdout: string, exit = 0): string => {
    const bin = path.join(dir, 'fake-cli.sh');
    fs.writeFileSync(
      bin,
      `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args.txt"\ncp "$2" "${dir}/script.json"\ncat <<'EOF_OUT'\n${stdout}\nEOF_OUT\nexit ${exit}\n`,
      { mode: 0o755 },
    );
    return bin;
  };

  it('runs `figcraft-cli run <script> --in --out` and parses the JSONL lines', () => {
    const cli = createFigcraftCli({ bin: fake('{"ok":true,"n":1}\n\n{"ok":true,"n":2}\nnot json') });
    const out = cli.run([{ command: 'a' }], { in: '/x/in.figcraft', out: '/x/out.figcraft' });
    expect(out).toEqual([
      { ok: true, n: 1 },
      { ok: true, n: 2 },
    ]);
    const args = fs.readFileSync(path.join(dir, 'args.txt'), 'utf8').trim().split('\n');
    expect(args[0]).toBe('run');
    expect(args.slice(2)).toEqual(['--in', '/x/in.figcraft', '--out', '/x/out.figcraft']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'script.json'), 'utf8'))).toEqual([{ command: 'a' }]);
    expect(fs.existsSync(args[1])).toBe(false);
  });

  it('omits --in and --out when not given', () => {
    createFigcraftCli({ bin: fake('{"ok":true}') }).run([]);
    expect(fs.readFileSync(path.join(dir, 'args.txt'), 'utf8').trim().split('\n')).toHaveLength(2);
  });

  it('throws on an `"ok":false` line with the error of the step', () => {
    const cli = createFigcraftCli({ bin: fake('{"ok":true}\n{"ok":false,"error":"no such page"}') });
    expect(() => cli.run([])).toThrow(/no such page/);
    const bare = createFigcraftCli({ bin: fake('{"ok":false}') });
    expect(() => bare.run([])).toThrow(/figcraft-cli/);
  });

  it('throws when the process fails', () => {
    expect(() => createFigcraftCli({ bin: fake('', 3) }).run([])).toThrow();
    expect(() => createFigcraftCli({ bin: path.join(dir, 'missing') }).run([])).toThrow();
  });
});
