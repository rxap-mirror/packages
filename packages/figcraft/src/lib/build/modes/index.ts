import type { FigcraftMode } from '../../config/config';
import type { BuildMode } from '../types';
import { ApplicationMode } from './application-mode';
import { KitMode } from './kit-mode';
import { LibraryMode } from './library-mode';

export { ApplicationMode } from './application-mode';
export { KitMode } from './kit-mode';
export { LibraryMode, commonDir } from './library-mode';

/** The strategy that builds the design file of a mode. */
export function modeFor(mode: FigcraftMode): BuildMode {
  switch (mode) {
    case 'library':
      return new LibraryMode();
    case 'application':
      return new ApplicationMode();
    case 'kit':
      return new KitMode();
  }
}
