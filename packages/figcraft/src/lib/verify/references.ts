import type { Finding } from './types';

// The reference check reads what the capture recorded while it rendered each variant: the requests the page made
// and its console. The capture writes it as `<cacheDir>/<project>/references.json` (a `ReferencesIndex`); a
// project without that file has nothing to check.

export interface AssetRequest {
  url: string;
  /** the HTTP status; missing when the request failed before a response */
  status?: number;
  /** the response's `content-type` header */
  contentType?: string;
  /** the network failure (`net::ERR_...`) */
  failure?: string;
}

export interface ConsoleMessage {
  /** `error`, `warning`, `log`, ... as the browser names it */
  type: string;
  text: string;
}

export interface CaptureReferences {
  /** the variant: `<project>/<Class>/<captureKey>` */
  key: string;
  requests?: AssetRequest[];
  console?: ConsoleMessage[];
  /** uncaught exceptions of the page */
  pageErrors?: string[];
}

export interface ReferencesIndex {
  captures: CaptureReferences[];
}

export interface ReferencesOptions {
  /** console messages that are known noise: a substring or a pattern */
  ignoreConsole?: (string | RegExp)[];
}

/** The content type a file extension must be served with: a pattern on the media type and what to call it. */
const EXPECTED: Record<string, [RegExp, string]> = {
  js: [/(java|ecma)script/, 'JavaScript'],
  mjs: [/(java|ecma)script/, 'JavaScript'],
  cjs: [/(java|ecma)script/, 'JavaScript'],
  css: [/^text\/css/, 'CSS'],
  json: [/json/, 'JSON'],
  wasm: [/^application\/wasm/, 'WebAssembly'],
  svg: [/^image\/svg\+xml/, 'SVG'],
  png: [/^image\/png/, 'PNG'],
  woff2: [/woff2/, 'WOFF2'],
};

const extensionOf = (url: string): string | undefined => url.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();

/** What is wrong with one request: a missing asset or one served with the wrong MIME type; undefined when nothing is. */
export function requestProblem(r: AssetRequest): string | undefined {
  if (r.url.startsWith('data:')) return undefined;
  if (r.failure || (r.status !== undefined && r.status >= 400)) return `missing asset ${r.url} (${r.failure ?? r.status})`;
  const expected = EXPECTED[extensionOf(r.url) ?? ''];
  if (expected && r.contentType && !expected[0].test(r.contentType.toLowerCase())) return `wrong MIME type for ${r.url}: ${r.contentType.split(';')[0].trim()}, expected ${expected[1]}`;
  return undefined;
}

/**
 * Missing assets (a failed request or a status of 400 and up), assets served with the wrong MIME type (a `.mjs`
 * answered as `text/html` by a SPA fallback never executes), and console errors and uncaught exceptions the
 * capture recorded.
 */
export function checkReferences(index: ReferencesIndex, options: ReferencesOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const ignored = (text: string) => (options.ignoreConsole ?? []).some((p) => (typeof p === 'string' ? text.includes(p) : p.test(text)));
  for (const c of index.captures) {
    const seen = new Set<string>();
    const report = (message: string) => {
      if (seen.has(message)) return;
      seen.add(message);
      findings.push({ check: 'references', item: c.key, message });
    };
    for (const r of c.requests ?? []) {
      const problem = requestProblem(r);
      if (problem) report(problem);
    }
    for (const m of c.console ?? []) if (m.type === 'error' && !ignored(m.text)) report(`console error: ${m.text}`);
    for (const e of c.pageErrors ?? []) if (!ignored(e)) report(`uncaught exception: ${e}`);
  }
  return findings;
}
