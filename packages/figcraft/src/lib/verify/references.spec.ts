import { checkReferences, ReferencesIndex } from './references';

const idx = (c: Partial<ReferencesIndex['captures'][number]>): ReferencesIndex => ({ captures: [{ key: 'lib/Btn/0', ...c }] });
const msgs = (i: ReferencesIndex, o?: Parameters<typeof checkReferences>[1]) => checkReferences(i, o).map((f) => `${f.check} ${f.item}: ${f.message}`);

describe('checkReferences', () => {
  it('is clean for loaded assets with the right types', () => {
    expect(
      msgs(
        idx({
          requests: [
            { url: 'http://l/main.mjs', status: 200, contentType: 'text/javascript; charset=utf-8' },
            { url: 'http://l/styles.css', status: 200, contentType: 'text/css' },
            { url: 'http://l/font.woff2', status: 200, contentType: 'font/woff2' },
            { url: 'data:image/png;base64,AAAA' },
          ],
          console: [{ type: 'log', text: 'hello' }],
        }),
      ),
    ).toEqual([]);
  });

  it('reports a missing asset by status and by network failure', () => {
    expect(
      msgs(idx({ requests: [{ url: 'http://l/logo.svg', status: 404 }, { url: 'http://l/x.png', failure: 'net::ERR_ABORTED' }] })),
    ).toEqual([
      'references lib/Btn/0: missing asset http://l/logo.svg (404)',
      'references lib/Btn/0: missing asset http://l/x.png (net::ERR_ABORTED)',
    ]);
  });

  it('reports a wrong MIME type, e.g. a .mjs served as text/html', () => {
    expect(msgs(idx({ requests: [{ url: 'http://l/chunk.mjs?v=1', status: 200, contentType: 'text/html' }, { url: 'http://l/a.css', status: 200, contentType: 'text/plain' }] }))).toEqual([
      'references lib/Btn/0: wrong MIME type for http://l/chunk.mjs?v=1: text/html, expected JavaScript',
      'references lib/Btn/0: wrong MIME type for http://l/a.css: text/plain, expected CSS',
    ]);
  });

  it('does not judge a response without a content type or an unknown extension', () => {
    expect(msgs(idx({ requests: [{ url: 'http://l/a.mjs', status: 200 }, { url: 'http://l/a.xyz', status: 200, contentType: 'text/html' }] }))).toEqual([]);
  });

  it('reports console errors and uncaught exceptions once each, minus ignored ones', () => {
    const i = idx({
      console: [
        { type: 'error', text: 'Boom' },
        { type: 'error', text: 'Boom' },
        { type: 'warning', text: 'meh' },
        { type: 'error', text: 'ResizeObserver loop limit exceeded' },
      ],
      pageErrors: ['TypeError: x'],
    });
    expect(msgs(i, { ignoreConsole: [/ResizeObserver/] })).toEqual(['references lib/Btn/0: console error: Boom', 'references lib/Btn/0: uncaught exception: TypeError: x']);
    expect(msgs(i, { ignoreConsole: ['Boom'] })).toHaveLength(2);
  });

  it('an empty index has no findings', () => {
    expect(checkReferences({ captures: [] })).toEqual([]);
  });
});
