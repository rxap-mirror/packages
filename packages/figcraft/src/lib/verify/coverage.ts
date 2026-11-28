import type { OverridesCatalog } from '../catalog/catalog';
import type { CacheEntry } from '../capture/cache-types';
import { nodesByKey, pageOf, VerifyDoc } from './doc';
import type { Finding, UncoveredClass, VerifyCounts } from './types';

/** A class with a selector, as `selectorClasses` lists it. */
export interface CoverageClass {
  kind: string;
  selector: string;
  className: string;
  source: string;
}

export interface CoverageProject {
  /** the project name: the first segment of the prism keys */
  name: string;
  packageName: string;
  classes: CoverageClass[];
  /** `<cacheDir>/<project>/index.json`; missing: nothing was captured */
  index?: { entries: Pick<CacheEntry, 'className' | 'captures'>[] };
}

export interface CoverageInput {
  doc: VerifyDoc;
  projects: CoverageProject[];
  overrides: Pick<OverridesCatalog, 'classes'>;
  /** build-report.json `tiers`: selector (or class name) -> the page its set belongs on */
  tiers?: Record<string, string>;
}

/** A variant the visual check compares: the layer to export and the capture to compare it with. */
export interface VisualItem {
  /** `<project>/<Class>/<captureKey>` */
  key: string;
  id: string;
  project: string;
  className: string;
  capKey: string;
  overlay: boolean;
}

export interface CoverageResult {
  findings: Finding[];
  uncovered: UncoveredClass[];
  empty: string[];
  counts: VerifyCounts;
  visualItems: VisualItem[];
}

/**
 * Every component and directive with a selector in a library with a styleguide has a component set on its page,
 * every captured variant x state is a variant of it. Classes without a showcase are `uncovered`: they need an
 * `@Showcase` before they can be drawn.
 */
export function checkCoverage(input: CoverageInput): CoverageResult {
  const { doc, overrides } = input;
  const tiers = input.tiers ?? {};
  const byKey = nodesByKey(doc);
  const result: CoverageResult = { findings: [], uncovered: [], empty: [], counts: { sets: 0, variants: 0, classes: 0 }, visualItems: [] };
  const finding = (item: string, message: string) => result.findings.push({ check: 'coverage', item, message });

  for (const project of input.projects) {
    const captured = new Map((project.index?.entries ?? []).map((e) => [e.className, e]));
    for (const { kind, selector, className, source } of project.classes) {
      result.counts.classes++;
      const entry = captured.get(className);
      const skip = overrides.classes[className]?.['skip'] as string | undefined;
      if (!entry) {
        result.uncovered.push({ project: project.packageName, className, kind, selector, source, reason: skip ?? 'no @Showcase' });
        continue;
      }
      if (skip) continue;
      const set = byKey.get(`${project.name}/${className}`);
      if (!set) {
        if (entry.captures.some((c) => !c.error && !c.empty && !c.excluded)) finding(`${project.packageName} ${className}`, 'no component set');
        else if (entry.captures.some((c) => c.error))
          finding(`${project.packageName} ${className}`, `nothing captured (${entry.captures.map((c) => c.error ?? (c.empty ? 'empty' : c.excluded)).join('; ')})`);
        else for (const c of entry.captures) result.empty.push(`${project.packageName} ${className} ${c.key}: ${c.empty ? 'renders nothing' : c.excluded}`);
        continue;
      }
      result.counts.sets++;
      // Each set sits on the page of its tier, as the build decided it (build-report.json).
      const want = selector.split(',')[0].trim();
      const tier = tiers[want] ?? tiers[className];
      const page = pageOf(doc, set.id)?.name;
      if (tier && page !== tier) finding(className, `on page "${page}", not "${tier}"`);
      if (!set.name.startsWith(want)) finding(className, `component set named "${set.name}", not "${want}"`);
      for (const c of entry.captures) {
        if (c.empty || c.excluded) {
          // A variant that renders nothing (an empty cell, a hidden state) has nothing to draw.
          result.empty.push(`${project.packageName} ${className} ${c.key}: ${c.empty ? 'renders nothing' : c.excluded}`);
          continue;
        }
        if (c.error) {
          finding(`${className} ${c.key}`, c.error);
          continue;
        }
        const key = `${project.name}/${className}/${c.key}`;
        const v = byKey.get(key);
        if (!v) {
          finding(key, 'variant missing');
          continue;
        }
        result.counts.variants++;
        result.visualItems.push({ key, id: v.id, project: project.name, className, capKey: c.key, overlay: !!c.overlayOver });
      }
    }
  }
  return result;
}
