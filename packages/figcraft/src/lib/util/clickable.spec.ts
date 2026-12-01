import { clickableAround, clickOf, elementOf, isClickable } from './clickable';

const node = (id: string, name: string, parent: string | undefined, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  parent,
  type: 'frame',
  ...extra,
});

describe('clickable', () => {
  it('derives the element from the layer name', () => {
    expect(elementOf(node('1', 'MAT-BUTTON.primary', undefined))).toBe('mat-button');
    expect(elementOf(node('1', 'div#id', undefined))).toBe('div');
  });

  it('knows clickable elements and the click plugin data', () => {
    expect(clickOf(node('1', 'button', undefined))).toBe('button');
    expect(clickOf(node('1', 'div', undefined))).toBeUndefined();
    expect(clickOf(node('1', 'mat-icon', undefined, { plugin_data: { click: 'button' } }))).toBe('button');
    expect(clickOf(node('1', 'button', undefined, { type: 'text' }))).toBeUndefined();
    expect(isClickable(node('1', 'a', undefined))).toBe(true);
  });

  it('finds the clickable ancestor below the stop layer', () => {
    const N: Record<string, any> = {
      p: { id: 'p', type: 'page', name: 'page' },
      s: node('s', 'screen', 'p'),
      b: node('b', 'button', 's'),
      t: node('t', 'span', 'b'),
    };
    expect(clickableAround(N, 't', 's')?.id).toBe('b');
    expect(clickableAround(N, 's', 's')).toBeUndefined();
  });

  it('treats a form field as one control', () => {
    const N: Record<string, any> = {
      p: { id: 'p', type: 'page', name: 'page' },
      s: node('s', 'screen', 'p'),
      f: node('f', 'mat-form-field', 's'),
      i: node('i', 'input', 'f'),
    };
    expect(clickableAround(N, 'i', 's')?.id).toBe('f');
  });
});
