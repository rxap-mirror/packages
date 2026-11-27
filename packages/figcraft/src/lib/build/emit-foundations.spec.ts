// Kit mode: the foundations page (variables, text and effect styles, the overview) equals what the kit script
// (angular/components, branch claude/figcraft-composable-kit, prism/scripts/figcraft/build-library.mjs) wrote for the same
// theme and the same bound component tokens; the golden is its recorded output (`__fixtures__/kit-foundations`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Theme } from '../model/types';
import { TokenModel } from '../tokens/token-model';
import { emitFoundations, parseShadows } from './emit-foundations';
import { BuildScript } from './script';
import { testContext } from './testing';

const dir = path.join(__dirname, '__fixtures__/kit-foundations');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

/** the colour of the theme as the capture reads it: `rgb()` strings to Rgba already */
function foundations() {
  const theme = read('theme.json') as Theme;
  const model = new TokenModel(theme, read('catalog.json'));
  const l = (r: number, g: number, b: number) => ({ r, g, b, a: 1 });
  // what the capture of the components bound (the same calls the golden was recorded with)
  model.color('var(--mat-button-filled-container-color, rgb(103, 80, 164))', undefined, l(103, 80, 164), l(103, 80, 164), 'fill');
  model.color('canvastext', undefined, l(0, 0, 0), l(255, 255, 255), 'text');
  model.number('var(--mat-button-filled-container-height, 40px)', 40);
  const bc = testContext({ theme });
  Object.assign(bc, { tokens: model });
  const s = new BuildScript('page-0');
  emitFoundations(bc, s);
  return { bc, s };
}

describe('emitFoundations', () => {
  it('writes the same steps as the kit script: collections, variables, text and effect styles, the overview sections', () => {
    const { s } = foundations();
    expect(JSON.parse(JSON.stringify(s.steps))).toEqual(read('old-steps.json'));
  });

  it('creates the component variables of the bound tokens in the component collection, the system colours in the system one', () => {
    const { s } = foundations();
    const creates = s.steps.filter((st) => st.command === 'variable.create').map((st) => [(st.params as any).collection, (st.params as any).name]);
    expect(creates).toContainEqual(['mat-components', 'button/mat-button-filled-container-color']);
    expect(creates).toContainEqual(['mat-sys', 'color-scheme/canvastext']);
  });
});

describe('parseShadows', () => {
  it('maps a CSS box-shadow list to FigCraft drop shadows, nothing for none', () => {
    expect(parseShadows('none')).toEqual([]);
    expect(parseShadows(undefined)).toEqual([]);
    expect(parseShadows('0px 2px 4px -1px rgba(0, 0, 0, 0.2), 0px 1px 1px 0px #000')).toEqual([
      { type: 'dropShadow', color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: [0, 2], radius: 4, spread: -1, visible: true, blend: 'normal' },
      { type: 'dropShadow', color: { r: 0, g: 0, b: 0, a: 1 }, offset: [0, 1], radius: 1, spread: 0, visible: true, blend: 'normal' },
    ]);
  });
});
