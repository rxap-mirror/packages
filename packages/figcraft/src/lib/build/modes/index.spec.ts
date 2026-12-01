import { testContext } from '../testing';
import { ApplicationMode } from './application-mode';
import { KitMode } from './kit-mode';
import { LibraryMode } from './library-mode';
import { modeFor } from './index';

describe('modeFor', () => {
  it('picks the strategy of the configured mode', () => {
    expect(modeFor('library')).toBeInstanceOf(LibraryMode);
    expect(modeFor('application')).toBeInstanceOf(ApplicationMode);
    expect(modeFor('kit')).toBeInstanceOf(KitMode);
  });

  it('every mode is a complete strategy', () => {
    const bc = testContext();
    for (const mode of [new LibraryMode(), new ApplicationMode(), new KitMode()]) {
      expect(() => mode.validate(bc)).not.toThrow(/not implemented/);
      expect(typeof mode.handPages).toBe('function');
    }
  });
});
