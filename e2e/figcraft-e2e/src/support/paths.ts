import * as os from 'node:os';
import * as path from 'node:path';

/** the repository root (e2e/figcraft-e2e/src/support -> up four) */
export const REPO_ROOT = path.resolve(__dirname, '../../../..');
/** repo-side state of the e2e layer: registry storage, logs, the published versions (gitignored `tmp/`) */
export const E2E_DIR = path.join(REPO_ROOT, 'tmp/figcraft-e2e');
export const LOG_DIR = path.join(E2E_DIR, 'logs');
export const STORAGE_DIR = path.join(E2E_DIR, 'verdaccio/storage');
export const PUBLISHED_FILE = path.join(E2E_DIR, 'published.json');
export const REGISTRY_PID_FILE = path.join(E2E_DIR, 'verdaccio.pid');

export const DIST_TAG = 'e2e';
export const PORT = Number(process.env['FIGCRAFT_E2E_PORT'] ?? 4874);
export const REGISTRY = `http://localhost:${PORT}`;

/** the packages the e2e layer proves: they and their @rxap workspace dependencies are published */
export const ROOT_PACKAGES = ['@rxap/figcraft', '@rxap/plugin-figcraft'];

export const SKIP_PUBLISH = process.env['FIGCRAFT_E2E_SKIP_PUBLISH'] === '1';
export const KEEP = process.env['FIGCRAFT_E2E_KEEP'] === '1';

/** The directory every run's temp workspaces live in; outside the repository, so nothing resolves from its node_modules. */
export const TMP_ROOT = path.join(os.tmpdir(), 'figcraft-e2e');

/** where the generated kit-less environment facts of global-setup are handed to the specs */
export const CAPS_ENV = 'FIGCRAFT_E2E_CAPS';
export const TEMPLATE_ENV = 'FIGCRAFT_E2E_TEMPLATE';
export const RUN_DIR_ENV = 'FIGCRAFT_E2E_RUN_DIR';
