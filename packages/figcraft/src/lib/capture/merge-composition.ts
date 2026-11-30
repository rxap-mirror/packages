import * as fs from 'node:fs';

/**
 * The composable sets the capture recognises: those of the kit, then those of every linked library (their
 * `*.composition.json`). A selector two of them know belongs to the first. A library without a contract file is skipped.
 */
export function mergeCompositions(kit: Record<string, unknown> | undefined, libraryFiles: (string | undefined)[]): Record<string, unknown> | undefined {
  const merged: Record<string, unknown> = { ...(kit ?? {}) };
  let any = !!kit;
  for (const file of libraryFiles) {
    if (!file || !fs.existsSync(file)) continue;
    const sets = (JSON.parse(fs.readFileSync(file, 'utf8')) as { sets?: Record<string, unknown> }).sets ?? {};
    for (const [selector, set] of Object.entries(sets)) if (!(selector in merged)) merged[selector] = set;
    any = true;
  }
  return any ? merged : undefined;
}
