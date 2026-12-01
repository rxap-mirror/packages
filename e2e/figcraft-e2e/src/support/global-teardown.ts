import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import { KEEP, RUN_DIR_ENV } from './paths';
import { stopRegistry } from './registry';

export default async function globalTeardown(): Promise<void> {
  stopRegistry((globalThis as { __FIGCRAFT_E2E_REGISTRY__?: ChildProcess }).__FIGCRAFT_E2E_REGISTRY__);
  const runDir = process.env[RUN_DIR_ENV];
  if (runDir && fs.existsSync(runDir)) {
    if (KEEP) console.log(`\n[figcraft-e2e] kept the workspaces in ${runDir}`);
    else fs.rmSync(runDir, { recursive: true, force: true });
  }
}
