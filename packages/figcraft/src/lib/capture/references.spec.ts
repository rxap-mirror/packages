import type { CaptureReferences } from '../verify/references';
import { checkReferences } from '../verify/references';
import { mergeReferences, recordReferences, type ReferencePage } from './references';

/** A page that lets the test fire the events Playwright would. */
function fakePage() {
  const handlers: Record<string, ((arg: any) => void)[]> = {};
  const page: ReferencePage = { on: ((event: string, handler: (arg: any) => void) => void (handlers[event] ??= []).push(handler)) as ReferencePage['on'] };
  const fire = (event: string, arg: unknown) => (handlers[event] ?? []).forEach((h) => h(arg));
  const response = (url: string, status: number, contentType?: string) => fire('response', { url: () => url, status: () => status, headers: () => (contentType ? { 'content-type': contentType } : {}) });
  const failed = (url: string, errorText: string | null) => fire('requestfailed', { url: () => url, failure: () => (errorText ? { errorText } : null) });
  const console = (type: string, text: string) => fire('console', { type: () => type, text: () => text });
  return { page, response, failed, console, error: (message: string) => fire('pageerror', new Error(message)) };
}

describe('recordReferences', () => {
  it('keeps what the reference check can report: failed and 4xx/5xx requests, wrong MIME types, console errors, uncaught exceptions', () => {
    const f = fakePage();
    const rec = recordReferences(f.page);
    f.response('http://x/ok.js', 200, 'text/javascript; charset=utf-8');
    f.response('http://x/missing.png', 404, 'text/html');
    f.response('http://x/chunk.mjs', 200, 'text/html');
    f.response('data:image/png;base64,AAAA', 200);
    f.failed('http://x/font.woff2', 'net::ERR_CONNECTION_REFUSED');
    f.failed('http://x/aborted', null);
    f.console('log', 'hello');
    f.console('error', 'Failed to load resource');
    f.console('warning', 'deprecated');
    f.error('TypeError: x is undefined');
    expect(rec.take('lib/Btn/0')).toEqual({
      key: 'lib/Btn/0',
      requests: [
        { url: 'http://x/missing.png', status: 404, contentType: 'text/html' },
        { url: 'http://x/chunk.mjs', status: 200, contentType: 'text/html' },
        { url: 'http://x/font.woff2', failure: 'net::ERR_CONNECTION_REFUSED' },
      ],
      console: [{ type: 'error', text: 'Failed to load resource' }, { type: 'warning', text: 'deprecated' }],
      pageErrors: ['TypeError: x is undefined'],
    });
  });

  it('is what checkReferences reads', () => {
    const f = fakePage();
    const rec = recordReferences(f.page);
    f.response('http://x/chunk.mjs', 200, 'text/html');
    f.response('http://x/missing.png', 404);
    f.console('error', 'boom');
    f.error('bang');
    const messages = checkReferences({ captures: [rec.take('lib/Btn/0') as CaptureReferences] }).map((x) => x.message);
    expect(messages).toEqual(['wrong MIME type for http://x/chunk.mjs: text/html, expected JavaScript', 'missing asset http://x/missing.png (404)', 'console error: boom', 'uncaught exception: bang']);
  });

  it('gives nothing for a capture without a problem, and starts every capture afresh', () => {
    const f = fakePage();
    const rec = recordReferences(f.page);
    f.response('http://x/ok.css', 200, 'text/css');
    expect(rec.take('lib/A/0')).toBeUndefined();
    f.console('error', 'first');
    rec.reset();
    f.console('error', 'second');
    expect(rec.take('lib/A/1')?.console).toEqual([{ type: 'error', text: 'second' }]);
    expect(rec.take('lib/A/1')).toBeUndefined();
  });
});

describe('mergeReferences', () => {
  const ref = (key: string): CaptureReferences => ({ key, pageErrors: ['x'] });
  const previous = { captures: [ref('lib/A/0'), ref('lib/B/0'), ref('other/C/0')] };

  it('replaces everything of the project for a full run, sorted by key', () => {
    expect(mergeReferences(previous, [ref('lib/Z/0'), ref('lib/A/1')], null, 'lib').captures.map((c) => c.key)).toEqual(['lib/A/1', 'lib/Z/0', 'other/C/0']);
  });

  it('keeps the references of the classes a run limited with `only` did not capture again', () => {
    expect(mergeReferences(previous, [ref('lib/A/5')], new Set(['A']), 'lib').captures.map((c) => c.key)).toEqual(['lib/A/5', 'lib/B/0', 'other/C/0']);
  });

  it('starts from nothing without a previous file', () => {
    expect(mergeReferences(undefined, [ref('lib/A/0')], null, 'lib')).toEqual({ captures: [ref('lib/A/0')] });
  });
});
