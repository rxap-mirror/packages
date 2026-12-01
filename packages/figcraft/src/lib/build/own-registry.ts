// The app's own components as instance targets (decision 6): which selector belongs to which captured class, which hosts a
// class embeds (the build order follows from it), and the variants a host can be matched to.
import type { CacheEntry } from '../capture/cache-types';
import { ok } from './geometry';
import { componentName } from './naming';
import { layerKids, type OwnVariant } from './own-instances';
import { BuildError, type BuildContext, type BuildLayer, type BuildProject } from './types';

/** A frame of the layers whose flex layout is not mapped to auto layout (it keeps absolute children). */
export function hasUnmapped(layers: BuildLayer[] | undefined): boolean {
  return (layers ?? []).some((l) => !!l['unmappedLayout'] || hasUnmapped(layerKids(l)));
}

export interface OwnSet {
  /** the element selector (`ed-pdf`), as a host layer names it */
  selector: string;
  entry: CacheEntry;
  project: BuildProject;
}

/** The element selector of a component (`ed-pdf`), undefined for attribute, class and compound selectors. */
export const elementSelector = (entry: CacheEntry): string | undefined => {
  if (entry.kind !== 'component' || !entry.selector) return undefined;
  const first = entry.selector.split(',')[0].trim();
  return /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(first) ? first : undefined;
};

const cache = new WeakMap<BuildContext, Map<string, OwnSet>>();

/** The components of the workspace's projects that have a set to instance, by element selector. */
export function ownSetsOf(bc: BuildContext): Map<string, OwnSet> {
  let sets = cache.get(bc);
  if (sets) return sets;
  sets = new Map();
  if (!bc.config.ownInstances) {
    cache.set(bc, sets);
    return sets;
  }
  for (const project of bc.projects) {
    for (const entry of bc.captures[project.name]?.entries ?? []) {
      const selector = elementSelector(entry);
      if (!selector || !entry.captures.some(ok) || bc.overrides.classes[entry.className]?.skip) continue;
      if (bc.only && !bc.only.has(entry.className)) continue;
      if (!sets.has(selector)) sets.set(selector, { selector, entry, project });
    }
  }
  cache.set(bc, sets);
  return sets;
}

/** The first layer of `selector`'s own host, at any depth (a showcase may draw its component inside a demo page). */
function firstHost(layers: BuildLayer[], selector: string): BuildLayer | undefined {
  for (const l of layers) {
    if (l['host'] === selector) return l;
    const inner = firstHost(layerKids(l), selector);
    if (inner) return inner;
  }
  return undefined;
}

/** The layers of the host of an own component inside a capture: its children (the root host itself is not part of the set). */
const insideRoot = (tree: BuildLayer[], selector: string): BuildLayer[] => firstHost(tree, selector)?.children ?? tree;

/**
 * Every host layer (selector) below `layers`; a host's own subtree is not entered (what it draws belongs to its set), except
 * the hosts of `self`: a showcase draws its component (several times) inside a demo page, and what sits inside those hosts
 * is part of this component's own capture.
 */
export function hostsIn(layers: BuildLayer[] | undefined, out = new Set<string>(), self?: string): Set<string> {
  for (const l of layers ?? []) {
    if (l['host'] && l['host'] !== self) out.add(String(l['host']));
    else hostsIn(layerKids(l), out, self);
  }
  return out;
}

const deps = new WeakMap<BuildContext, Map<string, Set<string>>>();

/** The classes whose sets `entry` embeds (as instances): the hosts in its captures that are own components. */
export function dependenciesOf(bc: BuildContext, project: BuildProject, entry: CacheEntry): Set<string> {
  let all = deps.get(bc);
  if (!all) deps.set(bc, (all = new Map()));
  const hit = all.get(entry.className);
  if (hit) return hit;
  const own = ownSetsOf(bc);
  const found = new Set<string>();
  const self = elementSelector(entry);
  for (const cap of entry.captures.filter(ok)) {
    const tree = bc.readCapture(project, entry, cap).tree.children as BuildLayer[];
    for (const host of hostsIn(tree, new Set<string>(), self)) {
      const target = own.get(host);
      if (target && target.entry.className !== entry.className) found.add(target.entry.className);
    }
  }
  all.set(entry.className, found);
  return found;
}

/**
 * `entries` so that every class comes after the classes it embeds (sets are built bottom-up). Classes outside `entries`
 * (built on an earlier page) are not waited for. A cycle is an error: a component cannot be an instance of itself.
 */
export function bottomUp<T extends { entry: CacheEntry; project: BuildProject }>(bc: BuildContext, items: T[]): T[] {
  const byClass = new Map(items.map((i) => [i.entry.className, i]));
  const done = new Set<string>();
  const visiting: string[] = [];
  const out: T[] = [];
  const visit = (item: T) => {
    const name = item.entry.className;
    if (done.has(name)) return;
    if (visiting.includes(name)) throw new BuildError(`components embed each other: ${[...visiting.slice(visiting.indexOf(name)), name].map((n) => componentName(byClass.get(n)!.entry)).join(' -> ')}`);
    visiting.push(name);
    for (const d of dependenciesOf(bc, item.project, item.entry)) {
      const next = byClass.get(d);
      if (next) visit(next);
    }
    visiting.pop();
    done.add(name);
    out.push(item);
  };
  for (const item of items) visit(item);
  return out;
}

/** The captures of an own component a host can be matched to: the default state first (states multiply the same structure). */
export function ownVariants(bc: BuildContext, own: OwnSet): (OwnVariant & { className: string })[] {
  const captures = own.entry.captures.filter((c) => ok(c) && !c.viewport && !c.overlay);
  const preferred = captures.filter((c) => c.state === null);
  return (preferred.length ? preferred : captures).map((cap) => {
    const data = bc.readCapture(own.project, own.entry, cap);
    const tree = insideRoot(data.tree.children as BuildLayer[], own.selector);
    // Responsive: captured with the layer format that says which flex rows are not mapped, and none is. An instance of it can be
    // given another width or text: its auto layout and constraints reflow it.
    return { key: cap.key, className: own.entry.className, tree, width: cap.width, height: cap.height, responsive: (data.layout ?? 0) >= 2 && !hasUnmapped(tree) };
  });
}
