import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout and stderr in arrival order */
  output: string;
}

export interface RunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** append the command and its output here */
  logFile?: string;
  /** text written to stdin */
  input?: string;
}

/** Runs a command; never rejects (a spawn error is exit code 127). */
export function run(cmd: string, args: string[], { cwd, env = process.env, timeoutMs = 10 * 60_000, logFile, input }: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let output = '';
    const child = spawn(cmd, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.end(input ?? '');
    child.stdout.on('data', (c) => {
      stdout += c;
      output += c;
    });
    child.stderr.on('data', (c) => {
      stderr += c;
      output += c;
    });
    const timer = setTimeout(() => {
      output += `\n# TIMEOUT after ${timeoutMs / 1000}s\n`;
      child.kill('SIGKILL');
    }, timeoutMs);
    const done = (code: number) => {
      clearTimeout(timer);
      if (logFile) {
        fs.mkdirSync(path.dirname(logFile), { recursive: true });
        fs.appendFileSync(logFile, `$ ${[cmd, ...args].join(' ')}\n# cwd: ${cwd}\n${output}\n# exit code: ${code}\n\n`);
      }
      resolve({ code, stdout, stderr, output });
    };
    child.on('error', (e) => {
      output += `\n# spawn error: ${e.message}\n`;
      done(127);
    });
    child.on('close', (code) => done(code ?? 1));
  });
}

/** Like `run`, but throws with the output when the exit code is not 0. */
export async function runOk(cmd: string, args: string[], options: RunOptions): Promise<RunResult> {
  const res = await run(cmd, args, options);
  if (res.code !== 0) throw new Error(`${[cmd, ...args].join(' ')} exited with ${res.code}\n${res.output.slice(-4000)}`);
  return res;
}
