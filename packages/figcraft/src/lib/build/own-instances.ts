// Instances of the app's own components (decision 6): a captured host of an own component is matched to the variant of its
// set that looks most like it. The DOM does not carry the Angular input values, so the match is structural: the layers of the
// host and of every captured variant, depth first, by type and name; the text content is left out (differing texts become
// overrides). Pure; the build calls it with what `readCapture` returns.
import type { BuildLayer } from './types';

/** Below this share of matching layers the instance is reported by `verify` as `instance-mismatch`. */
export const MISMATCH_BELOW = 0.8;

export interface OwnVariant {
  /** the capture key of the variant (`<variant>/<state>`...) */
  key: string;
  /** the layers inside the captured root host */
  tree: BuildLayer[];
  width?: number;
  height?: number;
}

export interface VariantMatch {
  key: string;
  /** 0..1: how much of the structure matches */
  score: number;
  /** the structure is the same (score 1) */
  exact: boolean;
}

/** The layers depth first as `type:name`, without their text content. */
export function shapeOf(layers: BuildLayer[] | undefined, out: string[] = []): string[] {
  for (const l of layers ?? []) {
    out.push(`${l.type}:${l.name ?? ''}`);
    shapeOf(l.children, out);
  }
  return out;
}

/** The text contents depth first. */
export function textsOf(layers: BuildLayer[] | undefined, out: string[] = []): string[] {
  for (const l of layers ?? []) {
    if (l.type === 'text') out.push(String(l['characters'] ?? ''));
    textsOf(l.children, out);
  }
  return out;
}

/** Length of the longest common subsequence. */
function lcs(a: string[], b: string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const cur = [0];
    for (let j = 0; j < b.length; j++) cur[j + 1] = x === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]);
    prev = cur;
  }
  return prev[b.length];
}

/** The variant whose structure is closest to the host; a tie goes to the closer size. Undefined without variants. */
export function bestVariant(host: BuildLayer[], variants: OwnVariant[], size?: { width: number; height: number }): VariantMatch | undefined {
  const shape = shapeOf(host);
  let best: (VariantMatch & { distance: number }) | undefined;
  for (const v of variants) {
    const other = shapeOf(v.tree);
    const longest = Math.max(shape.length, other.length);
    const score = longest ? lcs(shape, other) / longest : 1;
    const distance = size ? Math.abs((v.width ?? size.width) - size.width) + Math.abs((v.height ?? size.height) - size.height) : 0;
    if (!best || score > best.score || (score === best.score && distance < best.distance)) best = { key: v.key, score, exact: score === 1, distance };
  }
  return best && { key: best.key, score: best.score, exact: best.exact };
}

/** The texts of the host that differ from the variant's, by position; undefined when the counts differ. */
export function textOverrides(variantTexts: string[], hostTexts: string[]): { index: number; characters: string }[] | undefined {
  if (variantTexts.length !== hostTexts.length) return undefined;
  return hostTexts.flatMap((characters, index) => (characters === variantTexts[index] ? [] : [{ index, characters }]));
}

interface Flat {
  token: string;
  /** index among the texts, for a text layer */
  text?: number;
  characters?: string;
}

function flatten(layers: BuildLayer[] | undefined, out: Flat[] = [], counter = { n: 0 }): Flat[] {
  for (const l of layers ?? []) {
    if (l.type === 'text') out.push({ token: `${l.type}:${l.name ?? ''}`, text: counter.n++, characters: String(l['characters'] ?? '') });
    else out.push({ token: `${l.type}:${l.name ?? ''}` });
    flatten(l.children, out, counter);
  }
  return out;
}

/**
 * The texts of the host that differ from the variant's, paired by aligning the two layer lists (the longest common
 * subsequence of type and name), so a host that shows one text less or more than the variant still gets the overrides of
 * the texts both have. `index` is the position among the texts of the variant (the order `node.find` returns them in);
 * `unpaired` counts the texts of the host that have no counterpart (they cannot be shown by an instance).
 */
export function alignTextOverrides(variant: BuildLayer[], host: BuildLayer[]): { overrides: { index: number; characters: string }[]; unpaired: number } {
  const a = flatten(variant);
  const b = flatten(host);
  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i][j] = a[i].token === b[j].token ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const overrides: { index: number; characters: string }[] = [];
  let paired = 0;
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i].token === b[j].token) {
      if (a[i].text !== undefined && b[j].text !== undefined) {
        paired++;
        if (a[i].characters !== b[j].characters) overrides.push({ index: a[i].text as number, characters: b[j].characters as string });
      }
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return { overrides, unpaired: b.filter((x) => x.text !== undefined).length - paired };
}
