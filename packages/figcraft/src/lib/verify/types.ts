// The result types of `figcraft verify`. Everything the checks produce is data: nothing here exits the process.

export const VERIFY_CHECKS = ['coverage', 'visual', 'layout', 'prototype', 'tiers', 'references', 'instances'] as const;
export type VerifyCheck = (typeof VERIFY_CHECKS)[number];

export type VerifyMode = 'light' | 'dark';

export interface Finding {
  check: VerifyCheck;
  /** what the finding is about: a class, a variant key, a screen, a page path */
  item: string;
  message: string;
}

/** A component or directive with a selector that has no showcase (or is skipped), so it is not in the design. */
export interface UncoveredClass {
  project: string;
  className: string;
  kind: string;
  selector: string;
  source: string;
  reason: string;
}

export interface VerifyCounts {
  sets: number;
  variants: number;
  classes: number;
}

/** A hot spot: a region of tiles whose edges have no counterpart in the other image. */
export interface HotSpot {
  x: number;
  y: number;
  width: number;
  height: number;
  tiles: number;
  pixels: number;
}

export interface AcceptedSpot extends HotSpot {
  why: string;
  category: string;
}

export interface VisualEntry {
  key: string;
  mode: VerifyMode;
  /** share of differing pixels, 0..1 */
  ratio: number;
  sizeDelta: number;
  /** the share this variant may differ by */
  max: number;
  /** at most the five worst hot spots that are not accepted */
  spots?: HotSpot[];
  accepted?: AcceptedSpot[];
}

/** What `runVerify` returns and `report.json` holds (next to `file`). */
export interface VerifyResult {
  file?: string;
  counts: VerifyCounts;
  findings: Finding[];
  uncovered: UncoveredClass[];
  /** variants that render nothing */
  empty: string[];
  visual: VisualEntry[];
}

/** The process exit code of a verify run as data: 0 clean, 2 findings (1 is left to errors the caller throws). */
export const exitCode = (result: Pick<VerifyResult, 'findings'>): 0 | 2 => (result.findings.length ? 2 : 0);

export const emptyResult = (): VerifyResult => ({
  counts: { sets: 0, variants: 0, classes: 0 },
  findings: [],
  uncovered: [],
  empty: [],
  visual: [],
});
