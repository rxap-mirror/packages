import type { BuildScript } from '../script';
import type { BuildContext, BuildMode, PageSpec } from '../types';

const todo = (): never => {
  throw new Error('kit mode: not implemented yet (follow-up)');
};

/**
 * Kit mode (follow-up): the kit itself (variables, styles, the composable `Compose/…` sets from compose.json and the
 * composition.json contract writer).
 */
export class KitMode implements BuildMode {
  readonly name = 'kit' as const;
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
