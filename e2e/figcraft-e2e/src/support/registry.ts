import { ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { E2E_DIR, LOG_DIR, PORT, REGISTRY, REGISTRY_PID_FILE, REPO_ROOT, SKIP_PUBLISH, STORAGE_DIR } from './paths';

export async function isRegistryUp(): Promise<boolean> {
  try {
    return (await fetch(`${REGISTRY}/-/ping`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

/**
 * Verdaccio with an isolated storage (tmp/figcraft-e2e/verdaccio). Every `@rxap/*` package is served ONLY from this
 * registry - never proxied to npmjs - so a consumer can not silently get the published version of a package: a
 * workspace dependency missing from the publish closure is a 404. Everything else is proxied to npmjs.
 */
export async function startRegistry(): Promise<ChildProcess> {
  if (await isRegistryUp()) throw new Error(`something already listens on ${REGISTRY}: stop it or set FIGCRAFT_E2E_PORT`);
  const dir = path.join(E2E_DIR, 'verdaccio');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(LOG_DIR, { recursive: true });
  // the packages are republished on every run: drop the old ones, keep the proxied npmjs packages (uplink cache)
  if (!SKIP_PUBLISH) fs.rmSync(path.join(STORAGE_DIR, '@rxap'), { recursive: true, force: true });
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  const open = 'access: $all\n    publish: $all\n    unpublish: $all';
  fs.writeFileSync(
    path.join(dir, 'config.yml'),
    [
      `storage: ${STORAGE_DIR}`,
      'auth:\n  htpasswd:\n    file: ./htpasswd',
      'uplinks:\n  npmjs:\n    url: https://registry.npmjs.org/\n    maxage: 60m',
      'packages:',
      `  '@rxap/**':\n    ${open}`,
      `  '**':\n    ${open}\n    proxy: npmjs`,
      'max_body_size: 500mb',
      'logs:\n  type: stdout\n  format: pretty\n  level: warn',
      '',
    ].join('\n'),
  );
  const log = fs.createWriteStream(path.join(LOG_DIR, 'verdaccio.log'));
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'node_modules/verdaccio/bin/verdaccio'), '--config', path.join(dir, 'config.yml'), '--listen', `localhost:${PORT}`], {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  fs.writeFileSync(REGISTRY_PID_FILE, String(child.pid));
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    if (await isRegistryUp()) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill('SIGTERM');
  throw new Error(`Verdaccio did not start, see ${path.join(LOG_DIR, 'verdaccio.log')}`);
}

export function stopRegistry(child?: ChildProcess): void {
  if (child && child.exitCode === null) child.kill('SIGTERM');
  if (fs.existsSync(REGISTRY_PID_FILE)) {
    const pid = Number(fs.readFileSync(REGISTRY_PID_FILE, 'utf8'));
    try {
      if (pid) process.kill(pid, 'SIGTERM');
    } catch {
      // already gone
    }
    fs.rmSync(REGISTRY_PID_FILE, { force: true });
  }
}
