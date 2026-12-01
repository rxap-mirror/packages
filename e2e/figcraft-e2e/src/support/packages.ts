import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DIST_TAG, E2E_DIR, LOG_DIR, PORT, PUBLISHED_FILE, REGISTRY, REPO_ROOT, ROOT_PACKAGES } from './paths';
import { run, runOk } from './run';

export interface WorkspacePackage {
  /** the npm name */
  name: string;
  /** the Nx project name (project.json) */
  project: string;
  /** the project root, relative to the repository */
  root: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  manifest: Record<string, any>;
}

/** Every package of the repository: a package.json next to a project.json (maps the npm name to the Nx project). */
export function workspacePackages(dir = path.join(REPO_ROOT, 'packages')): Map<string, WorkspacePackage> {
  const out = new Map<string, WorkspacePackage>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'package.json' && fs.existsSync(path.join(d, 'project.json'))) {
        const manifest = JSON.parse(fs.readFileSync(p, 'utf8'));
        const project = JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8'));
        if (manifest.name && project.name) out.set(manifest.name, { name: manifest.name, project: project.name, root: path.relative(REPO_ROOT, d), manifest });
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * The publish closure: the packages under test plus every workspace package they reach through `dependencies` or
 * `peerDependencies`. Anything a consumer needs from the @rxap scope has to be in it (the registry never proxies
 * the scope), so a missing entry fails the install, not a later scenario.
 */
export function publishClosure(roots = ROOT_PACKAGES, all = workspacePackages()): WorkspacePackage[] {
  const seen = new Map<string, WorkspacePackage>();
  const queue = [...roots];
  while (queue.length) {
    const name = queue.pop() as string;
    if (seen.has(name)) continue;
    const pkg = all.get(name);
    if (!pkg) throw new Error(`${name} is not a package of this workspace (no package.json next to a project.json)`);
    seen.set(name, pkg);
    for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const dep of Object.keys(pkg.manifest[key] ?? {})) if (all.has(dep)) queue.push(dep);
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** a version that is unique per run and still matched by the original ^ranges */
export function e2eVersion(version: string, runId: string): string {
  return version.includes('-') ? `${version}.e2e.${runId}` : `${version}-e2e.${runId}`;
}

/** a dist manifest with its own version and every reference to a package of this run pinned to the run's version */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rewriteManifest(manifest: Record<string, any>, versions: Map<string, string>): Record<string, any> {
  const m = JSON.parse(JSON.stringify(manifest));
  m.version = versions.get(m.name) ?? m.version;
  for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
    for (const dep of Object.keys(m[key] ?? {})) if (versions.has(dep)) m[key][dep] = versions.get(dep);
  }
  return m;
}

export interface Published {
  runId: string;
  versions: Record<string, string>;
}

/**
 * Builds the closure (`nx run-many -t build`), applies the dist transforms of the release (tools/scripts/
 * dist-transforms.mjs: theme export, workspace marker, prism-strip, ng-prism guard) and publishes every package
 * with `npm publish --tag e2e` to the local registry.
 */
export async function buildAndPublish(packages: WorkspacePackage[], { skipBuild = false } = {}): Promise<Published> {
  const projects = packages.map((p) => p.project);
  const env = { ...process.env, NX_TUI: 'false', NX_DAEMON: 'false' };
  const nx = (args: string[], logName: string) => runOk('pnpm', ['nx', ...args], { cwd: REPO_ROOT, env, logFile: path.join(LOG_DIR, `${logName}.log`), timeoutMs: 30 * 60_000 });

  if (!skipBuild) await nx(['run-many', '-t', 'build', `--projects=${projects.join(',')}`, '--configuration=production', '--nxBail'], 'build');

  // the same transforms the release applies, in a child process: the script is an ES module
  const transforms = `import { execSync } from 'node:child_process';
import { applyDistTransforms } from './tools/scripts/dist-transforms.mjs';
applyDistTransforms({ projects: ${JSON.stringify(projects)}, run: (cmd) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, NX_TUI: 'false', NX_DAEMON: 'false' } }) });`;
  fs.mkdirSync(LOG_DIR, { recursive: true });
  try {
    execFileSync(process.execPath, ['--input-type=module', '-e', transforms], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(`the dist transforms failed:\n${String(err.stdout ?? '').slice(-2000)}\n${String(err.stderr ?? '').slice(-2000)}`);
  }

  const missing = packages.filter((p) => !fs.existsSync(path.join(REPO_ROOT, 'dist', p.root, 'package.json')));
  if (missing.length) throw new Error(`no dist package.json for: ${missing.map((p) => `${p.name} (dist/${p.root})`).join(', ')}`);

  // every run publishes its own versions, staged outside dist/: a version that existed before (on npmjs, in any
  // npm cache of the machine) can then never be served instead of this build
  const runId = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const stage = path.join(E2E_DIR, 'publish');
  fs.rmSync(stage, { recursive: true, force: true });
  const manifests = new Map(packages.map((p) => [p.name, JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'dist', p.root, 'package.json'), 'utf8'))]));
  const versions = new Map([...manifests.values()].map((m) => [m.name as string, e2eVersion(m.version, runId)]));
  for (const p of packages) {
    fs.cpSync(path.join(REPO_ROOT, 'dist', p.root), path.join(stage, p.root), { recursive: true, dereference: true });
    fs.writeFileSync(path.join(stage, p.root, 'package.json'), JSON.stringify(rewriteManifest(manifests.get(p.name), versions), null, 2) + '\n');
  }

  // a dummy token: Verdaccio allows anonymous publishes, npm refuses to publish without any token; the dedicated
  // userconfig keeps the real ~/.npmrc (and its npmjs token) out of the run
  const npmrc = path.join(E2E_DIR, 'publish.npmrc');
  fs.writeFileSync(npmrc, `registry=${REGISTRY}/\n//localhost:${PORT}/:_authToken=e2e-local-registry\n`);
  const publishEnv = { ...process.env, npm_config_userconfig: npmrc, npm_config_registry: `${REGISTRY}/`, npm_config_cache: path.join(E2E_DIR, 'cache/npm-publish') };
  // dependencies first would be nicer, but the registry accepts them in any order
  for (const p of packages) {
    const res = await run('npm', ['publish', path.join(stage, p.root), '--tag', DIST_TAG, '--registry', `${REGISTRY}/`, '--access', 'public'], {
      cwd: REPO_ROOT,
      env: publishEnv,
      logFile: path.join(LOG_DIR, 'publish', `${p.project}.log`),
    });
    if (res.code !== 0) throw new Error(`npm publish of ${p.name} failed (exit ${res.code}):\n${res.output.slice(-2000)}`);
  }

  const published: Published = { runId, versions: Object.fromEntries(versions) };
  fs.writeFileSync(PUBLISHED_FILE, JSON.stringify(published, null, 2) + '\n');
  return published;
}
