import * as fs from 'node:fs';
import * as path from 'node:path';
import { SERIALIZE_DOM_FILE, serializeDomPath } from './serialize-dom-path';

describe('serializeDomPath', () => {
  it('resolves next to the module', () => {
    expect(path.dirname(serializeDomPath())).toBe(__dirname);
    expect(path.basename(serializeDomPath())).toBe(SERIALIZE_DOM_FILE);
  });

  it('points at the page script that exposes the capture API', () => {
    const source = fs.readFileSync(serializeDomPath(), 'utf8');
    for (const api of ['__fcSerialize', '__fcRestore', '__fcColors', '__fcTokens']) {
      expect(source).toContain(`window.${api} =`);
    }
  });

  it('is syntactically valid javascript', () => {
    expect(() => new Function(fs.readFileSync(serializeDomPath(), 'utf8'))).not.toThrow();
  });
});
