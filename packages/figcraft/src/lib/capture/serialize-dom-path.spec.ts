import * as fs from 'node:fs';
import * as path from 'node:path';
import { CAPTURE_PAGE_FILE, SERIALIZE_DOM_FILE, capturePagePath, serializeDomPath } from './serialize-dom-path';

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

  it('also resolves the page helpers next to the module', () => {
    expect(path.basename(capturePagePath())).toBe(CAPTURE_PAGE_FILE);
    const source = fs.readFileSync(capturePagePath(), 'utf8');
    expect(source).toContain('window.__fcPage =');
    expect(() => new Function(source)).not.toThrow();
  });
});
