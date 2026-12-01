/** The CSS `background-*` properties the capture records for a layer. */
export interface BackgroundSpec {
  size?: string;
  position?: string;
  repeat?: string;
}

/** An SVG file drawn into a w x h box (its viewBox scaled by `ratio`, a preserveAspectRatio value). */
export function sizedSvg(svg: string, w: number, h: number, ratio: string): string {
  return svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*(["'])[^"']*\2/g, '');
    if (!/viewBox\s*=/.test(a)) {
      const vw = /width\s*=\s*["']([\d.]+)/.exec(attrs)?.[1];
      const vh = /height\s*=\s*["']([\d.]+)/.exec(attrs)?.[1];
      if (vw && vh) a += ` viewBox="0 0 ${vw} ${vh}"`;
    }
    a = a.replace(/\spreserveAspectRatio\s*=\s*(["'])[^"']*\1/, '');
    return `<svg${a} width="${w}" height="${h}" preserveAspectRatio="${ratio}">`;
  });
}

/**
 * A CSS background image drawn into a w x h box the way the browser lays it out: `background-size` (cover,
 * contain, auto, lengths, percentages), `background-position` and `background-repeat`. Returns one SVG holding a
 * nested <svg> per tile.
 */
export function backgroundSvg(svg: string, w: number, h: number, bg: BackgroundSpec): string {
  const open = /<svg\b([^>]*)>/.exec(svg);
  if (!open) return sizedSvg(svg, w, h, 'xMidYMid meet');
  const attrs = open[1];
  const num = (re: RegExp) => Number(re.exec(attrs)?.[1]);
  const vb = /viewBox\s*=\s*["']([^"']+)["']/
    .exec(attrs)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  let iw = num(/\swidth\s*=\s*["']([\d.]+)/);
  let ih = num(/\sheight\s*=\s*["']([\d.]+)/);
  if (!(iw > 0 && ih > 0) && vb?.length === 4) [iw, ih] = [vb[2], vb[3]];
  if (!(iw > 0 && ih > 0)) [iw, ih] = [w, h];
  const viewBox = vb?.length === 4 ? vb.join(' ') : `0 0 ${iw} ${ih}`;
  const inner = svg.slice(open.index + open[0].length).replace(/<\/svg>\s*$/, '');

  // Tile size.
  const size = String(bg.size ?? 'auto').split(',')[0].trim();
  let tw: number;
  let th: number;
  if (size === 'cover' || size === 'contain') {
    const k = (size === 'cover' ? Math.max : Math.min)(w / iw, h / ih);
    [tw, th] = [iw * k, ih * k];
  } else {
    const [sx = 'auto', sy = 'auto'] = size.split(/\s+/);
    const len = (v: string, box: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * box : parseFloat(v));
    tw = sx === 'auto' ? NaN : len(sx, w);
    th = sy === 'auto' ? NaN : len(sy, h);
    if (Number.isNaN(tw) && Number.isNaN(th)) [tw, th] = [iw, ih];
    else if (Number.isNaN(tw)) tw = (th * iw) / ih;
    else if (Number.isNaN(th)) th = (tw * ih) / iw;
  }
  // Position of the first tile (percentages place the tile's point on the box's point).
  const [px = '0%', py = '0%'] = String(bg.position ?? '0% 0%').split(',')[0].trim().split(/\s+/);
  const pos = (v: string, box: number, t: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * (box - t) : parseFloat(v) || 0);
  const ox = pos(px, w, tw);
  const oy = pos(py, h, th);
  // Repeat per axis.
  const rep = String(bg.repeat ?? 'repeat').split(',')[0].trim().split(/\s+/);
  const [rx, ry] =
    rep.length === 2
      ? rep.map((r) => r !== 'no-repeat')
      : rep[0] === 'repeat-x'
        ? [true, false]
        : rep[0] === 'repeat-y'
          ? [false, true]
          : rep[0] === 'no-repeat'
            ? [false, false]
            : [true, true];
  const starts = (o: number, t: number, box: number, r: boolean): number[] => {
    if (!r || !(t > 0.5)) return [o];
    const out: number[] = [];
    for (let v = o - Math.ceil(o / t) * t; v < box && out.length < 200; v += t) out.push(v);
    return out;
  };
  const xs = starts(ox, tw, w, rx);
  const ys = starts(oy, th, h, ry);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const tiles = ys.flatMap((y) =>
    xs.map(
      (x) => `<svg x="${r2(x)}" y="${r2(y)}" width="${r2(tw)}" height="${r2(th)}" viewBox="${viewBox}" preserveAspectRatio="none">${inner}</svg>`,
    ),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${tiles.join('')}</svg>`;
}
