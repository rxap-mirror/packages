import { applyStyle, useVar } from './emit-common';
import { SIDE, TOP } from './geometry';
import type { BuildScript } from './script';
import type { BuildContext } from './types';

/** One line of the overview: the kit text style and the text. */
export type OverviewLine = [style: string, text: string];

/**
 * The first page's content: a section named `name` holding a column of texts in the kit's text styles. The lines wrap
 * at 1120 px (about 150 characters of body text); the column hugs them.
 */
export function emitOverviewSection(bc: BuildContext, s: BuildScript, name: string, lines: OverviewLine[]): void {
  s.add('library.setVariableMode', { library: bc.kitName, collection: bc.adapter.collections.sys, mode: bc.adapter.baseMode });
  const sec = s.ref();
  const lineH = ([style, text]: OverviewLine) => (/headline/.test(style) ? 36 : 24) * Math.max(1, Math.ceil(text.length / 140));
  const height = TOP + lines.reduce((a, l) => a + lineH(l) + 16, 0) + SIDE;
  s.add('node.create', { type: 'section', x: 0, y: 0, width: 1200, height, name, select: false }, sec);
  s.add('node.set', { ids: [{ $ref: sec }], props: { fill: useVar(bc, s, bc.adapter.chrome.surface) } });
  const col = s.ref();
  s.add(
    'node.create',
    {
      type: 'frame',
      parent: { $ref: sec },
      x: SIDE,
      y: TOP,
      width: 1200 - SIDE * 2,
      height: 100,
      name: 'overview',
      props: { fill: 'none', clip: false, layout: 'vertical', gap: 16, sizingV: 'hug' },
      select: false,
    },
    col,
  );
  for (const [style, text] of lines) {
    const t = s.ref();
    s.add(
      'node.create',
      {
        type: 'text',
        parent: { $ref: col },
        width: 1200 - SIDE * 2,
        text,
        props: { fill: useVar(bc, s, bc.adapter.chrome.onSurface), textAutoResize: 'height' },
        select: false,
      },
      t,
    );
    applyStyle(bc, s, [{ $ref: t }], style);
  }
}
