import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Capabilities, findChromium, hasBinary, KIT_FILE } from './env';
import { buildAndPublish, publishClosure } from './packages';
import { CAPS_ENV, KEEP, LOG_DIR, RUN_DIR_ENV, SKIP_PUBLISH, TEMPLATE_ENV, TMP_ROOT } from './paths';
import { startRegistry, stopRegistry } from './registry';
import { createTemplate } from './workspace';

const step = (msg: string) => console.log(`\n[figcraft-e2e] ${msg}`);

export default async function globalSetup(): Promise<void> {
  const started = Date.now();
  fs.mkdirSync(LOG_DIR, { recursive: true });
  // consumer workspaces live OUTSIDE the repository: node resolution walks up the tree and would find this
  // repository's node_modules, hiding every undeclared dependency of the published packages
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const runDir = fs.mkdtempSync(path.join(TMP_ROOT, 'run-'));
  process.env[RUN_DIR_ENV] = runDir;
  step(`run directory ${runDir}${KEEP ? ' (kept: FIGCRAFT_E2E_KEEP=1)' : ''}`);

  const closure = publishClosure();
  step(`publish closure: ${closure.map((p) => p.name).join(', ')}`);

  let registry: ChildProcess | undefined;
  try {
    step('start Verdaccio (storage tmp/figcraft-e2e/verdaccio, @rxap/* never proxied)');
    registry = await startRegistry();
    (globalThis as { __FIGCRAFT_E2E_REGISTRY__?: ChildProcess }).__FIGCRAFT_E2E_REGISTRY__ = registry;

    if (SKIP_PUBLISH) step('FIGCRAFT_E2E_SKIP_PUBLISH=1: reusing the packages already in the registry storage');
    else {
      step('build, dist transforms, npm publish --tag e2e');
      const published = await buildAndPublish(closure);
      step(`published ${Object.entries(published.versions).map(([n, v]) => `${n}@${v}`).join(', ')}`);
    }

    step('create the template workspace (create-nx-workspace --pm npm, plugin + core @e2e, playwright)');
    const template = path.join(runDir, 'template');
    const { playwright } = await createTemplate(template);
    process.env[TEMPLATE_ENV] = template;

    const reasons: Record<string, string> = {};
    const chromium = !!findChromium();
    if (!chromium) reasons['chromium'] = 'no chromium-<build> in the Playwright cache (npx playwright install chromium, or PLAYWRIGHT_BROWSERS_PATH)';
    if (!playwright) reasons['playwright'] = 'npm install playwright failed in the template workspace (see the template log)';
    const figcraftCli = hasBinary('figcraft-cli');
    if (!figcraftCli) reasons['figcraftCli'] = '`figcraft-cli` is not on the PATH';
    const zip = hasBinary('zip', ['-v']) && hasBinary('unzip', ['-v']);
    if (!zip) reasons['zip'] = 'zip/unzip are not installed';
    const kit = fs.existsSync(KIT_FILE);
    if (!kit) reasons['kit'] = 'packages/angular/angular-components.figcraft is missing';
    const appMode = path.join(template, 'ws/node_modules/@rxap/figcraft/src/lib/build/modes/application-mode.js');
    const applicationMode = fs.existsSync(appMode) && !fs.readFileSync(appMode, 'utf8').includes('not implemented');
    if (!applicationMode) reasons['applicationMode'] = 'the published ApplicationMode still throws "not implemented"';
    const caps: Capabilities = { figcraftCli, zip, playwright, chromium, kit, applicationMode, reasons };
    process.env[CAPS_ENV] = JSON.stringify(caps);
    step(`capabilities ${JSON.stringify(caps)}`);
    step(`setup took ${Math.round((Date.now() - started) / 1000)}s`);
  } catch (e) {
    stopRegistry(registry);
    if (!KEEP) fs.rmSync(runDir, { recursive: true, force: true });
    throw e;
  }
}
