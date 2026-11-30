// The `fcGenerated` marker and design changes in the build (docs/verify.md): the generated layers are stamped after the
// build has drawn them, and a rebuild either refuses to overwrite edits made in the design tool or carries them over.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DesignChange } from '../changes/detect';
import { stampInstanceLayers } from '../changes/instance-layers';
import { markGenerated } from '../changes/mark';
import { stampManifests } from '../changes/manifest';
import { readDocument, writeDocument } from '../io/document';
import { pack, unpack } from '../io/zip';
import type { DocNode, DocNodes } from '../model/types';
import type { PostProcessContext, PostProcessor } from './types';

/** The page FigCraft keeps its copies of the imported kit components on: not ours, never marked. */
const LIBRARY_PAGE = 'Library components';

const subtree = (nodes: DocNodes, id: string): string[] => [id, ...(nodes[id]?.children ?? []).flatMap((c) => subtree(nodes, c))];

/**
 * Stamps the layers of the generated pages with `fcGenerated` (see `markGenerated`), after every other processor ran and
 * before `keepIds` renumbers the file, so the hashes survive the renumbering. Not marked: the pages themselves, hand
 * pages and separators (the build leaves them empty, `keepIds` carries the hand-drawn content over), FigCraft's copies of
 * kit components and, as `markGenerated` decides, instances and the layers inside them.
 */
export const markGeneratedLayers: PostProcessor = {
  name: 'markGenerated',
  run({ file, pages }: PostProcessContext): void {
    const dir = unpack(file, 'figcraft-mark-');
    try {
      const docFile = path.join(dir, 'document.json');
      const { doc, numeric } = readDocument<{ pages: string[]; nodes: DocNodes }>(docFile);
      const ids: string[] = [];
      const containers: string[] = [];
      doc.pages.forEach((pageId, i) => {
        const kind = pages[i]?.page.kind;
        if (!kind || kind === 'hand' || kind === 'divider' || doc.nodes[pageId]?.name === LIBRARY_PAGE) return;
        ids.push(...subtree(doc.nodes, pageId).slice(1));
        containers.push(pageId);
      });
      markGenerated(doc.nodes, { ids });
      stampInstanceLayers(doc.nodes, [...containers, ...ids]);
      // after the markers: the manifest of a layer names its children by their markers
      stampManifests(doc.nodes, [...containers, ...ids]);
      writeDocument(docFile, doc, numeric);
      pack(dir, file);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
};

export interface AppliedChanges {
  /** carried into the new file */
  applied: DesignChange[];
  /** not carried: the layer is gone from the new file, or the snapshot did not say which property changed (`*`) */
  dropped: DesignChange[];
}

/**
 * Sets the edited values of `changes` (found in the previous file) on the layers with the same id in `file`: after
 * `keepIds` a layer has the id it had before. The marker is not touched, so the edit stays a design change
 * (reported by `detectChanges`) until it is accepted in the code.
 */
export function applyDesignChanges(file: string, changes: DesignChange[]): AppliedChanges {
  const result: AppliedChanges = { applied: [], dropped: [] };
  if (!changes.length) return result;
  const dir = unpack(file, 'figcraft-apply-');
  try {
    const docFile = path.join(dir, 'document.json');
    const { doc, numeric } = readDocument<{ nodes: DocNodes }>(docFile);
    for (const c of changes) {
      const node: DocNode | undefined = doc.nodes[c.nodeId];
      // `*` on a layer inside an instance carries all of its generated properties (there is no snapshot to say which one changed)
      const inInstance = !!node && ('source' in node || node.type === 'instance') && c.property === '*' && !!c.newValue && typeof c.newValue === 'object';
      if (!node || (c.property === '*' && !inInstance)) {
        result.dropped.push(c);
        continue;
      }
      if (inInstance) Object.assign(node, c.newValue);
      else if (c.newValue === undefined) delete node[c.property];
      else node[c.property] = c.newValue;
      result.applied.push(c);
    }
    writeDocument(docFile, doc, numeric);
    pack(dir, file);
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
