import * as fs from 'node:fs';
import * as path from 'node:path';
import { readDocument, writeDocument } from '../io/document';
import { pack, unpack } from '../io/zip';
import type { DocNode, DocNodes } from '../model/types';
import { generatedHash, generatedProps, snapshotOf } from './hash';

export const GENERATED_KEY = 'fcGenerated';
export const GENERATED_PROPS_KEY = 'fcGeneratedProps';

export interface MarkOptions {
  /** mark only these layers (default: every layer) */
  ids?: Iterable<string>;
  /** also store the property snapshot next to the hash (default true) */
  snapshot?: boolean;
}

export interface MarkResult {
  marked: number;
  skippedInstances: number;
  skippedSource: number;
}

/**
 * Stamps generated layers with `plugin_data.fcGenerated` (the hash of their generated properties) and
 * `plugin_data.fcGeneratedProps` (the snapshot). Instances and layers inside one (`source`) are skipped: they
 * inherit the plugin data of their main component, so a mark on them would be the main component's. The marker
 * itself is not part of the hash, so marking twice changes nothing.
 */
export function markGenerated(nodes: DocNodes, options: MarkOptions = {}): MarkResult {
  const result: MarkResult = { marked: 0, skippedInstances: 0, skippedSource: 0 };
  const targets: DocNode[] = options.ids ? [...options.ids].map((id) => nodes[id]).filter(Boolean) : Object.values(nodes);
  for (const n of targets) {
    if (n.type === 'instance') {
      result.skippedInstances++;
      continue;
    }
    if ('source' in n) {
      result.skippedSource++;
      continue;
    }
    const data: Record<string, string> = { ...(n.plugin_data ?? {}), [GENERATED_KEY]: generatedHash(n) };
    delete data[GENERATED_PROPS_KEY];
    const snap = options.snapshot === false ? undefined : snapshotOf(generatedProps(n));
    if (snap) data[GENERATED_PROPS_KEY] = JSON.stringify(snap);
    n.plugin_data = data;
    result.marked++;
  }
  return result;
}

/** Marks the document of a saved .figcraft file in place (needs `zip` and `unzip`). */
export function markGeneratedFile(file: string, options: MarkOptions = {}): MarkResult {
  const dir = unpack(file, 'figcraft-mark-');
  try {
    const docFile = path.join(dir, 'document.json');
    const { doc, numeric } = readDocument<{ nodes: DocNodes }>(docFile);
    const result = markGenerated(doc.nodes, options);
    writeDocument(docFile, doc, numeric);
    pack(dir, file);
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
