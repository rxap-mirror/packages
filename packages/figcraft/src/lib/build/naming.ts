import type { Rgba } from '../model/types';

/** Variant property values may not hold `,` or `=`; blanks are collapsed. */
export const clean = (s: unknown): string => String(s).replace(/[,=]/g, ' ').replace(/\s+/g, ' ').trim();

/** The component's name is its Angular selector: the first one of the list (all of them in the description). */
export function componentName(entry: { selector: string | null; className: string }): string {
  return entry.selector ? entry.selector.split(',')[0].trim() : entry.className;
}

/** `r,g,b` of a hex or rgb()/rgba() CSS colour; null for anything else. */
export const cssRgb = (css: unknown): string | null => {
  const s = String(css ?? '').trim();
  if (s.startsWith('#')) return `${parseInt(s.slice(1, 3), 16)},${parseInt(s.slice(3, 5), 16)},${parseInt(s.slice(5, 7), 16)}`;
  const m = s.match(/^rgba?\(([^)]*)\)/);
  return m
    ? m[1]
        .split(/[\s,/]+/)
        .slice(0, 3)
        .map(Number)
        .join(',')
    : null;
};

/** The numbers of a CSS colour as a colour (alpha 1 when there is none). */
export const toRgba = (css: unknown): Rgba => {
  const m = String(css)
    .match(/[\d.]+/g)
    ?.map(Number) ?? [0, 0, 0];
  return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 };
};
