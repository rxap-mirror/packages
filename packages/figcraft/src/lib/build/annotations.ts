// Migration annotations (application mode): an `accept` entry of category `override` (overrides.json) records a place where
// the app restyles a framework element outside its theme or token API. The design shows the plain kit instance; the
// instance gets an annotation of the category `Migration` that carries the reason, so the code-side fix is not forgotten.
import { readFigcraftDoc } from '../io/zip';
import type { AcceptEntry, Region } from '../catalog/catalog';
import { regionsMeet } from '../verify/accept';
import { catalogsOf } from './catalogs';
import { BuildScript } from './script';
import type { PostProcessContext, PostProcessor } from './types';

export const MIGRATION_CATEGORY = 'Migration';

interface DocNodeLike {
  id: string;
  type: string;
  children?: string[];
  transform?: number[];
  width?: number;
  height?: number;
}

/** The instances below `rootId` (the root excluded) with their box in the coordinates of the root. */
function instancesBelow(nodes: Record<string, DocNodeLike>, rootId: string): { id: string; box: Region }[] {
  const out: { id: string; box: Region }[] = [];
  const visit = (id: string, dx: number, dy: number, isRoot: boolean) => {
    const n = nodes[id];
    if (!n) return;
    const x = isRoot ? 0 : dx + (n.transform?.[4] ?? 0);
    const y = isRoot ? 0 : dy + (n.transform?.[5] ?? 0);
    if (!isRoot && n.type === 'instance') out.push({ id: n.id, box: { x, y, width: n.width ?? 0, height: n.height ?? 0 } });
    for (const c of n.children ?? []) visit(c, x, y, false);
  };
  visit(rootId, 0, 0, true);
  return out;
}

const matches = (a: AcceptEntry, prismKey: string): boolean => ['light', 'dark'].some((mode) => new RegExp(a.key).test(`${prismKey} (${mode})`));

/**
 * Writes a `Migration` annotation (label: the reason of the accept) on every instance inside a variant whose key an
 * `override` accept matches (like verify does, on `<project>/<Class>/<key> (<mode>)`), and that meets the accept's
 * region when it has one. Controlled by `BuildOptions.annotations` (default `config.annotations`).
 */
export const annotateMigrations: PostProcessor = {
  name: 'annotateMigrations',
  async run(context: PostProcessContext): Promise<void> {
    const { bc, file, cli } = context;
    if (!(bc.options.annotations ?? bc.config.annotations)) return;
    const project = bc.projects[0];
    const accepts = catalogsOf(bc, project).overrides.accept.filter((a) => a.category === 'override');
    if (!accepts.length) return;
    const nodes = readFigcraftDoc<{ nodes: Record<string, DocNodeLike> }>(file).nodes;
    const s = new BuildScript('annotations');
    const done = new Set<string>();
    for (const [key, id] of context.variantIds) {
      if (id === undefined) continue;
      const prismKey = `${project.name}/${key}`;
      const hits = accepts.filter((a) => matches(a, prismKey));
      if (!hits.length) continue;
      for (const inst of instancesBelow(nodes, String(id)))
        for (const a of hits) {
          if (done.has(inst.id) || (a.region && !regionsMeet(inst.box, a.region))) continue;
          done.add(inst.id);
          s.add('annotation.add', { id: inst.id, label: a.why, category: MIGRATION_CATEGORY });
        }
    }
    if (!done.size) return;
    const known = await cli.run([{ command: 'annotation.categories', params: {} }], { in: file, label: 'annotation-categories' });
    const categories = ((known[0]?.result as { categories?: { name: string }[] } | undefined)?.categories ?? []).map((c) => c.name);
    if (!categories.includes(MIGRATION_CATEGORY)) s.steps.unshift({ command: 'annotation.addCategory', params: { name: MIGRATION_CATEGORY } });
    await cli.run(s.steps, { in: file, out: file, label: 'annotations' });
    bc.report.annotations = done.size;
    bc.log(`[figcraft-build] ${done.size} Migration annotations`);
  },
};
