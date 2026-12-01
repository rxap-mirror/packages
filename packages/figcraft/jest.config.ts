/* eslint-disable */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// The browser-bound capture driver is exercised by the component specs (`*.component.spec.ts`), which skip without
// Playwright and a Chromium: only then it is left out of the coverage threshold.
const playwrightResolvable = (() => {
  try {
    require.resolve(process.env['FIGCRAFT_PLAYWRIGHT_PATH'] || 'playwright');
    return true;
  } catch {
    return false;
  }
})();
const cache = process.env['PLAYWRIGHT_BROWSERS_PATH'] || path.join(os.homedir(), '.cache/ms-playwright');
const chromiumInstalled = fs.existsSync(cache) && fs.readdirSync(cache).some((d) => /^chromium-\d+$/.test(d));
const browserSpecsRun = playwrightResolvable && chromiumInstalled;

module.exports = {
  coverageThreshold: { global: { lines: 70, statements: 70 } },
  coveragePathIgnorePatterns: browserSpecsRun ? [] : ['/node_modules/', '/lib/capture/capture\\.ts$'],
  displayName: 'figcraft',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^(?!.*/node_modules/).+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/packages/figcraft',
};
