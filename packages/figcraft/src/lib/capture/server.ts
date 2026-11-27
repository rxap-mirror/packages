import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';

export const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  // PDF.js loads its worker and viewer as modules: served as octet-stream, the browser refuses them and the
  // PDF viewer never gets past its error ("An error occurred while loading the PDF").
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

export interface StaticServer {
  /** `http://127.0.0.1:<port>/` */
  url: string;
  close: () => Promise<void>;
}

export interface ServeStaticOptions {
  /** unknown paths answer `index.html` (default true, as the ng-prism router needs); off: 404 */
  spaFallback?: boolean;
}

/** Serves a static ng-prism build (SPA fallback to index.html) on a free port. */
export function serveStatic(dir: string, options: ServeStaticOptions = {}): Promise<StaticServer> {
  const root = path.resolve(dir);
  const spaFallback = options.spaFallback ?? true;
  const isFile = (file: string) => fs.existsSync(file) && fs.statSync(file).isFile();

  const server = http.createServer((req, res) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      pathname = '/';
    }
    let file = path.join(root, pathname);
    if (!file.startsWith(root) || !isFile(file)) {
      file = spaFallback || pathname === '/' ? path.join(root, 'index.html') : '';
    }
    if (!file || !isFile(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME_TYPES[path.extname(file)] ?? 'application/octet-stream' });
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            // keep-alive sockets of a closed browser would hold the close up
            server.closeAllConnections?.();
          }),
      }),
    );
  });
}
