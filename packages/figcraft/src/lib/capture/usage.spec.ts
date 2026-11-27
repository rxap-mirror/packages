import { usage } from './usage';

describe('usage', () => {
  it('prefers the showcase host template, trimmed', () => {
    expect(usage('ui-x', { template: '  <ui-x/>\n' })).toBe('<ui-x/>');
  });

  it('is null without a selector', () => {
    expect(usage(null, undefined)).toBeNull();
    expect(usage('', {})).toBeNull();
  });

  it('builds an element selector with bound inputs and projected content', () => {
    expect(usage('ui-button', { inputs: { label: 'Save', count: 3, on: true }, content: 'Go' })).toBe(
      `<ui-button [label]="'Save'" [count]="3" [on]="true">Go</ui-button>`,
    );
  });

  it('escapes quotes in string inputs', () => {
    expect(usage('ui-x', { inputs: { a: "it's", b: 'say "hi"' } })).toBe(
      `<ui-x [a]="'it\\'s'" [b]="'say &quot;hi&quot;'"></ui-x>`,
    );
  });

  it('skips null inputs and uses the first of several selectors', () => {
    expect(usage('ui-a, [uiB]', { inputs: { x: null } })).toBe('<ui-a></ui-a>');
  });

  it('puts attribute selectors on the element, defaulting to div', () => {
    expect(usage('[uiDir]', {})).toBe('<div uiDir></div>');
    expect(usage('button[mat-button]', {})).toBe('<button mat-button></button>');
    expect(usage('input[type=text]', {})).toBe('<input type=text></input>');
  });
});
