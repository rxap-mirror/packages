import * as crypto from 'node:crypto';
import { imageExtension, imageFileName, parseDataUrl } from './images';

describe('parseDataUrl', () => {
  it('decodes base64 payloads', () => {
    const r = parseDataUrl('data:image/png;base64,aGVsbG8=');
    expect(r?.type).toBe('image/png');
    expect(r?.body.toString()).toBe('hello');
  });

  it('decodes percent-encoded payloads', () => {
    const r = parseDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E');
    expect(r?.type).toBe('image/svg+xml');
    expect(r?.body.toString()).toBe('<svg/>');
  });

  it('keeps commas in the payload', () => {
    expect(parseDataUrl('data:text/plain,a,b')?.body.toString()).toBe('a,b');
  });

  it('is undefined for anything else', () => {
    expect(parseDataUrl('https://x/y.png')).toBeUndefined();
    expect(parseDataUrl('data:broken')).toBeUndefined();
  });
});

describe('imageExtension', () => {
  it.each([
    ['image/svg+xml', 'svg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
    ['image/gif', 'gif'],
    ['image/jpeg', 'jpg'],
    ['', 'jpg'],
  ])('%s -> %s', (type, ext) => expect(imageExtension(type)).toBe(ext));
});

describe('imageFileName', () => {
  it('is the sha1 of the bytes plus the extension', () => {
    const body = Buffer.from('abc');
    expect(imageFileName(body, 'image/png')).toBe(`${crypto.createHash('sha1').update(body).digest('hex')}.png`);
  });
});
