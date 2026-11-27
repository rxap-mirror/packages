import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * What the pipeline needs of `figcraft-cli`: run a script of commands (`{ command, params }` steps) headless,
 * optionally against a file (`in`) and saving to another (`out`); the result is one object per step. A fake of
 * this interface is all a test needs.
 */
export interface FigcraftCli {
  run(script: unknown[], opts?: { in?: string; out?: string }): Promise<unknown[]> | unknown[];
}

export interface FigcraftCliOptions {
  /** the executable; default `figcraft-cli` from the PATH */
  bin?: string;
}

/**
 * The default `FigcraftCli`: `figcraft-cli run <script.json> [--in X] [--out Y]`. Its stdout is JSONL; a line
 * with `"ok":false` throws with the step's error, lines that are not JSON are ignored.
 */
export function createFigcraftCli(options: FigcraftCliOptions = {}): FigcraftCli {
  const bin = options.bin ?? 'figcraft-cli';
  return {
    run(script, opts = {}) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-cli-'));
      try {
        const file = path.join(dir, 'script.json');
        fs.writeFileSync(file, JSON.stringify(script));
        const args = ['run', file, ...(opts.in ? ['--in', opts.in] : []), ...(opts.out ? ['--out', opts.out] : [])];
        const stdout = execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
        const lines: unknown[] = [];
        for (const raw of stdout.split('\n')) {
          const line = raw.trim();
          if (!line) continue;
          let parsed: any;
          try {
            parsed = JSON.parse(line);
          } catch {
            continue;
          }
          if (parsed && parsed.ok === false) throw new Error(`figcraft-cli: ${parsed.error ?? parsed.message ?? line}`);
          lines.push(parsed);
        }
        return lines;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
