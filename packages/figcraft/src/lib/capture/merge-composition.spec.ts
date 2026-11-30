import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mergeCompositions } from './merge-composition';

describe('mergeCompositions', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-merge-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lib = (name: string, sets: Record<string, unknown>) => {
    const file = path.join(dir, `${name}.composition.json`);
    fs.writeFileSync(file, JSON.stringify({ sets }));
    return file;
  };

  it('adds the sets of the linked libraries to the kit sets, the kit and the earlier library winning a clash', () => {
    const merged = mergeCompositions({ 'mat-button': { id: 'kit' } }, [lib('a', { 'mat-button': { id: 'a' }, 'rxap-x': { id: 'a-x' } }), lib('b', { 'rxap-x': { id: 'b-x' }, 'rxap-y': { id: 'b-y' } })]);
    expect(merged).toEqual({ 'mat-button': { id: 'kit' }, 'rxap-x': { id: 'a-x' }, 'rxap-y': { id: 'b-y' } });
  });

  it('skips libraries without a contract file and returns undefined when nothing is there', () => {
    expect(mergeCompositions(undefined, [path.join(dir, 'missing.json'), undefined])).toBeUndefined();
    expect(mergeCompositions({ a: {} }, [path.join(dir, 'missing.json')])).toEqual({ a: {} });
  });
});
