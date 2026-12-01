import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FONT_HINTING_NONE,
  PLAYWRIGHT_INSTALL_HINT,
  PLAYWRIGHT_PATH_ENV,
  findCachedChromium,
  launchArgs,
  launchChromium,
  loadPlaywright,
  playwrightCacheDir,
  playwrightResolvable,
} from './browser';

const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const cleanup = (dir: string) => fs.rmSync(dir, { recursive: true, force: true });

describe('launchArgs', () => {
  it('turns font hinting off for hinting none', () => {
    expect(launchArgs('none')).toEqual([FONT_HINTING_NONE]);
  });
  it('keeps the browser default otherwise', () => {
    expect(launchArgs('default')).toEqual([]);
  });
});

describe('findCachedChromium', () => {
  let cache: string;
  beforeEach(() => (cache = tmp('figcraft-pw-')));
  afterEach(() => cleanup(cache));

  const install = (dir: string) => {
    const exe = path.join(cache, dir, 'chrome-linux64/chrome');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, '');
    return exe;
  };

  it('returns undefined without a cache', () => {
    expect(findCachedChromium(path.join(cache, 'nope'))).toBeUndefined();
  });

  it('prefers the newest build that has an executable', () => {
    install('chromium-1100');
    const newest = install('chromium-1255');
    fs.mkdirSync(path.join(cache, 'chromium-1300'));
    fs.mkdirSync(path.join(cache, 'chromium_headless_shell-1400'));
    expect(findCachedChromium(cache)).toBe(newest);
  });
});

describe('loadPlaywright / launchChromium', () => {
  const saved = process.env[PLAYWRIGHT_PATH_ENV];
  afterEach(() => {
    if (saved === undefined) delete process.env[PLAYWRIGHT_PATH_ENV];
    else process.env[PLAYWRIGHT_PATH_ENV] = saved;
  });

  it('explains how to install playwright when it cannot be imported', async () => {
    process.env[PLAYWRIGHT_PATH_ENV] = path.join(os.tmpdir(), 'figcraft-no-such-playwright');
    await expect(loadPlaywright()).rejects.toThrow(PLAYWRIGHT_INSTALL_HINT);
    expect(PLAYWRIGHT_INSTALL_HINT).toBe('install playwright (npm i -D playwright) and run npx playwright install chromium');
  });

  it('loads the module from FIGCRAFT_PLAYWRIGHT_PATH and launches with the hinting flag', async () => {
    const dir = tmp('figcraft-fakepw-');
    const file = path.join(dir, 'index.js');
    fs.writeFileSync(file, 'exports.chromium = { launch: async (o) => ({ launched: o }) };');
    process.env[PLAYWRIGHT_PATH_ENV] = file;
    try {
      expect(await launchChromium('none')).toEqual({ launched: { args: [FONT_HINTING_NONE] } });
      expect(await launchChromium('default')).toEqual({ launched: { args: [] } });
    } finally {
      cleanup(dir);
    }
  });

  it('falls back to the cached chromium when the bundled one cannot launch', async () => {
    const dir = tmp('figcraft-fakepw-');
    const file = path.join(dir, 'index.js');
    fs.writeFileSync(
      file,
      "exports.chromium = { launch: async (o) => { if (!o.executablePath) throw new Error('no bundled chromium'); return { launched: o }; } };",
    );
    process.env[PLAYWRIGHT_PATH_ENV] = file;
    const home = tmp('figcraft-home-');
    const exe = path.join(home, 'chromium-1/chrome-linux64/chrome');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, '');
    try {
      expect(await launchChromium('none', { cacheDir: home })).toEqual({
        launched: { args: [FONT_HINTING_NONE], executablePath: exe },
      });
      await expect(launchChromium('none', { cacheDir: path.join(home, 'empty') })).rejects.toThrow('no bundled chromium');
    } finally {
      cleanup(dir);
      cleanup(home);
    }
  });
});

describe('playwrightResolvable', () => {
  const saved = process.env[PLAYWRIGHT_PATH_ENV];
  afterEach(() => {
    if (saved === undefined) delete process.env[PLAYWRIGHT_PATH_ENV];
    else process.env[PLAYWRIGHT_PATH_ENV] = saved;
  });

  it('is false for a path that does not exist and true for one that does', () => {
    process.env[PLAYWRIGHT_PATH_ENV] = path.join(os.tmpdir(), 'figcraft-no-such-playwright');
    expect(playwrightResolvable()).toBe(false);
    process.env[PLAYWRIGHT_PATH_ENV] = __filename;
    expect(playwrightResolvable()).toBe(true);
  });

  it('puts the browser cache under the home folder by default', () => {
    const saved2 = process.env['PLAYWRIGHT_BROWSERS_PATH'];
    delete process.env['PLAYWRIGHT_BROWSERS_PATH'];
    try {
      expect(playwrightCacheDir()).toBe(path.join(os.homedir(), '.cache/ms-playwright'));
      process.env['PLAYWRIGHT_BROWSERS_PATH'] = '/x';
      expect(playwrightCacheDir()).toBe('/x');
    } finally {
      if (saved2 === undefined) delete process.env['PLAYWRIGHT_BROWSERS_PATH'];
      else process.env['PLAYWRIGHT_BROWSERS_PATH'] = saved2;
    }
  });
});
