// Reads, per serialized element, the CSS declaration that wins for the properties the library binds to
// tokens (colours, radius, shadow, typography), through the Chrome DevTools Protocol's matched styles.
// The values keep their `var(--mat-<component>-<token>, var(--mat-sys-<role>))` chains, which the builder
// turns into FigCraft variables named like the code.
import { SYSTEM_COLOR } from '../tokens/system-color';
import type { PwPage } from './playwright-types';

/** CSS declarations of one rule or inline style as the protocol reports them. */
export interface CdpStyle {
  cssProperties?: { name: string; value?: string; important?: boolean; disabled?: boolean; parsedOk?: boolean }[];
}

/** The declared values of one element: only properties whose winning value is a token chain or a system colour. */
export interface DeclaredEntry {
  [property: string]: unknown;
  /** fill, stroke per SVG element in document order (the order serialize-dom.js inlines them) */
  svg?: (string | null)[];
  svgColor?: string;
  /** the font the browser really drew the text with */
  platformFont?: string;
}

/** `data-fc-id` -> declared values */
export type Declarations = Record<string, DeclaredEntry>;

export const FRAME_PROPS = [
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'box-shadow',
];
export const TEXT_PROPS = ['color', 'font-size', 'line-height', 'font-weight', 'letter-spacing', 'font-family', 'font'];
const INHERITED = new Set([...TEXT_PROPS, 'fill', 'stroke']);
const SHORTHANDS: Record<string, string[]> = {
  'background-color': ['background'],
  'border-top-color': ['border-top', 'border-color', 'border'],
  'border-right-color': ['border-right', 'border-color', 'border'],
  'border-bottom-color': ['border-bottom', 'border-color', 'border'],
  'border-left-color': ['border-left', 'border-color', 'border'],
  'border-top-left-radius': ['border-radius'],
  'border-top-right-radius': ['border-radius'],
  'border-bottom-right-radius': ['border-radius'],
  'border-bottom-left-radius': ['border-radius'],
  'font-size': ['font'],
  'line-height': ['font'],
  'font-weight': ['font'],
  'font-family': ['font'],
};

/** The winning declared value of `prop` in one list of style sources (highest priority last). */
export function winning(styles: CdpStyle[], prop: string): string | undefined {
  for (const important of [true, false]) {
    for (let i = styles.length - 1; i >= 0; i--) {
      const props = styles[i]?.cssProperties ?? [];
      for (let j = props.length - 1; j >= 0; j--) {
        const p = props[j];
        if (p.name !== prop || p.disabled || p.parsedOk === false) continue;
        if (!!p.important !== important) continue;
        if (p.value === undefined) continue;
        return p.value;
      }
    }
  }
  return undefined;
}

/** Style sources of a node, lowest priority first: matched rules, then the inline style. */
export const sourcesOf = (m: any): CdpStyle[] =>
  [...(m.matchedCSSRules ?? []).map((r: any) => r.rule.style), m.inlineStyle].filter(Boolean);

/** The declaration of `prop` on an element: its own, else (for inherited properties) the nearest ancestor's. */
export function resolve(prop: string, own: CdpStyle[], inherited: CdpStyle[][]): string | undefined {
  const chain = [own, ...(INHERITED.has(prop) ? inherited : [])];
  for (const styles of chain) {
    for (const name of [prop, ...(SHORTHANDS[prop] ?? [])]) {
      const v = winning(styles, name);
      if (v === undefined || v === '') continue;
      if (name !== prop && !/var\(|color-mix\(/.test(v)) continue; // a literal shorthand: nothing to bind
      return name === prop ? v : `${name}: ${v}`;
    }
  }
  return undefined;
}

/** Whether a declared value is worth keeping: a token chain, a mix, `currentcolor` or a CSS system colour. */
export const bindable = (v: string | undefined): v is string =>
  v !== undefined && (/var\(|color-mix\(|currentcolor/i.test(v) || SYSTEM_COLOR.test(v.trim()));

/** The declarations behind every `[data-fc-id]` element of the page (call after `__fcSerialize`). */
export async function declarations(page: PwPage): Promise<Declarations> {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: false });
    const { nodeIds } = await client.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-fc-id]' });
    const out: Declarations = {};
    const cache = new Map<number, any>();
    const parents = new Map<number, number>();
    const index = (n: any): void => (n.children ?? []).forEach((c: any) => (parents.set(c.nodeId, n.nodeId), index(c)));
    index(root);
    const matched = async (nodeId: number) => {
      if (!cache.has(nodeId)) cache.set(nodeId, await client.send('CSS.getMatchedStylesForNode', { nodeId }));
      return cache.get(nodeId);
    };

    async function readNode(nodeId: number): Promise<void> {
      const { attributes } = await client.send('DOM.getAttributes', { nodeId });
      const attrs: Record<string, string> = {};
      for (let i = 0; i < attributes.length; i += 2) attrs[attributes[i]] = attributes[i + 1];
      const fcId = attrs['data-fc-id'];
      const { node } = await client.send('DOM.describeNode', { nodeId, depth: -1 });
      const m = await matched(nodeId);
      let own = sourcesOf(m);
      let inherited: CdpStyle[][] = (m.inherited ?? []).map(sourcesOf);
      // Materialized pseudo-elements carry literal inline copies; their rules sit on the parent element.
      if (attrs['data-fc-pseudo']) {
        const pseudo = attrs['data-fc-pseudo'].endsWith('::before') ? 'before' : 'after';
        const parentId = parents.get(nodeId);
        if (!parentId) return;
        const pm = await matched(parentId);
        const pe = (pm.pseudoElements ?? []).find((p: any) => p.pseudoType === pseudo);
        own = pe ? pe.matches.map((x: any) => x.rule.style) : [];
        inherited = [sourcesOf(pm), ...(pm.inherited ?? []).map(sourcesOf)];
      }
      const entry: DeclaredEntry = {};
      for (const prop of [...FRAME_PROPS, ...TEXT_PROPS]) {
        let v = resolve(prop, own, inherited);
        // `var(--mat-icon-color, inherit)`: unset, the token falls back to what the parent declares.
        for (let i = 0; v !== undefined && /inherit\)?\s*$/.test(v) && i < inherited.length; i++) {
          v = resolve(prop, inherited[i], inherited.slice(i + 1));
        }
        if (bindable(v)) entry[prop] = v;
      }
      if (node.nodeName.toLowerCase() === 'svg') {
        // fill/stroke per SVG element, in document order (the same order serialize-dom.js inlines them).
        const ids = [nodeId, ...(await client.send('DOM.querySelectorAll', { nodeId, selector: '*' })).nodeIds];
        const svg: (string | null)[] = [];
        for (const id of ids) {
          const sm = await matched(id);
          const s = sourcesOf(sm);
          const inh = (sm.inherited ?? []).map(sourcesOf);
          svg.push(resolve('fill', s, inh) ?? null, resolve('stroke', s, inh) ?? null);
        }
        if (!svg.every((x) => !x || !/var\(|color-mix\(|currentcolor/i.test(x))) {
          entry.svg = svg;
          entry.svgColor = resolve('color', own, inherited);
        }
      }
      // The font the browser really drew the text with (a generic `sans-serif` or a missing `Arial` resolve to an
      // installed face); the builder uses it when the declared family isn't available to FigCraft.
      if ((node.children ?? []).some((c: any) => c.nodeType === 3 && c.nodeValue.trim())) {
        const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId });
        const main = [...(fonts ?? [])].sort((a: any, b: any) => b.glyphCount - a.glyphCount)[0];
        if (main) entry.platformFont = main.familyName;
      }
      if (Object.keys(entry).length) out[fcId] = entry;
    }

    for (const nodeId of nodeIds) {
      try {
        await readNode(nodeId);
      } catch {
        // A node the protocol can't match (detached, inside a closed shadow root): it keeps literal colours.
      }
    }
    return out;
  } finally {
    await client.detach().catch(() => undefined);
  }
}
