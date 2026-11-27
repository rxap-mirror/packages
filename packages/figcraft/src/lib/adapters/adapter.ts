// The design system a design file binds to. The build only knows tokens, variables, styles and the names of the page
// chrome through this interface; `materialAdapter` is Angular Material + CDK (the `angular-components` kit), the only one
// there is today. A second design system (Bootstrap, a corporate one) brings its own adapter.
import * as path from 'node:path';
import type { Rgba, Theme } from '../model/types';
import { tokenCatalog } from '../tokens/token-catalog';
import { COMP, hexa, SYS, TokenModel, type CompVariable, type Expr, type Paint, type SchemeVariable, type SysVariable, type VarType } from '../tokens/token-model';
import type { TokenRole } from '../tokens/tokens';

/** What the build reads from the kit (the library file the design links). */
export interface KitInfo {
  /** names of the variables the kit publishes */
  variables: Set<string>;
  /** names of the styles the kit publishes */
  styles: Set<string>;
  /** the kit's layers by id (`document.json` `nodes`), for the layers of an instance's variant */
  nodes: Record<string, KitNode>;
}

export interface KitNode {
  id: string;
  name: string;
  type: string;
  children?: string[];
  layout?: { mode?: string };
  child_layout?: { absolute?: boolean; sizing_h?: string; sizing_v?: string };
  transform?: number[];
  prop_refs?: Record<string, string>;
  [k: string]: unknown;
}

/** What the emit layer needs of a token model: which variable, style or literal stands for a captured value. */
export interface TokenBinder {
  /** the raw custom properties of the captured theme (light scheme) */
  readonly raw: Record<string, string>;
  /** the variables of the system collection, from the captured theme (kit mode: the foundations) */
  sysVariables(): SysVariable[];
  /** the component variables registered while the captures were bound, in creation order */
  readonly comp: ReadonlyMap<string, CompVariable>;
  /** the CSS system colours seen in the captures (`color-scheme/canvas`), in the system collection */
  readonly scheme: ReadonlyMap<string, SchemeVariable>;
  readonly stats: { bound: number; heuristic: number; raw: number; numeric: number; conflicts: string[] };
  color(decl: unknown, current: unknown, light: Rgba | null | undefined, dark: Rgba | null | undefined, role: TokenRole): Paint;
  number(decl: unknown, captured: number, type?: VarType): string | null;
  fontRole(decl: unknown): string | null;
  elevation(decl: unknown): string | null;
  evalNumber(expr: Expr | null | undefined): number;
  evalColor(expr: Expr | null | undefined, mode: 'light' | 'dark', current: Expr | null): Rgba | null;
}

export interface TokenInput {
  theme: Theme;
  workspaceRoot: string;
  kit: KitInfo;
  /** called for every kit variable the capture would bind to but the kit does not publish */
  onNotInKit(name: string): void;
}

export interface DesignSystemAdapter {
  readonly name: string;
  /** names of the kit's variable collections: system tokens and component tokens */
  readonly collections: { sys: string; comp: string };
  /** what the kit is, for the overview page: `Angular Material + CDK` */
  readonly kitDescription: string;
  /** the mode of the system collection the pages are drawn in */
  readonly baseMode: string;
  /** kit variables the generated page chrome (sections, overview, notes) is painted with */
  readonly chrome: {
    surface: string;
    surfaceContainerLow: string;
    surfaceContainer: string;
    onSurface: string;
    onSurfaceVariant: string;
  };
  /** kit text styles of the page chrome */
  readonly textStyles: {
    headlineMedium: string;
    titleMedium: string;
    titleSmall: string;
    bodyLarge: string;
    bodyMedium: string;
    bodySmall: string;
    labelMedium: string;
  };
  /**
   * The kit sets whose parts the app lays out differently from the kit's example (width, label, prefix, our padding):
   * their instances take the geometry of the captured parts. Elsewhere the kit folds parts into padding (a radio's
   * circle is a 44px indent), so the app's CSS padding of the same element would be wrong.
   */
  readonly geometrySets: ReadonlySet<string>;
  /** The token model of the capture, restricted to what the kit publishes. */
  createTokens(input: TokenInput): TokenBinder;
}

/** The token model of the capture, restricted to what the kit publishes. */
class KitTokenModel extends TokenModel {
  constructor(
    theme: Theme,
    catalog: ConstructorParameters<typeof TokenModel>[1],
    private readonly kit: KitInfo,
    private readonly onNotInKit: (name: string) => void,
  ) {
    super(theme, catalog);
  }

  override color(decl: unknown, current: unknown, light: Rgba | null | undefined, dark: Rgba | null | undefined, role: TokenRole): Paint {
    const p = super.color(decl, current, light, dark, role);
    if ('var' in p && !this.kit.variables.has(p.var)) {
      this.onNotInKit(p.var);
      return { color: hexa(light as Rgba) };
    }
    return p;
  }

  override number(decl: unknown, captured: number, type?: VarType): string | null {
    const n = super.number(decl, captured, type);
    if (n && !this.kit.variables.has(n)) {
      this.onNotInKit(n);
      return null;
    }
    return n;
  }
}

export const materialAdapter: DesignSystemAdapter = {
  name: 'material',
  collections: { sys: SYS, comp: COMP },
  kitDescription: 'Angular Material + CDK',
  baseMode: 'Light',
  chrome: {
    surface: `color/${SYS}-surface`,
    surfaceContainerLow: `color/${SYS}-surface-container-low`,
    surfaceContainer: `color/${SYS}-surface-container`,
    onSurface: `color/${SYS}-on-surface`,
    onSurfaceVariant: `color/${SYS}-on-surface-variant`,
  },
  textStyles: {
    headlineMedium: `${SYS}-headline-medium`,
    titleMedium: `${SYS}-title-medium`,
    titleSmall: `${SYS}-title-small`,
    bodyLarge: `${SYS}-body-large`,
    bodyMedium: `${SYS}-body-medium`,
    bodySmall: `${SYS}-body-small`,
    labelMedium: `${SYS}-label-medium`,
  },
  geometrySets: new Set([
    // The kit's button keeps the 16px start padding of its icon when `showIcon` hides it (a property cannot change
    // padding): the app's 24px are taken, or a label without an icon sits 8px left of where Material puts it.
    'Compose/button[matButton]',
    'Compose/mat-form-field',
    'Compose/mat-select',
    'Compose/mat-card',
    'Compose/mat-dialog-container',
    'Compose/mat-bottom-sheet-container',
    'Compose/mat-tab-group',
    'Compose/mat-expansion-panel',
    'Compose/mat-list',
    'Compose/mat-list-item',
    'Compose/mat-toolbar',
  ]),
  createTokens({ theme, workspaceRoot, kit, onNotInKit }) {
    return new KitTokenModel(theme, tokenCatalog(path.join(workspaceRoot, 'node_modules/@angular/material')), kit, onNotInKit);
  },
};

const ADAPTERS: Record<string, DesignSystemAdapter> = { [materialAdapter.name]: materialAdapter };

/** The adapter `figcraft.json#adapter` names. */
export function resolveAdapter(name: string): DesignSystemAdapter {
  const a = ADAPTERS[name];
  if (!a) throw new Error(`unknown design-system adapter "${name}" (known: ${Object.keys(ADAPTERS).join(', ')})`);
  return a;
}
