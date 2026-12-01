import type { AcceptEntry, Region } from '../catalog/catalog';

/** Whether two regions intersect (touching edges do not). */
export const regionsMeet = (g: Region, b: Region): boolean =>
  g.x < b.x + b.width && b.x < g.x + g.width && g.y < b.y + b.height && b.y < g.y + g.height;

/**
 * The accepted known difference for a hot spot (overrides.json `accept`): the first entry whose `key` pattern
 * matches `<variant key> (<mode>)` and, when it has a `region`, whose region the hot spot intersects.
 */
export function matchAccept(accept: AcceptEntry[], variantKey: string, spot: Region): AcceptEntry | undefined {
  return accept.find((a) => new RegExp(a.key).test(variantKey) && (!a.region || regionsMeet(spot, a.region)));
}

const BACKDROP = /^div\.cdk-overlay-backdrop/;

export const isBackdrop = (name: string | undefined): boolean => BACKDROP.test(name ?? '');

/**
 * The panel boxes of an overlay screen's capture tree (every child but its backdrop). An overlay variant's
 * reference image shows the page the overlay opened on under the backdrop: only the panel is compared.
 */
export function overlayPanels(tree: { children?: { name?: string; x: number; y: number; width: number; height: number }[] } | undefined): Region[] {
  return (tree?.children ?? []).filter((c) => !isBackdrop(c.name)).map((c) => ({ x: c.x, y: c.y, width: c.width, height: c.height }));
}
