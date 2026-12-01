/** An sRGB colour with 0-255 channels and a 0-1 alpha, as the capture serialises it. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** One colour scheme of the captured styleguide: resolved system colours plus the raw CSS custom properties. */
export interface ThemeScheme {
  colors: Record<string, Rgba>;
  raw: Record<string, string>;
}

/** The theme the capture reads in the light and the dark scheme (`tokens.<project>.json`). */
export interface Theme {
  light: ThemeScheme;
  dark: ThemeScheme;
}

/** A layer of a saved FigCraft document (`document.json`), reduced to the fields the pipeline reads. */
export interface DocNode {
  id: string;
  name: string;
  type: string;
  parent?: string;
  children?: string[];
  plugin_data?: Record<string, string>;
  [key: string]: unknown;
}

export type DocNodes = Record<string, DocNode>;
