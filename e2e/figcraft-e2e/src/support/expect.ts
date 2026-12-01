import type { RunResult } from './run';

/** Asserts the exit code and shows the command output when it differs (jest only shows the numbers). */
export function expectExit(res: RunResult, code: number | number[], what = 'command'): void {
  const codes = Array.isArray(code) ? code : [code];
  if (!codes.includes(res.code)) throw new Error(`${what}: expected exit ${codes.join(' or ')}, got ${res.code}\n${res.output.slice(-6000)}`);
}
