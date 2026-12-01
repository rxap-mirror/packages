import type { DocNode, DocNodes } from '../model/types';

/**
 * What a reader can click. Generated layers are named after their DOM element (`button.mdc-button`,
 * `a.footer-link`), kit instances after the element they compose, so the element is the name up to the first
 * `.`, `#`, `[` or space. A prototype click belongs on such a layer, never on a text or a frame around it: a
 * click on a label leaves the rest of the button dead, a click on a sentence that merely names the button
 * makes the sentence the button.
 */
export const CLICKABLE_ELEMENTS: ReadonlySet<string> = new Set([
  'a',
  'button',
  'summary',
  'mat-checkbox',
  'mat-chip-option',
  'mat-expansion-panel-header',
  'mat-list-option',
  'mat-option',
  'mat-radio-button',
  'mat-slide-toggle',
  'mat-form-field',
  'mat-select',
  'mat-slider',
  'select',
]);

export const elementOf = (n: Pick<DocNode, 'name'>): string => n.name.split(/[.#[ ]/)[0].toLowerCase();

/**
 * The clickable element a layer stands for, or undefined. A button or link drawn as its only child (an icon
 * button as its `mat-icon`, a text link as its text) carries it as plugin data `click` (serialize-dom.js).
 */
export const clickOf = (n: DocNode): string | undefined =>
  n.plugin_data?.['click'] ?? (n.type !== 'text' && CLICKABLE_ELEMENTS.has(elementOf(n)) ? elementOf(n) : undefined);

export const isClickable = (n: DocNode): boolean => clickOf(n) !== undefined;

/**
 * The clickable layer a layer sits in (itself included), below `stop`, or undefined. `N` is a saved document's
 * `nodes` map.
 */
export function clickableAround(N: DocNodes, id: string, stop?: string): DocNode | undefined {
  for (let n = N[id]; n && n.id !== stop && n.type !== 'page'; n = N[n.parent as string]) {
    if (isClickable(n)) {
      // A form field is one control: a click on its select or input is a click on the field.
      for (let f = N[n.parent as string]; f && f.id !== stop && f.type !== 'page'; f = N[f.parent as string]) {
        if (clickOf(f) === 'mat-form-field') return f;
      }
      return n;
    }
  }
  return undefined;
}
