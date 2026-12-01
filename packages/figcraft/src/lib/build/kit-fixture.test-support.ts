// rxap-no-index-export: a tiny kit capture for the component specs of the kit mode
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CacheEntry } from '../capture/cache-types';
import { parseConfig } from '../config/config';
import type { BuildOptions } from './types';

const text = (characters: string) => ({
  type: 'text',
  fcId: '2',
  name: 'label',
  x: 4,
  y: 4,
  width: 60,
  height: 20,
  characters,
  fontFamily: 'DejaVu Sans',
  fontStyle: 'Book',
  fontSize: 14,
  letterSpacing: 0,
  textAlign: 'left',
  fontWeight: 400,
  color: { r: 0, g: 0, b: 0, a: 1 },
});
const frame = (extra: Record<string, unknown>) => ({ type: 'frame', fcId: '1', name: 'hr', x: 0, y: 0, width: 100, height: 28, children: [], ...extra });

export const DIVIDER: CacheEntry = {
  className: 'MatDivider',
  title: 'MatDivider',
  kind: 'component',
  selector: 'mat-divider',
  source: 'src/material/divider/divider.ts',
  sections: ['divider'],
  description: '',
  parts: [],
  states: [],
  variants: [
    { index: 0, name: 'Default', description: null, template: '<mat-divider></mat-divider>', inputs: null },
    { index: 1, name: 'compose mat-divider: ', description: null, template: '<mat-divider></mat-divider>', inputs: null },
    { index: 2, name: 'Second', description: null, template: '<mat-divider inset></mat-divider>', inputs: null },
  ],
  captures: [
    { key: '0', variant: 0, state: null, width: 100, height: 28 },
    { key: '1', variant: 1, state: null, width: 100, height: 28 },
    { key: '2', variant: 2, state: null, width: 100, height: 28 },
  ],
};

/** Writes the capture cache of a kit with one showcased class and one composable set into `dir`; returns the build options. */
export function writeTinyKit(dir: string, themeFile: string): BuildOptions {
  const cache = path.join(dir, 'tmp/figcraft-cache');
  fs.mkdirSync(path.join(cache, 'material/MatDivider'), { recursive: true });
  fs.writeFileSync(path.join(cache, 'material/index.json'), JSON.stringify({ project: 'material', packageName: '@angular/material', root: 'src/material', capturedAt: 'x', entries: [DIVIDER] }));
  const capture = (root: Record<string, unknown>) => JSON.stringify({ tree: { width: 100, height: 28, children: [frame({ fill: { r: 200, g: 200, b: 200, a: 1 }, ...root })] }, dark: {}, decl: {} });
  fs.writeFileSync(path.join(cache, 'material/MatDivider/0.json'), capture({ children: [text('Divider')] }));
  fs.writeFileSync(path.join(cache, 'material/MatDivider/2.json'), capture({ children: [text('Inset')] }));
  fs.writeFileSync(path.join(cache, 'material/MatDivider/1.json'), capture({ name: 'mat-divider', composeRoot: true }));
  // the foundations theme plus the surface roles the page chrome is painted with
  const theme = JSON.parse(fs.readFileSync(themeFile, 'utf8'));
  for (const [mode, c] of [['light', 240], ['dark', 30]] as const)
    for (const role of ['surface-container-low', 'surface-container', 'on-surface-variant']) theme[mode].colors[role] = { r: c, g: c, b: c, a: 1 };
  // the text style the update test applies in the consumer
  Object.assign(theme.light.raw, { '--mat-sys-title-large-font': 'Roboto, sans-serif', '--mat-sys-title-large-line-height': '1.75rem', '--mat-sys-title-large-size': '1.375rem', '--mat-sys-title-large-tracking': '0', '--mat-sys-title-large-weight': '400' });
  fs.writeFileSync(path.join(cache, 'tokens.material.json'), JSON.stringify(theme));
  return {
    workspaceRoot: dir,
    config: parseConfig({ mode: 'kit', docName: 'angular-components', designFile: 'out/kit.figcraft', compose: 'figcraft/compose.json', composition: 'out/kit.composition.json', publish: true }),
    projects: [{ name: 'material', root: 'src/material', packageName: '@angular/material' }],
    compose: { 'mat-divider': { class: 'MatDivider' } },
    forge: { kind: 'none' },
  };
}
