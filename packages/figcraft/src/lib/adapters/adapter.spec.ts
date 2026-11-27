import type { Theme } from '../model/types';
import { materialAdapter, resolveAdapter, type KitInfo } from './adapter';

const rgb = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a });
const theme: Theme = {
  light: {
    colors: { surface: rgb(255, 255, 255), primary: rgb(10, 20, 200) },
    raw: { '--mat-sys-corner-medium': '12px' },
  },
  dark: {
    colors: { surface: rgb(0, 0, 0), primary: rgb(150, 160, 255) },
    raw: { '--mat-sys-corner-medium': '12px' },
  },
};
const kit = (variables: string[], styles: string[] = []): KitInfo => ({ variables: new Set(variables), styles: new Set(styles), nodes: {} });

describe('materialAdapter', () => {
  it('names the collections, the page chrome variables and the text styles of the Material kit', () => {
    expect(materialAdapter.name).toBe('material');
    expect(materialAdapter.collections).toEqual({ sys: 'mat-sys', comp: 'mat-components' });
    expect(materialAdapter.baseMode).toBe('Light');
    expect(materialAdapter.kitDescription).toBe('Angular Material + CDK');
    expect(materialAdapter.chrome).toEqual({
      surface: 'color/mat-sys-surface',
      surfaceContainerLow: 'color/mat-sys-surface-container-low',
      surfaceContainer: 'color/mat-sys-surface-container',
      onSurface: 'color/mat-sys-on-surface',
      onSurfaceVariant: 'color/mat-sys-on-surface-variant',
    });
    expect(materialAdapter.textStyles.headlineMedium).toBe('mat-sys-headline-medium');
    expect(materialAdapter.textStyles.bodySmall).toBe('mat-sys-body-small');
  });

  it('lists the kit sets whose instances take the captured geometry', () => {
    expect(materialAdapter.geometrySets.has('Compose/mat-form-field')).toBe(true);
    expect(materialAdapter.geometrySets.has('Compose/mat-checkbox')).toBe(false);
  });

  it('binds colours to the kit variables the CSS declares', () => {
    const notInKit: string[] = [];
    const tokens = materialAdapter.createTokens({ theme, workspaceRoot: '/nonexistent', kit: kit(['color/mat-sys-surface']), onNotInKit: (n) => notInKit.push(n) });
    expect(tokens.color('var(--mat-sys-surface)', undefined, rgb(255, 255, 255), rgb(0, 0, 0), 'fill')).toEqual({ var: 'color/mat-sys-surface', opacity: 1 });
    expect(notInKit).toEqual([]);
  });

  it('falls back to the literal colour and reports a variable the kit does not publish', () => {
    const notInKit: string[] = [];
    const tokens = materialAdapter.createTokens({ theme, workspaceRoot: '/nonexistent', kit: kit([]), onNotInKit: (n) => notInKit.push(n) });
    expect(tokens.color('var(--mat-sys-primary)', undefined, rgb(10, 20, 200), rgb(150, 160, 255), 'fill')).toEqual({ color: '#0A14C8' });
    expect(notInKit).toEqual(['color/mat-sys-primary']);
  });

  it('drops a numeric binding the kit does not publish and reports it', () => {
    const notInKit: string[] = [];
    const missing = materialAdapter.createTokens({ theme, workspaceRoot: '/nonexistent', kit: kit([]), onNotInKit: (n) => notInKit.push(n) });
    expect(missing.number('var(--mat-sys-corner-medium)', 12)).toBeNull();
    expect(notInKit).toEqual(['shape/mat-sys-corner-medium']);
    const present = materialAdapter.createTokens({ theme, workspaceRoot: '/nonexistent', kit: kit(['shape/mat-sys-corner-medium']), onNotInKit: () => undefined });
    expect(present.number('var(--mat-sys-corner-medium)', 12)).toBe('shape/mat-sys-corner-medium');
  });
});

describe('resolveAdapter', () => {
  it('finds the built-in adapter by name', () => {
    expect(resolveAdapter('material')).toBe(materialAdapter);
  });
  it('fails for an unknown one', () => {
    expect(() => resolveAdapter('bootstrap')).toThrow(/unknown design-system adapter "bootstrap"/);
  });
});
