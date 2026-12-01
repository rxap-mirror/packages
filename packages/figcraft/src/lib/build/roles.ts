import type { BuildLayer } from './types';

/**
 * The role test on the capture: does the component paint something of its own outside the hosts of our
 * components and the kit instances? Text is structural and does not count.
 */
export function ownLook(layers: BuildLayer[] | undefined): boolean {
  for (const l of layers ?? []) {
    if (l['host'] || l.type === 'instance') continue;
    if (l.type === 'svg' || l.type === 'image' || l.type === 'polygon') return true;
    if (l.type !== 'text' && (l['fill'] || l['border'] || l['effects'] || l['bgImage'])) return true;
    if (ownLook(l.children)) return true;
  }
  return false;
}

/** A host of one of our components anywhere in the layers. */
export const hasHost = (layers: BuildLayer[] | undefined): boolean => (layers ?? []).some((l) => l['host'] || hasHost(l.children));
