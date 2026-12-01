import * as path from 'node:path';
import { emitOverviewSection, type OverviewLine } from '../emit-overview';
import { emitPage, entriesOf } from '../emit-page';
import type { BuildScript } from '../script';
import { BuildError, type BuildContext, type BuildMode, type BuildProject, type PageSpec } from '../types';

/** The folder that holds all the library roots (`packages/angular`), `.` for none. */
export function commonDir(roots: string[]): string {
  const dirs = roots.map((r) => path.dirname(r).split('/'));
  if (!dirs.length) return '.';
  let common = dirs[0];
  for (const d of dirs.slice(1)) {
    let i = 0;
    while (i < common.length && i < d.length && common[i] === d[i]) i++;
    common = common.slice(0, i);
  }
  return common.join('/') || '.';
}

const groupOf = (bc: BuildContext, p: BuildProject): string | undefined => p.group ?? (bc.projects.length === 1 ? bc.config.group : undefined);
const pageNameOf = (bc: BuildContext, p: BuildProject): string => p.pageName ?? (bc.projects.length === 1 ? bc.config.pageName : undefined) ?? p.packageName;

/**
 * Library mode: one design file for one or more Angular libraries. An overview page, then one page per library named
 * like its npm package (or `pageName`), under a divider page per group (`- Material`); on each page one section per
 * source folder, one component set per showcased component or directive, and a note section for the ones without a
 * showcase.
 */
export class LibraryMode implements BuildMode {
  readonly name = 'library' as const;

  validate(bc: BuildContext): void {
    if (!bc.projects.length) throw new BuildError('library mode needs at least one library with a capture');
  }

  pages(bc: BuildContext): PageSpec[] {
    const byName = [...bc.projects].sort((a, b) => a.packageName.localeCompare(b.packageName));
    const page = (project: BuildProject): PageSpec => ({ name: pageNameOf(bc, project), kind: 'library', project, select: true });
    const groups = [...new Set(byName.map((p) => groupOf(bc, p)).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b));
    return [
      { name: 'Overview', kind: 'overview', select: false },
      ...byName.filter((p) => !groupOf(bc, p)).map(page),
      ...groups.flatMap((g): PageSpec[] => [{ name: g, kind: 'divider', select: false }, ...byName.filter((p) => groupOf(bc, p) === g).map(page)]),
    ];
  }

  count(bc: BuildContext, page: PageSpec): number {
    return page.project ? entriesOf(bc, page.project).length : 0;
  }

  emitOverview(bc: BuildContext, s: BuildScript, pages: PageSpec[]): void {
    const o = bc.options.overview;
    const text = bc.adapter.textStyles;
    const libs = pages.filter((p) => p.project);
    const from = o?.generatedFrom ?? commonDir(bc.projects.map((p) => p.root));
    // DEVIATION: the old overview named `tools/figcraft` and the rxap packages; the text is parametrized by the
    // document name, the library folder, the tool and the kit.
    const lines: OverviewLine[] = [
      [text.headlineMedium, `${bc.config.docName} · Angular components and directives`],
      [text.bodyLarge, `Generated from the ng-prism styleguides of ${from} (${o?.tool ?? '@rxap/figcraft'}). Do not edit by hand: change the showcase or the component, then regenerate.`],
      [
        text.bodyMedium,
        'One page per library, one section per source folder below src/lib, one component set per component or directive, named like its Angular selector. Variants are the ng-prism showcase variants times their states.',
      ],
      [
        text.bodyMedium,
        `Colours, type and elevation are bound to the ${bc.kitName} library (${bc.adapter.kitDescription}): switch ${bc.adapter.collections.sys} between ${bc.adapter.baseMode} and Dark to change the scheme.`,
      ],
      [text.titleMedium, 'Libraries'],
      ...libs.map((p): OverviewLine => [text.bodyMedium, `${p.name} (${p.project?.root}) · ${p.count ?? 0} components and directives`]),
    ];
    emitOverviewSection(bc, s, bc.config.docName, lines);
  }

  emitPage(bc: BuildContext, s: BuildScript, page: PageSpec): number {
    return page.project ? emitPage(bc, s, page.project) : 0;
  }

  handPages(_pages: PageSpec[]): string[] {
    return [];
  }
}
