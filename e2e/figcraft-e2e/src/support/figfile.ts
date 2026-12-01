// A .figcraft file is a zip with a `document.json`; the scenarios read it and edit it the way a designer's save would.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface DocNode {
  id: number | string;
  type: string;
  name: string;
  children?: (number | string)[];
  fills?: unknown[];
  plugin_data?: Record<string, string>;
  [key: string]: unknown;
}
export interface FigDoc {
  nodes: Record<string, DocNode>;
  [key: string]: unknown;
}

export const readDoc = (file: string): FigDoc => JSON.parse(execFileSync('unzip', ['-p', file, 'document.json'], { encoding: 'utf8', maxBuffer: 1 << 30 })) as FigDoc;

export const nodesOf = (doc: FigDoc, type: string): DocNode[] => Object.values(doc.nodes).filter((n) => n.type === type);

/** Unzips, lets `mutate` change the document, zips again (`document.json` first, like FigCraft writes it). */
export function rewriteDoc(file: string, mutate: (doc: FigDoc) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figcraft-e2e-doc-'));
  try {
    execFileSync('unzip', ['-q', path.resolve(file), '-d', dir]);
    const docFile = path.join(dir, 'document.json');
    const doc = JSON.parse(fs.readFileSync(docFile, 'utf8')) as FigDoc;
    mutate(doc);
    fs.writeFileSync(docFile, JSON.stringify(doc));
    const tmp = `${path.resolve(file)}.e2e.tmp`;
    fs.rmSync(tmp, { force: true });
    const rest = fs.readdirSync(dir).filter((e) => e !== 'document.json');
    execFileSync('zip', ['-q', '-X', '-D', '-r', tmp, 'document.json', ...rest], { cwd: dir });
    fs.renameSync(tmp, path.resolve(file));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
