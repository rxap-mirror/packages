import * as path from 'node:path';
import type { OverlayOpener } from '../config/config';

/**
 * Classes a source set opens as a dialog, sheet or other overlay, found with the configured openers (group 1 of
 * each pattern is the class). The defaults (`DEFAULT_OVERLAY_OPENERS`) cover `.open(X`, the open-dialog token and
 * `OpenDialogDirective`.
 */
export function overlayTargets(sources: Iterable<string>, openers: OverlayOpener[]): Set<string> {
  const out = new Set<string>();
  for (const source of sources) {
    for (const opener of openers) {
      for (const m of source.matchAll(new RegExp(opener.pattern, 'g'))) {
        if (m[1]) out.add(m[1]);
      }
    }
  }
  return out;
}

/**
 * Classes that are `loadComponent` / `component` targets of a router file: the member a `.then` picks, else the
 * default or `*Component` export of the imported file. `readFile` returns the text of an absolute `.ts` path
 * (undefined when it does not exist).
 */
export function routeTargets(routesFile: string, source: string, readFile: (file: string) => string | undefined): Set<string> {
  const out = new Set<string>();
  for (const [, rel, member] of source.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)(?:\s*\.then\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.(\w+)\s*\))?/g)) {
    if (member) {
      out.add(member);
      continue;
    }
    const text = readFile(path.resolve(path.dirname(routesFile), `${rel}.ts`)) ?? '';
    const m = /export\s+default\s+class\s+(\w+)/.exec(text) ?? /export\s+class\s+(\w+Component)\b/.exec(text);
    if (m) out.add(m[1]);
  }
  for (const [, name] of source.matchAll(/\bcomponent:\s*(\w+)/g)) out.add(name);
  return out;
}
