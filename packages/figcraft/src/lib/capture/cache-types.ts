// The shapes of the capture cache (`<cacheDir>/<project>/...`), see docs/capture-cache.md. The build and verify
// steps read exactly these.

import type { DeclaredEntry } from './declared';
import type { Rgba } from '../model/types';

/** A showcase variant of a class as `index.json` lists it. */
export interface CacheVariant {
  index: number;
  name: string;
  description: string | null;
  /** the template that stands for the variant (host template, else the selector with inputs bound) */
  template: string | null;
  inputs: Record<string, unknown> | null;
  /** the showcase variant sets `edgeCase: true`: the build draws it on the Edge Cases page */
  edgeCase?: true;
}

/** An outlet box (`<router-outlet>`) relative to the drawn root. */
export interface OutletBox {
  x: number;
  y: number;
  width: number;
  height: number;
  scroll?: true;
}

/** One stored capture of a class: `<Class>/<key>.json` plus `.light.png` / `.dark.png`. */
export interface CaptureRecord {
  /** `<variant>`, `<variant>-s<state>`, `<variant>-open`; screens: `<variant>@<viewport>[:<label>]` */
  key: string;
  variant: number;
  state: number | null;
  /** screen captures only: the viewport name */
  viewport?: string;
  /** the showcase excluded itself (`data-prism-excluded`): the reason */
  excluded?: string;
  /** nothing was drawn */
  empty?: true;
  /** the capture failed: first line of the message */
  error?: string;
  width?: number;
  height?: number;
  /** an overlay was open in the capture */
  overlay?: true;
  outlets?: OutletBox[];
  /** screen captures: the box the level was drawn in */
  box?: { width: number; height: number; [k: string]: unknown };
  /** screen captures: what the content of the outlet is (label, or `: <next class>`) */
  outletFor?: string;
  /** an overlay capture: the route it is opened over */
  overlayOver?: string;
  /** a variant the build derived from a usage (decision 6, the bridge): there is no capture of it in the cache */
  derived?: { origin: string; uses: number };
}

export interface CacheEntry {
  className: string;
  title: string;
  kind: 'component' | 'directive';
  selector: string | null;
  /** relative to the workspace root */
  source: string;
  sections: string[];
  description: string;
  parts: { className: string; selector: string }[];
  /** names of the showcase states; the opened surface is appended as `open` */
  states: string[];
  variants: CacheVariant[];
  captures: CaptureRecord[];
}

/** `<cacheDir>/<project>/index.json` */
export interface CaptureIndex {
  project: string;
  packageName: string;
  root: string;
  capturedAt: string;
  entries: CacheEntry[];
}

/** What a capture `<Class>/<key>.json` holds. `tree` is the layer tree of serialize-dom.js. */
export interface CaptureFile {
  tree: LayerTree;
  /** `data-fc-id` -> dark-scheme colours (`__fcColors`) */
  dark: Record<string, unknown>;
  /** `data-fc-id` -> declared token chains (declared.ts) */
  decl: Record<string, DeclaredEntry>;
  /** the layer format (see `CAPTURE_LAYOUT`); missing in captures of older versions */
  layout?: number;
}

/** The root of a serialized tree; layers are loosely typed (see serialize-dom.js for their fields). */
export interface LayerTree {
  width: number;
  height: number;
  children: Layer[];
  [k: string]: unknown;
}

export interface Layer {
  type: string;
  fcId?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: Layer[];
  src?: string;
  file?: string;
  bgImage?: { src?: string; file?: string };
  slots?: Record<string, { children?: Layer[] }>;
  [k: string]: unknown;
}

/** `<cacheDir>/<project>/screens.json` */
export interface ScreensOutput {
  screens: ScreenOutput[];
}

export interface ScreenOutput {
  route: string;
  group?: string;
  /** viewport name */
  viewport: string;
  /** the capture of every level, root layout first */
  levels: { class: string; key: string }[];
  /** an overlay screen: the overlay's capture and where it sits on the screen */
  overlay?: { class: string; key: string; x: number; y: number };
}

/** `<cacheDir>/tokens.<project>.json` */
export interface TokensFile {
  light: TokenScheme;
  dark: TokenScheme;
}

/** What `window.__fcTokens()` returns for one colour scheme. */
export interface TokenScheme {
  colors: Record<string, Rgba>;
  [k: string]: unknown;
}
