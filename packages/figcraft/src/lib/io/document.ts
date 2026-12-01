import * as fs from 'node:fs';
import { idsToNumbers, idsToStrings, usesNumericIds } from '../ids/doc-ids';

/** Reads an unpacked `document.json` with string ids; `numeric` says whether `writeDocument` must turn them back into numbers. */
export function readDocument<T extends { nodes: Record<string, any> }>(file: string): { doc: T; numeric: boolean } {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  const numeric = usesNumericIds(doc);
  return { doc: idsToStrings(doc), numeric };
}

/** Writes a document read with `readDocument` the way it was read. */
export function writeDocument<T extends { nodes: Record<string, any> }>(file: string, doc: T, numeric: boolean): void {
  fs.writeFileSync(file, JSON.stringify(numeric ? idsToNumbers(doc) : doc));
}
