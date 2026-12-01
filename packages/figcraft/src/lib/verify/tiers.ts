import type { FigcraftMode } from '../config/config';
import type { Finding } from './types';

/** A design file of the workspace, with the design files it links. */
export interface TierDoc {
  /** the name links refer to (the document's `docName`) */
  name: string;
  /** `kit` < `library` < `application` */
  mode: FigcraftMode;
  /** the names of the libraries the file links */
  links: string[];
}

const RANK: Record<FigcraftMode, number> = { kit: 0, library: 1, application: 2 };

/**
 * Dependencies point downward across files: an application links libraries and the kit, a library links the kit
 * (and, when it must, other libraries - without a cycle), the kit links nothing above itself. So a library's
 * sets sit one tier below the application's components, and no library links an application. Links to files that
 * are not in `docs` (an external kit) are not judged.
 */
export function checkTiers(docs: TierDoc[]): Finding[] {
  const findings: Finding[] = [];
  const byName = new Map(docs.map((d) => [d.name, d]));
  const finding = (item: string, message: string) => findings.push({ check: 'tiers', item, message });

  for (const d of docs)
    for (const l of d.links) {
      const to = byName.get(l);
      if (!to) continue;
      if (to === d) finding(d.name, 'links itself');
      else if (RANK[to.mode] > RANK[d.mode])
        finding(d.name, `links "${to.name}" (${to.mode}), which is above it: ${d.mode} -> ${to.mode}. Dependencies point downward (application > library > kit)`);
      else if (RANK[to.mode] === RANK[d.mode] && d.mode !== 'library')
        finding(d.name, `links "${to.name}" (${to.mode}), which is on the same tier: ${d.mode} -> ${to.mode}. Dependencies point downward (application > library > kit)`);
    }

  // Libraries may link each other, but not in a circle.
  const done = new Set<string>();
  const reported = new Set<string>();
  const visit = (d: TierDoc, stack: string[]) => {
    const at = stack.indexOf(d.name);
    if (at >= 0) {
      const cycle = stack.slice(at);
      const id = [...cycle].sort().join('|');
      if (!reported.has(id)) {
        reported.add(id);
        finding(cycle[0], `link cycle ${[...cycle, d.name].join(' -> ')}`);
      }
      return;
    }
    if (done.has(d.name)) return;
    for (const l of d.links) {
      const to = byName.get(l);
      if (to && to !== d && to.mode === 'library' && d.mode === 'library') visit(to, [...stack, d.name]);
    }
    done.add(d.name);
  };
  for (const d of docs) if (d.mode === 'library') visit(d, []);
  return findings;
}
