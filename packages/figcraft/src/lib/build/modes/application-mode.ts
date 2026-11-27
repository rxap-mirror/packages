import type { BuildScript } from '../script';
import type { BuildContext, BuildMode, PageSpec } from '../types';

const todo = (): never => {
  throw new Error('application mode: not implemented yet (follow-up)');
};

/**
 * Application mode (follow-up): tiers (Components, Patterns, Layouts, Views, Overlays), the screens page with the
 * prototype wiring, hand pages, edge cases, annotations. It plugs into the build as a `BuildMode` plus a
 * `PostProcessor` for `wirePrototype`; see docs/build.md.
 */
export class ApplicationMode implements BuildMode {
  readonly name = 'application' as const;
  validate(_bc: BuildContext): void {
    todo();
  }
  pages(_bc: BuildContext): PageSpec[] {
    return todo();
  }
  count(_bc: BuildContext, _page: PageSpec): number {
    return todo();
  }
  emitOverview(_bc: BuildContext, _s: BuildScript, _pages: PageSpec[]): void {
    todo();
  }
  emitPage(_bc: BuildContext, _s: BuildScript, _page: PageSpec): number {
    return todo();
  }
  handPages(_pages: PageSpec[]): string[] {
    return todo();
  }
}
