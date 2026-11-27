// rxap-no-index-export: test helper of the component specs, not part of the public API
// Shared by the component specs (`*.component.spec.ts`), which drive a real Chromium.
import { findCachedChromium, launchChromium, playwrightCacheDir, playwrightResolvable } from './browser';
import type { PwBrowser } from './playwright-types';

/** Whether a component spec can run here: `playwright` resolves and a Chromium is installed. */
export function browserAvailable(): boolean {
  return playwrightResolvable() && !!findCachedChromium(playwrightCacheDir());
}

/**
 * `describe` when a real browser is available, else `describe.skip` with a warning that says what is missing, so
 * the suite stays green without Playwright (set FIGCRAFT_PLAYWRIGHT_PATH to run it against another install).
 */
export function describeWithBrowser(name: string, fn: () => void): void {
  if (browserAvailable()) {
    describe(name, fn);
    return;
  }
  console.warn(
    `[figcraft] skipping "${name}": playwright or Chromium is not available (npm i -D playwright, npx playwright install chromium, or set FIGCRAFT_PLAYWRIGHT_PATH)`,
  );
  describe.skip(name, fn);
}

export const launchTestBrowser = (): Promise<PwBrowser> => launchChromium('none');
