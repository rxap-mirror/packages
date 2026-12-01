import * as crypto from 'node:crypto';

/** Decodes a `data:` URL; undefined when `src` is not one. */
export function parseDataUrl(src: string): { type: string; body: Buffer } | undefined {
  const m = /^data:([^;,]+)((?:;[^;,]*)*),([\s\S]*)$/.exec(src);
  if (!m) return undefined;
  const body = /;base64/.test(m[2]) ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]));
  return { type: m[1], body };
}

export function imageExtension(type: string): string {
  return /svg/.test(type) ? 'svg' : /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : 'jpg';
}

/** `<sha1 of the bytes>.<ext>`: the name an image has in `<cacheDir>/images/`. */
export function imageFileName(body: Buffer, type: string): string {
  return `${crypto.createHash('sha1').update(body).digest('hex')}.${imageExtension(type)}`;
}
