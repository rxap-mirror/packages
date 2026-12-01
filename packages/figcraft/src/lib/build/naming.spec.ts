import { clean, componentName, cssRgb, toRgba } from './naming';

describe('naming', () => {
  it('clean drops the characters FigCraft variant names reserve and collapses blanks', () => {
    expect(clean('a,b=c   d ')).toBe('a b c d');
    expect(clean(42)).toBe('42');
  });

  it('componentName is the first selector of the list, else the class name', () => {
    expect(componentName({ selector: 'rxap-a, [rxapA]', className: 'AComponent' })).toBe('rxap-a');
    expect(componentName({ selector: 'td[rxap-b]', className: 'BComponent' })).toBe('td[rxap-b]');
    expect(componentName({ selector: null, className: 'CPipe' })).toBe('CPipe');
  });

  it('cssRgb reads hex and rgb()/rgba() colours as "r,g,b"', () => {
    expect(cssRgb('#ff8000')).toBe('255,128,0');
    expect(cssRgb('rgb(1, 2, 3)')).toBe('1,2,3');
    expect(cssRgb('rgba(1 2 3 / 0.5)')).toBe('1,2,3');
    expect(cssRgb('none')).toBeNull();
    expect(cssRgb(undefined)).toBeNull();
  });

  it('toRgba reads the numbers of a CSS colour, alpha defaulting to 1', () => {
    expect(toRgba('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(toRgba('rgb(4,5,6)')).toEqual({ r: 4, g: 5, b: 6, a: 1 });
    expect(toRgba('nothing')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });
});
