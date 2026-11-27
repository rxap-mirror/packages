// Kit mode: the foundations of the design file. The system collection (`mat-sys`, modes Light and Dark) holds the system
// tokens (`--mat-sys-*`, changed in code with `mat.theme` / `mat.theme-overrides`), the component collection
// (`mat-components`) the component tokens the components use (`--mat-<ns>-<key>`, changed with `mat.<ns>-overrides`);
// text styles `mat-sys-<role>` and effect styles `mat-sys-level<n>`, bound to the type scale variables, and an overview of
// the colours, the type scale and the elevations.
import { SECTION_GAP, SIDE, TOP } from './geometry';
import type { BuildScript } from './script';
import type { BuildContext } from './types';

/** `box-shadow` list to FigCraft drop shadows (`none` and what has no colour: nothing). */
export function parseShadows(css: string | undefined): Record<string, unknown>[] {
  if (!css || css === 'none') return [];
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of css) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts
    .map((p) => {
      const cm = /(rgba?\([^)]*\)|#[0-9a-f]{3,8})/i.exec(p);
      if (!cm) return null;
      const n = cm[1].startsWith('#') ? null : (cm[1].match(/[\d.]+/g) as string[]).map(Number);
      const c = n ? { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 } : { r: 0, g: 0, b: 0, a: 1 };
      const nums = p.replace(cm[1], '').match(/-?[\d.]+(?=px)|(?<![\d.])0(?![\d.])/g)?.map(Number) ?? [];
      const [x = 0, y = 0, blur = 0, spread = 0] = nums;
      return { type: 'dropShadow', color: { r: c.r / 255, g: c.g / 255, b: c.b / 255, a: c.a }, offset: [x, y], radius: blur, spread, visible: true, blend: 'normal' };
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Creates the variables registered since the last call (aliases come first in the maps). */
function emitComponentVariables(bc: BuildContext, s: BuildScript, emitted: Set<string>): void {
  const { sys, comp } = bc.adapter.collections;
  for (const v of bc.tokens.scheme.values()) {
    if (emitted.has(v.name)) continue;
    emitted.add(v.name);
    s.add('variable.create', {
      collection: sys,
      name: v.name,
      type: 'color',
      values: v.values,
      description: `CSS system colour \`${v.css}\`: the browser resolves it per color-scheme (the theme sets html { color-scheme: light dark }).`,
    });
  }
  for (const v of bc.tokens.comp.values()) {
    if (emitted.has(v.name)) continue;
    emitted.add(v.name);
    const ref = s.ref();
    s.add('variable.create', { collection: comp, name: v.name, type: v.type, value: v.value, description: `${v.css} · ${v.mixin}((${v.key}: …))` }, ref);
    s.add('variable.update', { variable: { $ref: ref }, codeSyntax: { WEB: `var(${v.css})` } });
  }
}

/** The first page's variables, styles and overview; call it after every other page was emitted (they register component tokens). */
export function emitFoundations(bc: BuildContext, s: BuildScript): void {
  const { sys, comp } = bc.adapter.collections;
  const light = bc.adapter.baseMode;
  const hint = (css: string) => `${css} · mat.theme-overrides((${css.replace(new RegExp(`^--${sys}-`), '')}: …))`;
  s.add('variable.createCollection', { name: sys, modes: [light, 'Dark'] });
  const sysVars = bc.tokens.sysVariables();
  for (const v of sysVars) {
    const ref = s.ref();
    const params: Record<string, unknown> = { collection: sys, name: v.name, type: v.type, description: hint(v.css) };
    if (v.values) params['values'] = v.values;
    else params['value'] = v.value;
    s.add('variable.create', params, ref);
    s.add('variable.update', { variable: { $ref: ref }, codeSyntax: { WEB: `var(${v.css})` } });
  }
  s.add('variable.createCollection', { name: comp, modes: ['Default'] });
  emitComponentVariables(bc, s, new Set());

  // Text styles, their fields bound to the type scale variables.
  const raw = bc.tokens.raw;
  const roleKey = new RegExp(`^--${sys}-((?:display|headline|title|body|label)-(?:large|medium|small))-size$`);
  const roles = [...new Set(Object.keys(raw).map((k) => roleKey.exec(k)?.[1]).filter((x): x is string => !!x))];
  const byName = new Map(sysVars.map((v) => [v.name, v]));
  const weightName = (w: number) => ({ 100: 'Thin', 300: 'Light', 400: 'Regular', 500: 'Medium', 700: 'Bold', 900: 'Black' })[Math.round(w / 100) * 100 as 100] ?? 'Regular';
  const textStyles = roles.map((role) => {
    const g = (f: string) => byName.get(`typescale/${sys}-${role}-${f}`)?.value;
    const value = { fontFamily: g('font') || 'Roboto', fontStyle: weightName((g('weight') as number) ?? 400), fontSize: g('size') as number, lineHeight: g('line-height') as number, letterSpacing: round2((g('tracking') as number) ?? 0) };
    const ref = s.ref();
    s.add('style.create', { type: 'text', name: `${sys}-${role}`, value, description: `font: var(--${sys}-${role})` }, ref);
    for (const [field, f] of [['fontSize', 'size'], ['lineHeight', 'line-height'], ['letterSpacing', 'tracking'], ['fontFamily', 'font']]) {
      if (byName.has(`typescale/${sys}-${role}-${f}`)) s.add('style.bind', { style: { $ref: ref }, field, variable: `typescale/${sys}-${role}-${f}` });
    }
    return { role, value };
  });
  const levelKey = new RegExp(`^--${sys}-level\\d$`);
  const levels = Object.keys(raw).filter((k) => levelKey.test(k)).sort();
  for (const k of levels) {
    const effects = parseShadows(raw[k]);
    if (effects.length) s.add('style.create', { type: 'effect', name: k.slice(2), value: effects, description: `box-shadow: var(${k})` });
  }

  // Overview.
  const sec = s.ref();
  const cols = 6;
  const sw = 200;
  const sh = 96;
  const colors = sysVars.filter((v) => v.type === 'color');
  const rows = Math.ceil(colors.length / cols);
  const colorH = TOP + rows * (sh + 64) + SIDE;
  const onSurface = { $var: bc.adapter.chrome.onSurface };
  const labelStyle = bc.adapter.textStyles.labelMedium;
  s.add('node.create', { type: 'section', x: 0, y: 0, width: SIDE * 2 + cols * (sw + 24), height: colorH, name: `Color (${sys})`, select: false }, sec);
  colors.forEach((v, i) => {
    const x = SIDE + (i % cols) * (sw + 24);
    const y = TOP + Math.floor(i / cols) * (sh + 64);
    s.add('node.create', { type: 'rectangle', parent: { $ref: sec }, x, y, width: sw, height: sh, name: v.css.slice(2), props: { fill: { $var: v.name }, cornerRadius: 12, stroke: { $var: `color/${sys}-outline-variant` }, strokeWeight: 1 }, select: false });
    const t = s.ref();
    s.add('node.create', { type: 'text', parent: { $ref: sec }, x, y: y + sh + 8, text: v.css.slice(2), props: { fill: onSurface }, select: false }, t);
    s.add('style.apply', { ids: [{ $ref: t }], style: labelStyle });
  });
  const typeY = colorH + SECTION_GAP;
  const typeH = TOP + textStyles.reduce((a, t) => a + t.value.lineHeight + 24, 0) + SIDE;
  const tsec = s.ref();
  s.add('node.create', { type: 'section', x: 0, y: typeY, width: 1200, height: typeH, name: `Typography (${sys})`, select: false }, tsec);
  let ty = TOP;
  for (const t of textStyles) {
    const ref = s.ref();
    s.add('node.create', { type: 'text', parent: { $ref: tsec }, x: SIDE, y: ty, text: `${sys}-${t.role} · ${t.value.fontSize}/${t.value.lineHeight}`, props: { fill: onSurface }, select: false }, ref);
    s.add('style.apply', { ids: [{ $ref: ref }], style: `${sys}-${t.role}` });
    ty += t.value.lineHeight + 24;
  }
  const esec = s.ref();
  s.add('node.create', { type: 'section', x: 0, y: typeY + typeH + SECTION_GAP, width: SIDE * 2 + levels.length * 184, height: TOP + 120 + SIDE + 40, name: `Elevation (${sys})`, select: false }, esec);
  levels.forEach((k, i) => {
    const ref = s.ref();
    s.add('node.create', { type: 'rectangle', parent: { $ref: esec }, x: SIDE + i * 184, y: TOP, width: 160, height: 120, name: k.slice(2), props: { fill: { $var: bc.adapter.chrome.surface }, cornerRadius: 12 }, select: false }, ref);
    if (parseShadows(raw[k]).length) s.add('style.apply', { ids: [{ $ref: ref }], style: k.slice(2) });
    const t = s.ref();
    s.add('node.create', { type: 'text', parent: { $ref: esec }, x: SIDE + i * 184, y: TOP + 132, text: k.slice(2), props: { fill: onSurface }, select: false }, t);
    s.add('style.apply', { ids: [{ $ref: t }], style: labelStyle });
  });
}
