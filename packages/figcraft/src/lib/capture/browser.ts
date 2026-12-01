import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { PwBrowser, PwModule } from './playwright-types';

/**
 * Optional: absolute path of a `playwright` package (its folder or entry file) to load instead of resolving
 * `playwright` from the workspace, e.g. a global or another project's install.
 */
export const PLAYWRIGHT_PATH_ENV = 'FIGCRAFT_PLAYWRIGHT_PATH';

export const PLAYWRIGHT_INSTALL_HINT = 'install playwright (npm i -D playwright) and run npx playwright install chromium';

/**
 * Headless Chromium hints fonts fully by default (`--font-render-hinting=full`), which rounds every glyph's advance
 * to a whole pixel: a line of Roboto at 14px came out up to 4% wider or narrower than in a desktop browser or in
 * FigCraft, so texts broke onto other lines in the design than in the app. Without hinting the widths are the
 * fractional ones both of them use.
 */
export const FONT_HINTING_NONE = '--font-render-hinting=none';

export const launchArgs = (hinting: 'none' | 'default'): string[] => (hinting === 'none' ? [FONT_HINTING_NONE] : []);

/** Loads `playwright` on demand: it is a peer the user installs, not a dependency of this package. */
export async function loadPlaywright(): Promise<PwModule> {
  const specifier = process.env[PLAYWRIGHT_PATH_ENV] || 'playwright';
  let mod: any;
  try {
    mod = await import(specifier);
  } catch (error) {
    throw new Error(`Cannot load playwright: ${PLAYWRIGHT_INSTALL_HINT}\n(${(error as Error).message.split('\n')[0]})`);
  }
  const chromium = mod?.chromium ?? mod?.default?.chromium;
  if (!chromium) throw new Error(`Cannot load playwright: ${PLAYWRIGHT_INSTALL_HINT}\n("${specifier}" has no chromium export)`);
  return { chromium };
}

/** The newest `chromium-<build>/chrome-linux64/chrome` in a Playwright browser cache, if any. */
export function findCachedChromium(cache: string): string | undefined {
  const dirs = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)) : [];
  dirs.sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const d of dirs) {
    const exe = path.join(cache, d, 'chrome-linux64/chrome');
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

export interface LaunchOptions {
  /** Playwright's browser cache; default `~/.cache/ms-playwright` */
  cacheDir?: string;
}

/** Launches Playwright's Chromium; falls back to the newest Chromium in the Playwright cache. */
export async function launchChromium(hinting: 'none' | 'default' = 'none', options: LaunchOptions = {}): Promise<PwBrowser> {
  const { chromium } = await loadPlaywright();
  const args = launchArgs(hinting);
  try {
    return await chromium.launch({ args });
  } catch (error) {
    const exe = findCachedChromium(options.cacheDir ?? path.join(os.homedir(), '.cache/ms-playwright'));
    if (exe) return chromium.launch({ executablePath: exe, args });
    throw error;
  }
}

/** Whether `playwright` can be resolved (synchronous, for deciding at load time whether browser tests can run). */
export function playwrightResolvable(): boolean {
  try {
    require.resolve(process.env[PLAYWRIGHT_PATH_ENV] || 'playwright');
    return true;
  } catch {
    return false;
  }
}

/** Playwright's browser cache: `PLAYWRIGHT_BROWSERS_PATH`, else `~/.cache/ms-playwright`. */
export const playwrightCacheDir = (): string =>
  process.env['PLAYWRIGHT_BROWSERS_PATH'] || path.join(os.homedir(), '.cache/ms-playwright');
