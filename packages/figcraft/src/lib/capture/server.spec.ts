import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { MIME_TYPES, serveStatic, StaticServer } from './server';

function get(url: string): Promise<{ status: number; type?: string; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'], body: Buffer.concat(chunks).toString() }),
        );
      })
      .on('error', reject);
  });
}

describe('serveStatic', () => {
  let dir: string;
  let server: StaticServer;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-serve-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>index</h1>');
    for (const [file, body] of Object.entries({
      'a.mjs': 'export {}',
      'a.js': '1',
      'a.wasm': '\0asm',
      'a.css': 'a{}',
      'a.json': '{}',
      'a.svg': '<svg/>',
      'a.unknown': 'x',
    })) {
      fs.writeFileSync(path.join(dir, file), body);
    }
    server = await serveStatic(dir);
  });

  afterAll(async () => {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('listens on a free local port', () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  });

  it('serves the index for the root', async () => {
    const res = await get(server.url);
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/html');
    expect(res.body).toBe('<h1>index</h1>');
  });

  it.each([
    ['a.mjs', 'text/javascript'],
    ['a.js', 'text/javascript'],
    ['a.wasm', 'application/wasm'],
    ['a.css', 'text/css'],
    ['a.json', 'application/json'],
    ['a.svg', 'image/svg+xml'],
    ['a.unknown', 'application/octet-stream'],
  ])('serves %s as %s', async (file, type) => {
    const res = await get(server.url + file);
    expect(res.status).toBe(200);
    expect(res.type).toBe(type);
  });

  it('falls back to index.html for unknown paths (SPA)', async () => {
    const res = await get(`${server.url}some/route?x=1`);
    expect(res.status).toBe(200);
    expect(res.body).toBe('<h1>index</h1>');
  });

  it('does not leave the served folder', async () => {
    const res = await get(`${server.url}..%2F..%2Fetc%2Fpasswd`);
    expect(res.body).toBe('<h1>index</h1>');
  });

  it('answers 404 when there is no index to fall back to', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-empty-'));
    const s = await serveStatic(empty);
    try {
      expect((await get(`${s.url}missing.js`)).status).toBe(404);
    } finally {
      await s.close();
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });

  it('answers 404 for unknown paths when the SPA fallback is off', async () => {
    const s = await serveStatic(dir, { spaFallback: false });
    try {
      expect((await get(`${s.url}missing.js`)).status).toBe(404);
      expect((await get(`${s.url}a.js`)).status).toBe(200);
    } finally {
      await s.close();
    }
  });

  it('knows the module and wasm types', () => {
    expect(MIME_TYPES['.mjs']).toBe('text/javascript');
    expect(MIME_TYPES['.wasm']).toBe('application/wasm');
  });
});
