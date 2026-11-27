// Keeps a rebuilt library linkable: gives the new file the ids of the previous one.
//
// A file that links a FigCraft library remembers it by the library id and each copied asset by its id in the
// library file: component sets, variants and every layer inside them by node id, variables, collections, modes
// and styles by their string ids. A build starts from an empty file, so every id would be new: linked files then
// report "the file now holds another library" and get no updates. Before publishing, `keepIds` therefore
// - matches the new file's nodes to the previous file's (by `pluginData.prismKey` where a node has one, else by
//   type and name, else by type and order under the matched parent) and renumbers them to the old ids,
// - matches collections, modes, variables and styles by name and renames them to the old ids,
// - carries over the previous published library (`library/` in the zip), so `library.publish` keeps the library
//   id and gives a new version only to the assets that changed,
// - carries the pages the build does not generate (hand pages) over from the previous file.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pack, unpack } from '../io/zip';
import { assertAcyclic } from '../util/ancestry';
import {
  carryPages,
  matchAssets,
  matchNodes,
  renameStrings,
  renumber,
  type CarryStats,
  type FigDoc,
} from './keep-ids-core';

const readDoc = (dir: string): FigDoc => JSON.parse(fs.readFileSync(path.join(dir, 'document.json'), 'utf8'));

export interface KeepIdsResult {
  pages: CarryStats;
  nodes: { kept: number; new: number; removed: number };
  assets: { kept: number; new: number };
}

/**
 * Rewrites `nextFile` with the ids of `prevFile` and the previous published library, and carries the
 * hand-drawn pages (`handPages`, see `carryPages`) over. Returns counts of what kept its id and what is new.
 */
export function keepIds(prevFile: string, nextFile: string, { handPages = [] }: { handPages?: string[] } = {}): KeepIdsResult {
  const prevDir = unpack(prevFile);
  const nextDir = unpack(nextFile);
  try {
    const prev = readDoc(prevDir);
    const next = readDoc(nextDir);
    // a corrupt previous file would send every walk up the tree into a loop: stop with a clear error
    assertAcyclic(prev.nodes);
    const nodeMap = matchNodes(prev, next);
    // Nodes without a match get ids above everything the previous file (or its library) ever used.
    const libDoc = path.join(prevDir, 'library', 'document.json');
    const libMax = fs.existsSync(libDoc)
      ? Math.max(0, ...Object.keys(JSON.parse(fs.readFileSync(libDoc, 'utf8')).nodes).map(Number))
      : 0;
    let counter = Math.max(prev.next_id ?? 0, libMax + 1, ...Object.keys(prev.nodes).map((k) => Number(k) + 1));
    for (const k of Object.keys(next.nodes)) if (!nodeMap.has(k)) nodeMap.set(k, String(counter++));
    const swaps = new Map([...nodeMap].filter(([a, b]) => a !== b));
    renumber(next, swaps);
    next.next_id = Math.max(counter, ...Object.keys(next.nodes).map((k) => Number(k) + 1));

    const assetMap = matchAssets(prev, next);
    next.variables = renameStrings(next.variables, assetMap);
    next.styles = renameStrings(next.styles, assetMap);
    for (const [k, n] of Object.entries(next.nodes)) next.nodes[k] = renameStrings(n, assetMap);
    const pages = carryPages(prev, next, handPages, (hash) => {
      fs.mkdirSync(path.join(nextDir, 'images'), { recursive: true });
      fs.copyFileSync(path.join(prevDir, 'images', hash), path.join(nextDir, 'images', hash));
    });

    fs.writeFileSync(path.join(nextDir, 'document.json'), JSON.stringify(next));
    fs.rmSync(path.join(nextDir, 'library'), { recursive: true, force: true });
    if (fs.existsSync(path.join(prevDir, 'library'))) {
      fs.cpSync(path.join(prevDir, 'library'), path.join(nextDir, 'library'), { recursive: true });
    }
    pack(nextDir, nextFile);

    const oldIds = new Set(Object.keys(prev.nodes));
    const kept = [...nodeMap.values()].filter((v) => oldIds.has(v)).length;
    const prevVars = new Set([...prev.variables.variables, ...prev.variables.collections, ...prev.styles].map((x) => x.id));
    const nextVars = [...next.variables.variables, ...next.variables.collections, ...next.styles].map((x) => x.id);
    return {
      pages,
      nodes: { kept, new: nodeMap.size - kept, removed: oldIds.size - kept - pages.layers },
      assets: {
        kept: nextVars.filter((i) => prevVars.has(i)).length,
        new: nextVars.filter((i) => !prevVars.has(i)).length,
      },
    };
  } finally {
    fs.rmSync(prevDir, { recursive: true, force: true });
    fs.rmSync(nextDir, { recursive: true, force: true });
  }
}
