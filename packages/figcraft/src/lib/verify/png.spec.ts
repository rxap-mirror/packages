import * as zlib from 'node:zlib';
import { decodePng, encodePng, Raster } from './png';

const crcTable = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc(body));
  return Buffer.concat([head, body, tail]);
};
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ihdr = (w: number, h: number, depth: number, colorType: number, interlace = 0) => {
  const d = Buffer.alloc(13);
  d.writeUInt32BE(w, 0);
  d.writeUInt32BE(h, 4);
  d[8] = depth;
  d[9] = colorType;
  d[12] = interlace;
  return chunk('IHDR', d);
};

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Builds a PNG from pixel rows with the given filter type per row (forward filter, so decode must invert it). */
function build(rows: number[][], bpp: number, colorType: number, filters: number[]): Buffer {
  const w = rows[0].length / bpp;
  const raw: number[] = [];
  rows.forEach((row, y) => {
    const f = filters[y % filters.length];
    raw.push(f);
    row.forEach((x, i) => {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = y > 0 ? rows[y - 1][i] : 0;
      const c = y > 0 && i >= bpp ? rows[y - 1][i - bpp] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][f];
      raw.push((x - pred) & 255);
    });
  });
  return Buffer.concat([SIG, ihdr(w, rows.length, 8, colorType), chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
}

describe('png', () => {
  it('round-trips an RGBA raster', () => {
    const r: Raster = { width: 3, height: 2, data: new Uint8Array(3 * 2 * 4).map((_, i) => (i * 37) & 255) };
    const back = decodePng(encodePng(r));
    expect(back.width).toBe(3);
    expect(back.height).toBe(2);
    expect(Array.from(back.data)).toEqual(Array.from(r.data));
  });

  it('decodes every scanline filter (RGBA)', () => {
    const rows = [0, 1, 2, 3].map((y) => Array.from({ length: 5 * 4 }, (_, i) => (y * 53 + i * 29 + (i % 3) * 7) & 255));
    const rows5 = [...rows, rows[1].map((v) => (v * 3) & 255)];
    const png = build(rows5, 4, 6, [0, 1, 2, 3, 4]);
    const out = decodePng(png);
    expect(Array.from(out.data)).toEqual(rows5.flat());
  });

  it('decodes RGB as opaque RGBA', () => {
    const rows = [[10, 20, 30, 40, 50, 60], [1, 2, 3, 4, 5, 6]];
    const out = decodePng(build(rows, 3, 2, [4, 2]));
    expect(Array.from(out.data)).toEqual([10, 20, 30, 255, 40, 50, 60, 255, 1, 2, 3, 255, 4, 5, 6, 255]);
  });

  it('joins several IDAT chunks', () => {
    const png = build([[1, 2, 3, 4]], 4, 6, [0]);
    // split the IDAT payload in two chunks
    const idatStart = SIG.length + 25;
    const len = png.readUInt32BE(idatStart);
    const payload = png.subarray(idatStart + 8, idatStart + 8 + len);
    const split = Buffer.concat([
      png.subarray(0, idatStart),
      chunk('IDAT', payload.subarray(0, 3)),
      chunk('IDAT', payload.subarray(3)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(Array.from(decodePng(split).data)).toEqual([1, 2, 3, 4]);
  });

  it('rejects what it cannot decode', () => {
    expect(() => decodePng(Buffer.from('nope'))).toThrow(/not a PNG/);
    const withHeader = (h: Buffer) => Buffer.concat([SIG, h, chunk('IEND', Buffer.alloc(0))]);
    expect(() => decodePng(withHeader(ihdr(1, 1, 16, 6)))).toThrow(/8-bit/);
    expect(() => decodePng(withHeader(ihdr(1, 1, 8, 3)))).toThrow(/RGB or RGBA/);
    expect(() => decodePng(withHeader(ihdr(1, 1, 8, 6, 1)))).toThrow(/interlaced/);
    expect(() => decodePng(Buffer.concat([SIG, ihdr(1, 1, 8, 6), chunk('IEND', Buffer.alloc(0))]))).toThrow(/no image data/);
  });

  it('rejects an unknown filter type and truncated data', () => {
    const bad = Buffer.concat([SIG, ihdr(1, 1, 8, 6), chunk('IDAT', zlib.deflateSync(Buffer.from([9, 0, 0, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);
    expect(() => decodePng(bad)).toThrow(/filter/);
    const short = Buffer.concat([SIG, ihdr(2, 2, 8, 6), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);
    expect(() => decodePng(short)).toThrow(/truncated/);
  });
});
