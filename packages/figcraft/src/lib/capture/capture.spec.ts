import { ownSelectorsOf } from './capture';


describe('ownSelectorsOf', () => {
  it('lists the element selectors of components: the first of a list, no attribute selectors or directives', () => {
    expect(
      ownSelectorsOf([
        { kind: 'component', selector: 'ed-pdf' },
        { kind: 'component', selector: 'ed-a, ed-b' },
        { kind: 'component', selector: 'button[ed-x]' },
        { kind: 'directive', selector: '[edHint]' },
        { kind: 'component', selector: null },
        { kind: 'component', selector: 'ed-pdf' },
      ]),
    ).toEqual(['ed-pdf', 'ed-a']);
  });
});
