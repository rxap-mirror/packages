#!/usr/bin/env node
/**
 * A local npm registry (Verdaccio) with the CURRENT build of @rxap/figcraft and @rxap/plugin-figcraft, so another
 * workspace (the viewer, a worktree of any repository) can install and try them without publishing anything.
 *
 *   node tools/scripts/figcraft-registry.mjs <command> [--port=4875]
 *
 *   publish   build the two packages and their @rxap workspace dependencies, apply the release's dist transforms and
 *             publish them with a unique version (<version>.local.<run id>) under the dist-tag `figcraft-local`
 *   start     start Verdaccio in the background (pid file, log); the closure is served ONLY from here, every other
 *             package - the other @rxap ones included - is proxied to npmjs
 *   stop      stop it
 *   status    is it running, which versions are published
 *   env       print the .npmrc / .yarnrc.yml lines and the install commands for the consumer
 *   all       publish + start + env (the usual first call)
 *
 * State lives in tmp/figcraft-registry (storage, log, pid, published.json); the registry listens on localhost only
 * and runs as long as this machine session does. The consumer workspace may be anywhere (another git worktree
 * included): it only needs to reach http://localhost:<port>.
 */
import { execFileSync, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rewriteManifest } from './e2e-package-managers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ROOT_PACKAGES = ['@rxap/figcraft', '@rxap/plugin-figcraft'];
export const DIST_TAG = 'figcraft-local';

// ---------------------------------------------------------------------------
// pure helpers (tested in figcraft-registry.test.mjs)
// ---------------------------------------------------------------------------

/** The packages and every workspace package they reach through dependencies, peerDependencies, optionalDependencies. */
export function closureOf(roots, all) {
  const seen = new Map();
  const queue = [...roots];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    const pkg = all.get(name);
    if (!pkg) throw new Error(`${name} is not a package of this workspace`);
    seen.set(name, pkg);
    for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const dep of Object.keys(pkg.manifest[key] ?? {})) if (all.has(dep)) queue.push(dep);
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** a version that is unique per run and still matched by the original ^range */
export function localVersion(version, runId) {
  return version.includes('-') ? `${version}.local.${runId}` : `${version}-local.${runId}`;
}

/** Verdaccio configuration: the closure is local only; everything else, the other @rxap packages included, is proxied. */
export function registryConfig({ storage, names }) {
  const open = 'access: $all\n    publish: $all\n    unpublish: $all';
  return [
    `storage: ${storage}`,
    'auth:\n  htpasswd:\n    file: ./htpasswd',
    'uplinks:\n  npmjs:\n    url: https://registry.npmjs.org/\n    maxage: 60m',
    'packages:',
    ...names.map((n) => `  '${n}':\n    ${open}`),
    `  '@rxap/**':\n    ${open}\n    proxy: npmjs`,
    `  '**':\n    ${open}\n    proxy: npmjs`,
    'max_body_size: 500mb',
    'logs:\n  type: stdout\n  format: pretty\n  level: warn',
    '',
  ].join('\n');
}

/** What the consumer workspace needs: scope registry for npm/pnpm and yarn berry, and the install commands. */
export function consumerSnippets({ registry, tag }) {
  return {
    npmrc: `@rxap:registry=${registry}\n//${registry.replace(/^https?:\/\//, '')}/:_authToken=local-registry\n`,
    yarnrc: `npmScopes:\n  rxap:\n    npmRegistryServer: "${registry}"\n    npmAlwaysAuth: false\n    npmAuthToken: "local-registry"\nunsafeHttpWhitelist:\n  - localhost\n`,
    install: [
      `npm i -D @rxap/figcraft@${tag} @rxap/plugin-figcraft@${tag}`,
      `pnpm add -D @rxap/figcraft@${tag} @rxap/plugin-figcraft@${tag}`,
      `yarn add -D @rxap/figcraft@${tag} @rxap/plugin-figcraft@${tag}`,
    ].join('\n'),
  };
}

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const PORT = Number(arg('port') ?? process.env['FIGCRAFT_REGISTRY_PORT'] ?? 4875);
const REGISTRY = `http://localhost:${PORT}`;
const DIR = path.join(ROOT, 'tmp/figcraft-registry');
const PID_FILE = path.join(DIR, 'verdaccio.pid');
const LOG_FILE = path.join(DIR, 'verdaccio.log');
const PUBLISHED = path.join(DIR, 'published.json');

function workspacePackages() {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'package.json' && fs.existsSync(path.join(d, 'project.json'))) {
        const manifest = JSON.parse(fs.readFileSync(p, 'utf8'));
        const project = JSON.parse(fs.readFileSync(path.join(d, 'project.json'), 'utf8'));
        if (manifest.name && project.name) out.set(manifest.name, { name: manifest.name, project: project.name, root: path.relative(ROOT, d), manifest });
      }
    }
  };
  walk(path.join(ROOT, 'packages'));
  return out;
}

async function up() {
  try {
    return (await fetch(`${REGISTRY}/-/ping`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
}

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NX_TUI: 'false', NX_DAEMON: 'false' }, ...opts });

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

async function start() {
  if (await up()) return console.log(`already running on ${REGISTRY}`);
  const names = closureOf(ROOT_PACKAGES, workspacePackages()).map((p) => p.name);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'config.yml'), registryConfig({ storage: path.join(DIR, 'storage'), names }));
  const log = fs.openSync(LOG_FILE, 'a');
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/verdaccio/bin/verdaccio'), '--config', path.join(DIR, 'config.yml'), '--listen', `localhost:${PORT}`], {
    cwd: DIR,
    detached: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
  for (let i = 0; i < 80; i++) {
    if (await up()) return console.log(`Verdaccio running on ${REGISTRY} (pid ${child.pid}, log ${path.relative(ROOT, LOG_FILE)})`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Verdaccio did not start, see ${LOG_FILE}`);
}

function stop() {
  if (!fs.existsSync(PID_FILE)) return console.log('not running (no pid file)');
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8'));
  try {
    process.kill(pid, 'SIGTERM');
    console.log(`stopped pid ${pid}`);
  } catch {
    console.log(`pid ${pid} was already gone`);
  }
  fs.rmSync(PID_FILE, { force: true });
}

async function publish() {
  if (!(await up())) await start();
  const closure = closureOf(ROOT_PACKAGES, workspacePackages());
  const projects = closure.map((p) => p.project);
  console.log(`closure: ${closure.map((p) => p.name).join(', ')}`);
  sh('pnpm', ['nx', 'run-many', '-t', 'build', `--projects=${projects.join(',')}`, '--configuration=production', '--nxBail']);
  const { applyDistTransforms } = await import('./dist-transforms.mjs');
  applyDistTransforms({ projects, root: ROOT, run: (cmd) => execFileSync('sh', ['-c', cmd], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NX_TUI: 'false', NX_DAEMON: 'false' } }) });

  const runId = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const stage = path.join(DIR, 'publish');
  fs.rmSync(stage, { recursive: true, force: true });
  const manifests = new Map(closure.map((p) => [p.name, JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', p.root, 'package.json'), 'utf8'))]));
  const versions = new Map([...manifests.values()].map((m) => [m.name, localVersion(m.version, runId)]));
  for (const p of closure) {
    fs.cpSync(path.join(ROOT, 'dist', p.root), path.join(stage, p.root), { recursive: true, dereference: true });
    fs.writeFileSync(path.join(stage, p.root, 'package.json'), JSON.stringify(rewriteManifest(manifests.get(p.name), versions), null, 2) + '\n');
  }
  const npmrc = path.join(DIR, 'publish.npmrc');
  fs.writeFileSync(npmrc, `registry=${REGISTRY}/\n//localhost:${PORT}/:_authToken=local-registry\n`);
  const env = { ...process.env, npm_config_userconfig: npmrc, npm_config_registry: `${REGISTRY}/`, npm_config_cache: path.join(DIR, 'cache/npm-publish') };
  for (const p of closure) execFileSync('npm', ['publish', path.join(stage, p.root), '--tag', DIST_TAG, '--registry', `${REGISTRY}/`, '--access', 'public'], { cwd: ROOT, env, stdio: 'inherit' });
  fs.writeFileSync(PUBLISHED, JSON.stringify({ runId, registry: REGISTRY, tag: DIST_TAG, versions: Object.fromEntries(versions) }, null, 2) + '\n');
  console.log(`published (tag ${DIST_TAG}): ${[...versions].map(([n, v]) => `${n}@${v}`).join(', ')}`);
}

async function status() {
  console.log(`${REGISTRY}: ${(await up()) ? 'running' : 'not running'}`);
  if (fs.existsSync(PUBLISHED)) console.log(fs.readFileSync(PUBLISHED, 'utf8'));
}

function env() {
  const s = consumerSnippets({ registry: REGISTRY, tag: DIST_TAG });
  console.log(`# .npmrc of the consumer (npm, pnpm) - never commit it\n${s.npmrc}\n# .yarnrc.yml additions (yarn berry) - never commit them\n${s.yarnrc}\n# install\n${s.install}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2];
  const run = { start, stop, publish, status, env: async () => env(), all: async () => (await publish(), env()) }[cmd];
  if (!run) {
    console.error('usage: figcraft-registry.mjs <publish|start|stop|status|env|all> [--port=4875]');
    process.exit(1);
  }
  await run();
}
