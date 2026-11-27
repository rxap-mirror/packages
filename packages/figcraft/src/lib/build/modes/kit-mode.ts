import * as path from 'node:path';
import { composeSetsOf, emitComposeSet, composeGeometry, composeOf, type ComposeSetGroup } from '../emit-compose';
import { emitFoundations } from '../emit-foundations';
import { emitPage, entriesOf } from '../emit-page';
import { useVar } from '../emit-common';
import { SECTION_GAP, SIDE, TOP, shelf } from '../geometry';
import { writeCompositionFile } from '../composition';
import type { BuildScript } from '../script';
import { BuildError, type BuildContext, type BuildMode, type BuildProject, type PageSpec } from '../types';
import type { CacheEntry } from '../../capture/cache-types';
import { LibraryMode } from './library-mode';

/**
 * Kit mode: the design file that is the kit other files link: its variables and styles (the foundations page), the component
 * sets of the showcased classes, and the composable sets `Compose/<key>` of compose.json. After the file is built (and
 * published) the contract `config.composition` (composition.json) is written next to it. The pages are the ones of the
 * library mode; the foundations are drawn last, once the captures registered the component tokens they list.
 */
export class KitMode implements BuildMode {
  readonly name = 'kit' as const;
  private readonly library = new LibraryMode();

  validate(bc: BuildContext): void {
    this.library.validate(bc);
    if (!Object.keys(bc.composeSpec).length) throw new BuildError('kit mode needs a compose.json with sets (figcraft.json#compose)');
  }

  pages(bc: BuildContext): PageSpec[] {
    const [, ...rest] = this.library.pages(bc);
    return [{ name: 'Foundations', kind: 'overview', select: false }, ...rest];
  }

  /** Foundations last: the pages register the component tokens it lists. */
  emitOrder(pages: PageSpec[]): number[] {
    return [...pages.keys()].slice(1).concat(0);
  }

  /** the classes of a project with their showcase captures only, and the composable sets of its classes */
  private content(bc: BuildContext, project: BuildProject): { entries: CacheEntry[]; sets: ComposeSetGroup[] } {
    const all = entriesOf(bc, project);
    return {
      entries: all.map((e) => ({ ...e, captures: e.captures.filter((c) => !composeOf(e, c)) })).filter((e) => e.captures.some((c) => !c.error && !c.empty && !c.excluded)),
      sets: composeSetsOf(bc, all),
    };
  }

  count(bc: BuildContext, page: PageSpec): number {
    if (!page.project) return 0;
    const { entries, sets } = this.content(bc, page.project);
    return entries.length + sets.length;
  }

  emitOverview(bc: BuildContext, s: BuildScript, _pages: PageSpec[]): void {
    s.add('page.select', { index: 0 });
    emitFoundations(bc, s);
  }

  emitPage(bc: BuildContext, s: BuildScript, page: PageSpec): number {
    const project = page.project;
    if (!project) return 0;
    const { entries, sets } = this.content(bc, project);
    // The composable sets in a section of their own above the component sets.
    let y0 = 0;
    if (sets.length) {
      const items = sets.map((set) => ({ set, ...composeGeometry(set) }));
      const shelfOf = shelf(items, TOP);
      const width = shelfOf.width + SIDE * 2;
      const height = TOP + shelfOf.height + SIDE;
      const sec = s.ref();
      s.add('node.create', { type: 'section', x: 0, y: 0, width, height, name: 'Compose', select: false }, sec);
      s.add('node.set', { ids: [{ $ref: sec }], props: { fill: useVar(bc, s, bc.adapter.chrome.surfaceContainerLow), pluginData: { prismKey: `${project.name}/compose` } } });
      items.forEach((it, i) => emitComposeSet(bc, s, { $ref: sec }, it.set, project, shelfOf.pos[i]));
      y0 = height + SECTION_GAP;
    }
    bc.report.composed = (bc.report.composed ?? 0) + sets.length;
    return sets.length + emitPage(bc, s, project, { entries, y0, rootName: path.basename(project.root) });
  }

  handPages(_pages: PageSpec[]): string[] {
    return [];
  }

  /** Writes the composition contract next to the kit (`config.composition`). */
  finish(bc: BuildContext, file: string): void {
    if (!bc.config.composition) return;
    const out = path.resolve(bc.workspaceRoot, bc.config.composition);
    const count = writeCompositionFile({ spec: bc.composeSpec, composed: bc.composed, file, out, libraryName: bc.config.docName });
    bc.log(`[figcraft-build] wrote ${path.relative(bc.workspaceRoot, out)}: ${count} composable sets`);
  }
}
