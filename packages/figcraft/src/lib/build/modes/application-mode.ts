import * as path from 'node:path';
import { emitOverviewSection, type OverviewLine } from '../emit-overview';
import { emitPage, entriesOf } from '../emit-page';
import { emitScreens, screensOf } from '../emit-screens';
import type { BuildScript } from '../script';
import { splitEdge } from '../edge';
import { annotateMigrations } from '../annotations';
import { wirePrototype } from '../prototype';
import { diskIo, resolveTiers, type AppIo, type Tier } from '../tiers';
import { BuildError, type BuildContext, type BuildMode, type BuildProject, type PageSpec, type PostProcessor } from '../types';
import type { CacheEntry } from '../../capture/cache-types';

const EDGE = 'Edge Cases';

/** The pages of the design profile (docs/design/figcraft-guidelines.md), in order; `-` entries are separators. */
const TIER_PAGES: Tier[] = ['Components', 'Patterns', 'Layouts', 'Views', 'Overlays'];

/**
 * Application mode: one design file for an Angular application. Every component goes on the page of its tier
 * (Components, Patterns, Layouts, Views, Overlays), sections mirror the folders below the source root, Material
 * elements (and the elements of linked libraries) are instances of composable sets. The Screens page instances the
 * variants of the other pages along the chains of screens.json; the prototype is wired by the `wirePrototype`
 * post processor. `Third-party` and `Edge Cases` are drawn by hand: the build creates them empty and `keepIds`
 * carries their content over from the previous file.
 */
export class ApplicationMode implements BuildMode {
  readonly name = 'application' as const;
  private readonly tiers = new WeakMap<BuildContext, (entry: CacheEntry) => Tier>();

  constructor(private readonly io: AppIo = diskIo) {}

  validate(bc: BuildContext): void {
    if (!bc.projects.length) throw new BuildError('application mode needs at least one project with a capture');
  }

  private project(bc: BuildContext): BuildProject {
    return bc.projects[0];
  }

  private tierOf(bc: BuildContext): (entry: CacheEntry) => Tier {
    let f = this.tiers.get(bc);
    if (!f) this.tiers.set(bc, (f = resolveTiers(bc, this.project(bc), this.io)));
    return f;
  }

  /** the classes of a tier without their edge variants; the page `Edge Cases` holds the edge parts of every class */
  private entries(bc: BuildContext, tier: string): CacheEntry[] {
    const tierOf = this.tierOf(bc);
    const all = entriesOf(bc, this.project(bc));
    if (tier === EDGE) return all.flatMap((e) => splitEdge(e).edge ?? []);
    return all.filter((e) => tierOf(e) === tier).map((e) => splitEdge(e).normal);
  }

  private hasEdgeCases(bc: BuildContext): boolean {
    return this.entries(bc, EDGE).length > 0 || screensOf(bc, this.project(bc), 'edge').length > 0;
  }

  pages(bc: BuildContext): PageSpec[] {
    const tier = (name: Tier): PageSpec => ({ name, kind: 'tier', tier: name, select: true });
    const divider = (name: string): PageSpec => ({ name, kind: 'divider', select: false });
    return [
      { name: 'Foundations', kind: 'overview', select: true },
      { name: 'Third-party', kind: 'hand', select: true },
      tier('Components'),
      tier('Patterns'),
      divider('---'),
      tier('Layouts'),
      tier('Views'),
      tier('Overlays'),
      divider('- - -'),
      { name: 'Screens', kind: 'screens', select: true },
      // Generated when a showcase variant or a screen is an edge case, else drawn by hand and carried over.
      // DEVIATION: a generated Edge Cases page replaces the page of the previous file; hand-drawn frames on it are not carried.
      this.hasEdgeCases(bc) ? { name: EDGE, kind: 'tier', tier: EDGE, select: true } : { name: EDGE, kind: 'hand', select: true },
    ];
  }

  count(bc: BuildContext, page: PageSpec): number {
    if (page.kind === 'tier' && page.tier === EDGE) return this.entries(bc, EDGE).length + screensOf(bc, this.project(bc), 'edge').length;
    if (page.kind === 'tier' && page.tier) return this.entries(bc, page.tier).length;
    if (page.kind === 'screens') return screensOf(bc, this.project(bc), 'screens').length;
    return 0;
  }

  emitOverview(bc: BuildContext, s: BuildScript, pages: PageSpec[]): void {
    const text = bc.adapter.textStyles;
    // DEVIATION: the viewer's overview named the app, tools/figcraft and a project document; it is parametrized by the
    // document name and the kit.
    const lines: OverviewLine[] = [
      [text.headlineMedium, bc.config.docName],
      [
        text.bodyLarge,
        `${TIER_PAGES.join(', ')} are generated from the ng-prism styleguide (${bc.options.overview?.tool ?? '@rxap/figcraft'}). Do not edit them by hand: change the showcase or the component, then regenerate.`,
      ],
      [
        text.bodyMedium,
        `One component set per component, named like its Angular selector, on the page of its tier; sections mirror the folders below ${bc.config.sourceRoot ?? 'src/app'}. Variants are the ng-prism showcase variants times their states.`,
      ],
      [
        text.bodyMedium,
        `Angular Material elements are instances of the composable sets of ${bc.kitName} (${bc.adapter.kitDescription}). Colours, type and elevation are bound to its ${bc.adapter.collections.sys} variables: switch ${bc.adapter.collections.sys} between ${bc.adapter.baseMode} and Dark to change the scheme.`,
      ],
      [text.titleMedium, 'Pages'],
      ...pages.filter((p) => p.tier).map((p): OverviewLine => [text.bodyMedium, `${p.name} · ${p.count ?? 0} components`]),
    ];
    emitOverviewSection(bc, s, bc.config.docName, lines);
  }

  emitPage(bc: BuildContext, s: BuildScript, page: PageSpec): number {
    const project = this.project(bc);
    if (page.kind === 'screens') return emitScreens(bc, s, project, 'screens').count;
    if (page.kind !== 'tier' || !page.tier) return 0;
    const entries = this.entries(bc, page.tier);
    const rootName = path.basename(bc.config.sourceRoot ?? 'src/app');
    if (page.tier !== EDGE) return emitPage(bc, s, project, { entries, missing: page.tier === 'Components', rootName });
    // The edge screens first, the sets of the edge variants below them.
    const screens = emitScreens(bc, s, project, 'edge');
    return screens.count + emitPage(bc, s, project, { entries, missing: false, rootName, y0: screens.height, scope: 'edge' });
  }

  postProcessors(_bc: BuildContext): PostProcessor[] {
    return [wirePrototype, annotateMigrations];
  }

  handPages(pages: PageSpec[]): string[] {
    return pages.filter((p) => p.kind === 'hand').map((p) => p.name);
  }
}

