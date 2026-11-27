import type { Rgba } from '../model/types';
import type { TokenRole } from '../tokens/tokens';
import { hexa, parseExpr, type Expr } from '../tokens/token-model';
import type { Script, StepRef, VarRef } from '../io/figcraft-cli';
import type { BuildContext, DarkColors, LayerCtx } from './types';

/** A paint as the emit layer carries it: a kit variable (with the opacity it applies) or a literal colour. */
export interface BoundPaint {
  var?: string;
  color?: string;
  opacity: number;
}

/**
 * Kit variables are copied into the file (linked, read-only) the first time a layer uses them; after that, layers
 * refer to them by name like local variables.
 */
export function useVar(bc: BuildContext, s: Script, name: string): VarRef {
  // In the kit itself the variables are local: nothing to import.
  if (!bc.localKit && !bc.imported.has(name)) {
    bc.imported.add(name);
    s.add('library.importVariable', { library: bc.kitName, variable: name });
  }
  return { $var: name };
}

/** Styles are applied through the library every time; false when the kit has no such style. */
export function applyStyle(bc: BuildContext, s: Script, ids: StepRef[], style: string): boolean {
  if (!bc.kit.styles.has(style)) return false;
  if (bc.localKit) s.add('style.apply', { ids, style });
  else s.add('library.applyStyle', { library: bc.kitName, style, ids });
  return true;
}

export const paintOf = (bc: BuildContext, s: Script, p: BoundPaint): VarRef | string | undefined => (p.var ? useVar(bc, s, p.var) : p.color);

export function rawColor(bc: BuildContext, owner: string, c: Rgba): void {
  (bc.report.rawColors[owner] ??= new Set()).add(hexa(c));
}

/** The paint of a layer; a colour of our own CSS that no token renders is reported per class. */
export function paint(
  bc: BuildContext,
  ctx: Pick<LayerCtx, 'owner'>,
  decl: unknown,
  current: unknown,
  light: Rgba | null | undefined,
  dark: Rgba | null | undefined,
  role: TokenRole,
): BoundPaint {
  const p = bc.tokens.color(decl, current, light, dark, role);
  if ('color' in p) {
    rawColor(bc, ctx.owner, light as Rgba);
    return { color: p.color, opacity: 1 };
  }
  return { var: p.var, opacity: p.opacity };
}

export function parseExprSafe(v: unknown): Expr | null {
  try {
    return parseExpr(v);
  } catch {
    return null;
  }
}

/** The dark-scheme colours and declared tokens the capture recorded for a layer. */
export const darkOf = (ctx: LayerCtx, fcId: string | undefined): DarkColors => ((fcId !== undefined && (ctx.dark?.[fcId] as DarkColors | undefined)) || {}) as DarkColors;
/** The declared token chains of one element (`declared.ts`): CSS properties as strings, plus the fields of svg and text. */
export interface DeclValues {
  [property: string]: unknown;
  svg?: (string | null)[];
  svgColor?: string;
  platformFont?: string;
}
export const declOf = (ctx: LayerCtx, fcId: string | undefined): DeclValues => ((fcId !== undefined && ctx.decl?.[fcId]) || {}) as DeclValues;
