import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Whether the `zip` and `unzip` binaries the document handling shells out to are installed. */
export function hasZipTools(): boolean {
  return ['zip', 'unzip'].every((bin) => spawnSync(bin, ['-v'], { stdio: 'ignore' }).status === 0);
}

/** Unpacks a .figcraft file into a new temporary folder; the caller removes it. */
export function unpack(file: string, prefix = 'figcraft-ids-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    execFileSync('unzip', ['-q', path.resolve(file), '-d', dir], { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return dir;
}

/** Packs a folder into a .figcraft file, `document.json` first, the way FigCraft writes it. */
export function pack(dir: string, file: string): void {
  const tmp = path.resolve(`${file}.ids.tmp`);
  fs.rmSync(tmp, { force: true });
  const rest = fs.readdirSync(dir).filter((e) => e !== 'document.json');
  execFileSync('zip', ['-q', '-X', '-D', '-r', tmp, 'document.json', ...rest], { cwd: dir });
  fs.renameSync(tmp, path.resolve(file));
}

/** The `document.json` of a saved .figcraft file. */
export function readFigcraftDoc<T = any>(file: string): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-doc-'));
  try {
    execFileSync('unzip', ['-q', path.resolve(file), 'document.json', '-d', dir]);
    return JSON.parse(fs.readFileSync(path.join(dir, 'document.json'), 'utf8')) as T;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
