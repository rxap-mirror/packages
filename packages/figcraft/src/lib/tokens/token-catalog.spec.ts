import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { tokenCatalog } from './token-catalog';

describe('tokenCatalog', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-mat-'));
    const write = (f: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), text);
    };
    write(
      'button/_button-theme.scss',
      `@function get-tokens() { @return (namespace: button-filled, tokens: token-utils.get-overrides(m3-button-filled.get-tokens($t))); }`,
    );
    write('button/_m3-button-filled.scss', `  button-filled-container-color: x,\n  button-filled-label-text-size: y,\n  other-token: z,`);
    write('button/_button-theme.spec.txt', 'ignored');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('reads namespace, key and mixin of every token from the Sass sources', () => {
    const catalog = tokenCatalog(root);
    expect(catalog['button-filled-container-color']).toEqual({
      namespace: 'button-filled',
      key: 'container-color',
      mixin: 'mat.button-filled-overrides',
    });
    expect(catalog['button-filled-label-text-size'].key).toBe('label-text-size');
  });

  it('skips tokens outside the namespace', () => {
    expect(tokenCatalog(root)['other-token']).toBeUndefined();
  });

  it('returns an empty catalogue when the package is not installed', () => {
    expect(tokenCatalog(path.join(root, 'missing'))).toEqual({});
  });
});
