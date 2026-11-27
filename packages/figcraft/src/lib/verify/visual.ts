import type { OverridesCatalog, Region } from '../catalog/catalog';
import { DEFAULT_THRESHOLDS, Thresholds } from '../config/config';
import { matchAccept, regionsMeet } from './accept';
import type { DiffOutcome } from './diff';
import type { Finding, VerifyMode, VisualEntry } from './types';

/** The thresholds in effect: the base (figcraft.json), overridden by `overrides.json` `defaults`. */
export function resolveThresholds(overrides: Pick<OverridesCatalog, 'defaults'> | undefined, base: Thresholds = DEFAULT_THRESHOLDS): Thresholds {
  return { ...base, ...(overrides?.defaults ?? {}) } as Thresholds;
}

export interface VisualInput {
  /** `<project>/<Class>/<captureKey>` */
  key: string;
  mode: VerifyMode;
  className: string;
  /** the variant is an overlay screen's overlay */
  overlay: boolean;
  diff: Pick<DiffOutcome, 'ratio' | 'pixels' | 'sizeDelta' | 'regions'>;
  /** the overlay's panel boxes; null: unknown, every hot spot counts */
  panels: Region[] | null;
  overrides: Pick<OverridesCatalog, 'classes' | 'accept'>;
  thresholds: Thresholds;
  /** shown in the finding: where the diff image was written */
  diffImage?: string;
}

/** Turns one image comparison into the report entry and its findings (share, hot spots, size). */
export function evaluateVisual(input: VisualInput): { entry: VisualEntry; findings: Finding[] } {
  const { key, mode, className, diff, thresholds } = input;
  const cls = input.overrides.classes[className] ?? {};
  const num = (k: string, fallback: number): number => (typeof cls[k] === 'number' ? (cls[k] as number) : fallback);
  const item = `${key} (${mode})`;
  const max = num('maxDiff', thresholds.maxDiff);
  const minPixels = num('minPixels', thresholds.minPixels);
  const minTiles = num('minTiles', thresholds.minTiles);
  const findings: Finding[] = [];
  const entry: VisualEntry = { key, mode, ratio: diff.ratio, sizeDelta: diff.sizeDelta, max };

  // Small renders (a short label) reach a high share with a few pixels of glyph drift.
  if (diff.ratio > max && diff.pixels > minPixels)
    findings.push({ check: 'visual', item, message: `${(diff.ratio * 100).toFixed(1)} % of the pixels differ (allowed ${(max * 100).toFixed(1)} %)` });

  const all = diff.regions.filter((g) => g.tiles >= minTiles && (!input.panels || input.panels.some((b) => regionsMeet(g, b))));
  const spots = [];
  const accepted = [];
  for (const g of all) {
    const a = matchAccept(input.overrides.accept, item, g);
    if (a) accepted.push({ ...g, why: a.why, category: a.category });
    else spots.push(g);
  }
  entry.spots = spots.slice(0, 5);
  entry.accepted = accepted;
  if (spots.length)
    findings.push({
      check: 'visual',
      item,
      message: `${spots.length} region(s) differ locally, worst ${spots[0].width}x${spots[0].height} at ${spots[0].x},${spots[0].y}${input.diffImage ? ` (diff image: ${input.diffImage})` : ''}`,
    });
  if (diff.sizeDelta > 2) findings.push({ check: 'visual', item, message: `size differs by ${diff.sizeDelta} px` });
  return { entry, findings };
}
