import { boxOf, kidsOf, screenFrames, VerifyDoc, VerifyNode } from './doc';
import { isBackdrop } from './accept';
import type { Finding } from './types';

const CONTAINERS = new Set(['section', 'componentSet']);

/**
 * Layout of the generated pages: siblings must not overlap (sections and sets on a page - the page "Library
 * components" like any other -, sets in a section, variants in a set), children stay inside their section or
 * set, and an overlay on a screen stays inside the screen's frame.
 */
export function checkLayout(doc: VerifyDoc): Finding[] {
  const findings: Finding[] = [];
  const finding = (item: string, message: string) => findings.push({ check: 'layout', item, message });

  const overlaps = (nodes: VerifyNode[], where: string) => {
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const a = boxOf(nodes[i]);
        const b = boxOf(nodes[j]);
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) finding(where, `"${nodes[i].name}" overlaps "${nodes[j].name}"`);
      }
  };

  for (const pageId of doc.pages) {
    const page = doc.nodes[pageId];
    const top = kidsOf(doc, page);
    overlaps(top, page.name);
    // DEVIATION: the item is the whole path (`page / section / set`), the viewer printed the page and the parent only.
    const inside = (n: VerifyNode, path: string) => {
      const kids = kidsOf(doc, n);
      overlaps(kids, path);
      for (const c of kids) {
        const b = boxOf(c);
        // DEVIATION: a variant that sticks out of its set is reported too (the viewer checked sections only).
        if (b.x < 0 || b.y < 0 || b.x + b.w > (n.width ?? 0) + 0.5 || b.y + b.h > (n.height ?? 0) + 0.5)
          finding(path, `"${c.name}" sticks out of its ${n.type === 'section' ? 'section' : 'set'}`);
        if (CONTAINERS.has(c.type)) inside(c, `${path} / ${c.name}`);
      }
    };
    top.filter((n) => CONTAINERS.has(n.type)).forEach((n) => inside(n, `${page.name} / ${n.name}`));
  }

  // An overlay lies in the window, as the app shows it: one that sticks out of its screen was placed by its
  // trigger instead of the window (a dialog opened from a view, moved down by the header above the view). Only
  // an overlay over a dimmed page counts: a select's panel has a transparent backdrop the size of the window,
  // offset by its trigger like the panel itself, and nothing of it shows outside the screen.
  const dims = (n: VerifyNode) => kidsOf(doc, n).some((c) => isBackdrop(c?.name) && c.fills?.some((f) => f.visible !== false));
  for (const { route, viewport, frame } of screenFrames(doc)) {
    const kids = frame.children ?? [];
    if (!route.includes(' + ') || !kids.length || !dims(doc.nodes[kids[kids.length - 1]])) continue;
    const ov = doc.nodes[kids[kids.length - 1]];
    const [x, y] = [ov.transform?.[4] ?? 0, ov.transform?.[5] ?? 0];
    const [w, h] = [ov.width ?? 0, ov.height ?? 0];
    if (x < -1 || y < -1 || x + w > (frame.width ?? 0) + 1 || y + h > (frame.height ?? 0) + 1)
      finding(`${route} @ ${viewport}`, `the overlay (${Math.round(w)}x${Math.round(h)} at ${Math.round(x)},${Math.round(y)}) sticks out of the ${frame.width}x${frame.height} screen`);
  }
  return findings;
}
