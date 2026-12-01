import type { StepRef } from '../io/figcraft-cli';
import { hexa } from '../tokens/token-model';
import { applyStyle, darkOf, declOf, paint, paintOf, parseExprSafe, useVar } from './emit-common';
import type { BuildScript } from './script';
import type { BuildContext, BuildLayer, LayerCtx } from './types';

/**
 * The family FigCraft lays the text out with: the captured one when it is installed, else the platform font the
 * browser drew it with, else the one fontconfig substitutes. What was replaced or is missing goes into the report.
 */
export function fontFamily(bc: BuildContext, layer: { fontFamily?: string; [k: string]: unknown }, decl: { platformFont?: string }): string {
  const family = layer.fontFamily as string;
  if (bc.fonts.has(family)) return family;
  const key = `${family} -> ${decl.platformFont}`;
  if (decl.platformFont && bc.fonts.has(decl.platformFont)) {
    bc.report.fontFallbacks[key] = (bc.report.fontFallbacks[key] ?? 0) + 1;
    return decl.platformFont;
  }
  const matched = bc.fontMatch(family);
  if (matched && bc.fonts.has(matched)) {
    const via = `${family} -> ${matched} (fc-match)`;
    bc.report.fontFallbacks[via] = (bc.report.fontFallbacks[via] ?? 0) + 1;
    return matched;
  }
  bc.report.missingFonts[family] = (bc.report.missingFonts[family] ?? 0) + 1;
  return family;
}

/**
 * A text layer, then its styled ranges (a paragraph with <b> or <code> runs is one layer, see `richText` in
 * serialize-dom.js). Ranges come last, so the text style applied to the whole layer stays below them.
 */
export function emitText(bc: BuildContext, s: BuildScript, layer: BuildLayer, parent: StepRef | undefined, ctx: LayerCtx): StepRef {
  const ref = emitTextLayer(bc, s, layer, parent, ctx);
  for (const r of layer['ranges'] ?? []) {
    const style: Record<string, unknown> = {
      start: r.start,
      end: r.end,
      fontFamily: fontFamily(bc, { fontFamily: r.fontFamily }, {}),
      fontStyle: r.fontStyle,
      fontSize: r.fontSize,
      textDecoration: r.textDecoration,
    };
    if (r.color) style['textFills'] = [{ type: 'solid', color: hexa(r.color) }];
    s.add('text.style', { id: ref, ...style });
  }
  return ref;
}

function emitTextLayer(bc: BuildContext, s: BuildScript, layer: BuildLayer, parent: StepRef | undefined, ctx: LayerCtx): StepRef {
  const d = darkOf(ctx, layer.fcId);
  const decl = declOf(ctx, layer.fcId);
  const ref = s.ref();
  const props: Record<string, unknown> = {
    fontFamily: fontFamily(bc, layer, decl),
    fontStyle: layer['fontStyle'],
    fontSize: layer['fontSize'],
    letterSpacing: layer['letterSpacing'],
    textAlign: layer['textAlign'],
    textCase: layer['textCase'],
    textDecoration: layer['textDecoration'],
  };
  if (typeof layer['lineHeight'] === 'number') props['lineHeight'] = layer['lineHeight'];
  const color = paint(bc, ctx, layer['placeholder'] ? undefined : decl['color'], undefined, layer['color'], layer['placeholder'] ? d.placeholder : d.text, 'text');
  props['fill'] = paintOf(bc, s, color);
  if (layer['wrap']) {
    props['textAutoResize'] = 'height';
    props['width'] = (layer.width as number) + 1;
  }
  s.add(
    'node.create',
    { type: 'text', parent, x: layer.x, y: layer.y, text: layer['characters'], name: layer.name, props, select: false },
    ref,
  );
  if (layer['prop'] && ctx.compose) (ctx.compose.text[layer['prop']] ??= []).push(ref);
  if (color.var && color.opacity < 0.999) s.add('fill.set', { ids: [{ $ref: ref }], index: 0, opacity: color.opacity });
  if (layer['placeholder']) return { $ref: ref };
  // Typography: the `font: var(--mat-sys-<role>)` shorthand becomes the kit's text style, component tokens become
  // bindings to the kit's variables.
  const tokens = bc.tokens;
  const field = (p: string): string | undefined => {
    const v = decl[p];
    return typeof v === 'string' && v && !/^font:/.test(v) ? v : undefined;
  };
  const role = tokens.fontRole(decl['font'] ?? decl['font-size']);
  const roleValue = (suffix: string) => (role ? tokens.evalNumber(parseExprSafe(`var(--${role}-${suffix})`)) : NaN);
  const roleSize = roleValue('size');
  const roleWeight = roleValue('weight');
  const roleTracking = roleValue('tracking');
  const roleLine = roleValue('line-height');
  const roleFont = role
    ? String(tokens.raw[`--${role}-font`] ?? '')
        .split(',')[0]
        .replace(/["']/g, '')
        .trim()
    : '';
  if (
    role &&
    Math.abs(roleSize - layer['fontSize']) < 0.05 &&
    Math.abs(roleWeight - (layer['fontWeight'] ?? 400)) < 1 &&
    Math.abs(roleTracking - (layer['letterSpacing'] ?? 0)) < 0.05 &&
    (typeof layer['lineHeight'] !== 'number' || Math.abs(roleLine - layer['lineHeight']) < 0.5) &&
    roleFont === props['fontFamily'] &&
    !['font-size', 'line-height', 'letter-spacing', 'font-family', 'font-weight'].some(field) &&
    applyStyle(bc, s, [{ $ref: ref }], role)
  ) {
    s.add('node.set', { ids: [{ $ref: ref }], props: { fill: paintOf(bc, s, color) } });
    return { $ref: ref };
  }
  const binds: [string, string | null][] = [
    ['fontSize', tokens.number(field('font-size'), layer['fontSize'])],
    ['lineHeight', typeof layer['lineHeight'] === 'number' ? tokens.number(field('line-height'), layer['lineHeight']) : null],
    ['letterSpacing', tokens.number(field('letter-spacing'), layer['letterSpacing'])],
    ['fontWeight', tokens.number(field('font-weight'), layer['fontWeight'])],
    ['fontFamily', field('font-family') ? tokens.number(field('font-family'), NaN, 'string') : null],
  ];
  for (const [f, variable] of binds)
    if (variable) {
      useVar(bc, s, variable);
      s.add('variable.bind', { ids: [{ $ref: ref }], field: f, variable });
    }
  return { $ref: ref };
}
