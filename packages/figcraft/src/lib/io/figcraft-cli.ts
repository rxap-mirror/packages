// The seam to `figcraft-cli`, the headless FigCraft: build and verify hand it a list of commands (a script) and get one
// JSON result per step back. Everything above this file talks to the `FigcraftCli` interface, so the orchestration can be
// tested with a double that records the scripts instead of running the binary.
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A reference to the result of an earlier step of the same script (`as`), optionally to a field of it. */
export interface StepRef {
  $ref: string;
  field?: string;
}

/** A reference to a variable of the document, by name. */
export interface VarRef {
  $var: string;
}

export interface ScriptStep {
  command: string;
  // The parameters are the commands' JSON; refs ($ref / $var) may sit anywhere in them.
  params?: Record<string, unknown>;
  /** names the result of the step for later `$ref`s */
  as?: string;
}

/** One result line of `figcraft-cli run`. */
export interface StepResult {
  step: number;
  command?: string;
  ok: boolean;
  /** the `as` of the step */
  as?: string;
  /** `result.id` of the step */
  id?: string | number;
  result?: JsonValue;
  error?: string;
}

export interface RunOptions {
  /** the document the script starts from (`--in`); without it the script starts from an empty one */
  in?: string;
  /** where the resulting document is written (`--out`) */
  out?: string;
  /** names the script file and the error message */
  label?: string;
  /** kill the process after this many ms (default: the timeout of the cli) */
  timeoutMs?: number;
}

export interface FigcraftCli {
  run(script: ScriptStep[], opts?: RunOptions): Promise<StepResult[]> | StepResult[];
}

/** A script under construction: the steps, and a counter that names the results later steps refer to. */
export class Script {
  readonly steps: ScriptStep[] = [];
  private n = 0;

  constructor(readonly label: string) {}

  /** The next free name for a step result (`r1`, `r2`, ...). */
  ref(): string {
    return `r${++this.n}`;
  }

  /** Appends a step; returns the `$ref` to its result when the step is named. */
  add(command: string, params?: Record<string, unknown>, as?: string): StepRef | undefined {
    const step: ScriptStep = { command, params };
    if (as) step.as = as;
    this.steps.push(step);
    return as ? { $ref: as } : undefined;
  }

  static ref(name: string, field?: string): StepRef {
    return field === undefined ? { $ref: name } : { $ref: name, field };
  }

  static variable(name: string): VarRef {
    return { $var: name };
  }
}

/**
 * Parses the stdout of `figcraft-cli run`: one JSON line per step (other lines, like `wrote x.figcraft`, are
 * skipped). `as` of the step and the `id` of its result are added to each result.
 */
export function parseStepResults(script: ScriptStep[], stdout: string): StepResult[] {
  const out: StepResult[] = [];
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const r = parsed as StepResult;
    const step = typeof r.step === 'number' ? r.step : out.length;
    const body = r.result;
    const id = body && typeof body === 'object' && !Array.isArray(body) ? (body['id'] as string | number | undefined) : undefined;
    const as = script[step]?.as;
    out.push({ ...r, step, ...(as !== undefined && { as }), ...(id !== undefined && { id }) });
  }
  return out;
}

export interface FigcraftCliOptions {
  /** the executable (default `figcraft-cli`) */
  bin?: string;
  /** where the script files are written (default: a temporary folder) */
  scriptsDir?: string;
  /** leave the script files in `scriptsDir` (to replay a failing page) */
  keepScripts?: boolean;
  /** kill a figcraft-cli run that takes longer (default 10 minutes); a run that hangs would block the pipeline forever */
  timeoutMs?: number;
  /** called after every run with its duration, for progress and timing logs */
  onRun?: (run: { label: string; ms: number; steps: number }) => void;
}

export const DEFAULT_CLI_TIMEOUT_MS = 10 * 60 * 1000;

/** The oldest figcraft-cli the pipeline works with: numeric node ids, `--in-place`, and the fixes of the 0.18 library bugs. */
export const MIN_FIGCRAFT_CLI = '0.19.0';

/** The version `<bin> --version` prints (`figcraft-cli 0.19.0`); undefined when it cannot be run or says nothing parseable. */
export function figcraftCliVersion(bin = 'figcraft-cli'): string | undefined {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? /(\d+\.\d+\.\d+)/.exec(r.stdout)?.[1] : undefined;
}

const older = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

/** Throws a clear error when figcraft-cli is missing or older than `MIN_FIGCRAFT_CLI`. */
export function assertFigcraftCliVersion(bin = 'figcraft-cli'): string {
  const version = figcraftCliVersion(bin);
  if (!version) throw new Error(`figcraft-cli could not be run (\`${bin} --version\`); figcraft-cli >= ${MIN_FIGCRAFT_CLI} is required`);
  if (older(version, MIN_FIGCRAFT_CLI)) throw new Error(`figcraft-cli ${version} is too old; figcraft-cli >= ${MIN_FIGCRAFT_CLI} is required (numeric node ids, --in-place)`);
  return version;
}

/** Whether `figcraft-cli` can be run (component specs skip without it). */
export function hasFigcraftCli(bin = 'figcraft-cli'): boolean {
  return spawnSync(bin, ['--version'], { stdio: 'ignore' }).status === 0;
}

/** The real thing: `figcraft-cli run <script.json> [--in X] [--out Y]`, one JSON line per step on stdout. */
export function createFigcraftCli({
  bin = 'figcraft-cli',
  scriptsDir,
  keepScripts = false,
  timeoutMs = DEFAULT_CLI_TIMEOUT_MS,
  onRun,
}: FigcraftCliOptions = {}): FigcraftCli {
  let counter = 0;
  return {
    run(script, opts = {}) {
      const dir = scriptsDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-scripts-'));
      fs.mkdirSync(dir, { recursive: true });
      const label = opts.label ?? `script-${++counter}`;
      const file = path.join(dir, `${label}.json`);
      fs.writeFileSync(file, JSON.stringify(script));
      const args = ['run', file];
      if (opts.in) args.push('--in', opts.in);
      if (opts.out) args.push('--out', opts.out);
      // figcraft-cli >= 0.19 refuses to replace its input unless told to
      if (opts.in && opts.out && path.resolve(opts.in) === path.resolve(opts.out)) args.push('--in-place');
      const limit = opts.timeoutMs ?? timeoutMs;
      const started = Date.now();
      let stdout: string;
      try {
        stdout = execFileSync(bin, args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'], timeout: limit, killSignal: 'SIGKILL' });
      } catch (e) {
        const err = e as { stdout?: string | Buffer; stderr?: string | Buffer; message: string; code?: string };
        if (err.code === 'ETIMEDOUT') {
          throw new Error(`figcraft-cli run ${label} timed out after ${limit} ms (killed); a design file with a corrupt tree makes figcraft-cli loop`);
        }
        const failed = String(err.stdout ?? '')
          .split('\n')
          .filter((l) => l.includes('"ok":false'));
        throw new Error(`figcraft-cli run ${label} failed:\n${failed.join('\n') || String(err.stderr ?? '') || err.message}`);
      } finally {
        if (!keepScripts) {
          fs.rmSync(file, { force: true });
          if (!scriptsDir) fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      onRun?.({ label, ms: Date.now() - started, steps: script.length });
      return parseStepResults(script, stdout);
    },
  };
}

export const defaultFigcraftCli: FigcraftCli = createFigcraftCli();

const FONTS_PROBE: ScriptStep[] = [{ command: 'text.fonts', params: {} }];

const familiesOf = (results: StepResult[]): Set<string> => {
  const list = results[0]?.result;
  return new Set(Array.isArray(list) ? list.filter((f): f is string => typeof f === 'string') : []);
};

/** The font families FigCraft can lay text out with on this machine (installed, or built in): `text.fonts`. */
export function probeFonts(cli: FigcraftCli): Set<string> {
  const results = cli.run(FONTS_PROBE, { label: 'fonts-probe' });
  if (results instanceof Promise) throw new Error('probeFonts needs a synchronous FigcraftCli; use probeFontsAsync');
  return familiesOf(results);
}

/** `probeFonts` for a cli that may answer asynchronously. */
export async function probeFontsAsync(cli: FigcraftCli): Promise<Set<string>> {
  return familiesOf(await cli.run(FONTS_PROBE, { label: 'fonts-probe' }));
}
