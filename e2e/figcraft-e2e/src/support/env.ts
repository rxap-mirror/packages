import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CAPS_ENV, REGISTRY, REPO_ROOT, RUN_DIR_ENV } from './paths';

/** What this machine can do; computed once by global-setup, read by the specs at load time. */
export interface Capabilities {
  /** `figcraft-cli` (the headless FigCraft) is on the PATH */
  figcraftCli: boolean;
  /** zip and unzip are installed (the .figcraft file is a zip) */
  zip: boolean;
  /** playwright was installed into the consumer workspace */
  playwright: boolean;
  /** a Chromium exists in the Playwright browser cache */
  chromium: boolean;
  /** the published ApplicationMode builds (it throws 'not implemented' otherwise) */
  applicationMode: boolean;
  /** the kit (packages/angular/angular-components.figcraft) is in the repository */
  kit: boolean;
  /** why each missing capability is missing, for the skip messages */
  reasons: Record<string, string>;
}

export const PLAYWRIGHT_BROWSERS = process.env['PLAYWRIGHT_BROWSERS_PATH'] || path.join(os.homedir(), '.cache/ms-playwright');
export const KIT_FILE = path.join(REPO_ROOT, 'packages/angular/angular-components.figcraft');

export function hasBinary(bin: string, args: string[] = ['--version']): boolean {
  return spawnSync(bin, args, { stdio: 'ignore' }).status === 0;
}

export function findChromium(cache = PLAYWRIGHT_BROWSERS): string | undefined {
  const dirs = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)) : [];
  dirs.sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  return dirs.map((d) => path.join(cache, d, 'chrome-linux64/chrome')).find((p) => fs.existsSync(p));
}

export function capabilities(): Capabilities {
  const raw = process.env[CAPS_ENV];
  if (!raw) throw new Error('the e2e capabilities are not set: run the suite through global-setup (nx run figcraft-e2e:e2e)');
  return JSON.parse(raw) as Capabilities;
}

/**
 * `describe` when every capability is there, else `describe.skip` with a warning naming what is missing, so the
 * scenario shows up as skipped (not as a silent pass) in the report.
 */
export function describeWith(needs: (keyof Omit<Capabilities, 'reasons'>)[], name: string, fn: () => void): void {
  const caps = capabilities();
  const missing = needs.filter((n) => !caps[n]);
  if (!missing.length) return describe(name, fn);
  console.warn(`[figcraft-e2e] SKIP "${name}": missing ${missing.map((m) => `${m} (${caps.reasons[m] ?? 'not available'})`).join(', ')}`);
  describe.skip(name, fn);
}

/**
 * The environment of every consumer command: nothing of this repository's pnpm/yarn/nx/npm config, the local
 * registry only, a cache of this run (the e2e packages are republished on every run - a shared cache would serve
 * the tarballs of an earlier one), no daemon, no cloud, no interactive prompts.
 */
export function consumerEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const runDir = process.env[RUN_DIR_ENV];
  if (!runDir) throw new Error('no run directory: run the suite through global-setup');
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    // also the agent markers: create-nx-workspace switches to an "AI agent mode" when it detects one
    if (/^(npm_|pnpm_|yarn_|berry_|nx_|corepack_|claude|init_cwd$|project_cwd$|ci$)/i.test(k)) continue;
    env[k] = v;
  }
  // drop the PATH entries of this repository (node_modules/.bin): the consumer must bring its own
  const PATH = (process.env['PATH'] ?? '').split(path.delimiter).filter((p) => p && !p.startsWith(REPO_ROOT)).join(path.delimiter);
  const npmrc = path.join(runDir, 'npmrc');
  fs.writeFileSync(npmrc, `registry=${REGISTRY}/\n`);
  return Object.assign(env, {
    PATH,
    npm_config_userconfig: npmrc,
    npm_config_registry: `${REGISTRY}/`,
    npm_config_cache: path.join(runDir, 'cache/npm'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    NX_DAEMON: 'false',
    NX_TUI: 'false',
    NX_NO_CLOUD: 'true',
    NX_INTERACTIVE: 'false',
    NX_ISOLATE_PLUGINS: 'false',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    // the browsers of the machine, not a download per workspace
    PLAYWRIGHT_BROWSERS_PATH: PLAYWRIGHT_BROWSERS,
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
    GIT_AUTHOR_NAME: 'e2e',
    GIT_AUTHOR_EMAIL: 'e2e@localhost',
    GIT_COMMITTER_NAME: 'e2e',
    GIT_COMMITTER_EMAIL: 'e2e@localhost',
    ...extra,
  });
}
