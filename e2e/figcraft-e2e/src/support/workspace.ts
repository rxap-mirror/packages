import * as fs from 'node:fs';
import * as path from 'node:path';
import { consumerEnv } from './env';
import { DIST_TAG, KEEP, REPO_ROOT, ROOT_PACKAGES, RUN_DIR_ENV, TEMPLATE_ENV } from './paths';
import { publishClosure } from './packages';
import { run, runOk, RunOptions, RunResult } from './run';

const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** the Nx version of this repository: the consumer workspace is created with exactly it (cooldown-eligible) */
export const NX_VERSION: string = readJson(path.join(REPO_ROOT, 'node_modules/nx/package.json')).version;

/** The playwright version the plugin's `init` generator pins (PLAYWRIGHT_VERSION in generators/init/generator.ts). */
export function pinnedPlaywrightVersion(): string {
  const source = fs.readFileSync(path.join(REPO_ROOT, 'packages/plugin/figcraft/src/generators/init/generator.ts'), 'utf8');
  const version = /PLAYWRIGHT_VERSION\s*=\s*'([^']+)'/.exec(source)?.[1];
  if (!version) throw new Error('PLAYWRIGHT_VERSION not found in the init generator');
  return version;
}

/**
 * Supply-chain cooldown for the consumer: a dependency that a published package declares with a range (`^6.0.0`)
 * resolves to the NEWEST release on the registry, which may be younger than the cooldown. Every third-party
 * dependency of the publish closure that this repository pins in its own package.json is therefore pinned to that
 * version through npm `overrides`.
 */
export function cooldownOverrides(direct: Record<string, string> = {}): Record<string, string> {
  const root = readJson(path.join(REPO_ROOT, 'package.json'));
  const pinned: Record<string, string> = { ...root.devDependencies, ...root.dependencies };
  const out: Record<string, string> = {};
  for (const pkg of publishClosure()) {
    for (const key of ['dependencies', 'peerDependencies']) {
      for (const dep of Object.keys(pkg.manifest[key] ?? {})) {
        // a dependency the consumer declares itself is pinned there (an override on it is an npm EOVERRIDE)
        if (dep.startsWith('@rxap/') || !pinned[dep] || direct[dep]) continue;
        const exact = pinned[dep].replace(/^[\^~]/, '');
        if (/^\d+\.\d+\.\d+/.test(exact)) out[dep] = exact;
      }
    }
  }
  return out;
}

const copyTree = (from: string, to: string) => runOk('cp', ['-a', '--reflink=auto', from, to], { cwd: path.dirname(to) });

/**
 * The pristine consumer workspace every scenario starts from, created once per run (global-setup):
 * `create-nx-workspace --pm npm --preset apps`, the plugin and the core installed from the local registry
 * (`@e2e`), playwright at the version the plugin pins, a baseline git commit.
 */
export async function createTemplate(dir: string): Promise<{ playwright: boolean; log: string }> {
  const runDir = process.env[RUN_DIR_ENV] as string;
  const env = consumerEnv();
  const logFile = path.join(runDir, 'template.log');
  const opts: RunOptions = { cwd: dir, env, logFile, timeoutMs: 15 * 60_000 };
  fs.mkdirSync(dir, { recursive: true });

  // --workspaces=false: an integrated (project.json) workspace, the layout the rxap plugins target
  await runOk('npx', ['-y', `create-nx-workspace@${NX_VERSION}`, 'ws', '--pm', 'npm', '--preset', 'apps', '--workspaces=false', '--nxCloud', 'skip', '--aiAgents=none', '--no-interactive', '--skipGit'], opts);
  const ws = path.join(dir, 'ws');
  const wsOpts = { ...opts, cwd: ws };

  const pkgFile = path.join(ws, 'package.json');
  const pkg = readJson(pkgFile);
  pkg.overrides = { ...pkg.overrides, ...cooldownOverrides({ ...pkg.dependencies, ...pkg.devDependencies }) };
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');

  await runOk('npm', ['install', '--save-dev', ...ROOT_PACKAGES.map((p) => `${p}@${DIST_TAG}`)], wsOpts);
  // playwright separately: when it can not be installed the capture scenarios skip, the rest still runs
  const pw = await run('npm', ['install', '--save-dev', `playwright@${pinnedPlaywrightVersion()}`], wsOpts);

  fs.rmSync(path.join(ws, '.nx'), { recursive: true, force: true });
  const git = (...args: string[]) => runOk('git', args, wsOpts);
  await git('init', '-q', '-b', 'main');
  await git('add', '-A');
  await git('commit', '-q', '--no-verify', '-m', 'baseline');
  return { playwright: pw.code === 0 && fs.existsSync(path.join(ws, 'node_modules/playwright/package.json')), log: logFile };
}

let counter = 0;

export class Workspace {
  constructor(
    readonly dir: string,
    readonly name: string,
  ) {}

  private get opts(): RunOptions {
    // the Nx cache and workspace data of the scenario stay in the scenario: Nx would otherwise key them by a workspace id
    // that equal fixtures share, so a task of one scenario could be a cache hit on the outputs of another one
    const nxState = path.join(this.dir, '.nx');
    const env = consumerEnv({ NX_CACHE_DIRECTORY: path.join(nxState, 'cache'), NX_WORKSPACE_DATA_DIRECTORY: path.join(nxState, 'workspace-data') });
    return { cwd: this.dir, env, logFile: path.join(this.dir, '..', `${this.name}.log`), timeoutMs: 15 * 60_000 };
  }

  path(...parts: string[]): string {
    return path.join(this.dir, ...parts);
  }

  exists(rel: string): boolean {
    return fs.existsSync(this.path(rel));
  }

  read(rel: string): string {
    return fs.readFileSync(this.path(rel), 'utf8');
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json<T = any>(rel: string): T {
    return JSON.parse(this.read(rel)) as T;
  }

  write(rel: string, content: string | Buffer): void {
    fs.mkdirSync(path.dirname(this.path(rel)), { recursive: true });
    fs.writeFileSync(this.path(rel), content);
  }

  writeJson(rel: string, value: unknown): void {
    this.write(rel, JSON.stringify(value, null, 2) + '\n');
  }

  /** `npx nx <args>` in the workspace */
  nx(...args: string[]): Promise<RunResult> {
    return run('npx', ['--no-install', 'nx', ...args], this.opts);
  }

  /** `npx figcraft <args>` (the CLI of @rxap/figcraft) in `cwd` (default: the workspace) */
  figcraft(args: string[], cwd = this.dir): Promise<RunResult> {
    return run('npx', ['--no-install', 'figcraft', ...args], { ...this.opts, cwd });
  }

  npm(...args: string[]): Promise<RunResult> {
    return run('npm', args, this.opts);
  }

  git(...args: string[]): Promise<RunResult> {
    return run('git', args, this.opts);
  }

  /** commit everything, so a later `git diff` shows only what a command changed */
  async commit(message = 'wip'): Promise<void> {
    await runOk('git', ['add', '-A'], this.opts);
    await run('git', ['commit', '-q', '--no-verify', '--allow-empty', '-m', message], this.opts);
  }

  /** the output of `git status --porcelain` (empty when the working tree equals the last commit) */
  async dirty(): Promise<string> {
    await runOk('git', ['add', '-A'], this.opts);
    return (await runOk('git', ['status', '--porcelain'], this.opts)).stdout.trim();
  }

  remove(): void {
    if (!KEEP) fs.rmSync(path.dirname(this.dir), { recursive: true, force: true });
  }
}

/** A fresh Nx workspace: a copy of the template (its node_modules included), so every scenario starts clean. */
export async function createWorkspace(name: string): Promise<Workspace> {
  const template = process.env[TEMPLATE_ENV];
  const runDir = process.env[RUN_DIR_ENV];
  if (!template || !runDir) throw new Error('no template workspace: run the suite through global-setup');
  const home = path.join(runDir, 'scenarios', `${String(++counter).padStart(2, '0')}-${name}`);
  fs.mkdirSync(home, { recursive: true });
  await copyTree(path.join(template, 'ws'), path.join(home, 'ws'));
  return new Workspace(path.join(home, 'ws'), name);
}

/**
 * A plain directory WITHOUT Nx: `npm init`, `@rxap/figcraft@e2e` and playwright installed from the local registry.
 * This is the fork use case (a Bazel/pnpm repository that only uses the CLI).
 */
export async function createPlainProject(name: string): Promise<Workspace> {
  const runDir = process.env[RUN_DIR_ENV] as string;
  const home = path.join(runDir, 'scenarios', `${String(++counter).padStart(2, '0')}-${name}`);
  const dir = path.join(home, 'project');
  fs.mkdirSync(dir, { recursive: true });
  const ws = new Workspace(dir, name);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'plain-fork', version: '0.0.0', private: true, overrides: cooldownOverrides() }, null, 2));
  const res = await ws.npm('install', '--save-dev', `@rxap/figcraft@${DIST_TAG}`, `playwright@${pinnedPlaywrightVersion()}`);
  if (res.code !== 0) throw new Error(`npm install in the plain project failed\n${res.output.slice(-3000)}`);
  await ws.git('init', '-q', '-b', 'main');
  return ws;
}
