import * as path from 'node:path';

/** File name of the in-page serializer shipped next to this module. */
export const SERIALIZE_DOM_FILE = 'serialize-dom.js';

/**
 * Absolute path of `serialize-dom.js`, the script the capture injects into the page (it exposes
 * `window.__fcSerialize`, `__fcRestore`, `__fcColors` and `__fcTokens`). It is a plain asset: the build copies
 * every non-`.ts` file under `src/`, so it sits next to this module both in `src/` and in `dist/`.
 */
export function serializeDomPath(): string {
  return path.join(__dirname, SERIALIZE_DOM_FILE);
}
