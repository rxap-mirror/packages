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
});

describe.each([
  ['application', new ApplicationMode()],
  ['kit', new KitMode()],
])('%s mode (stub)', (name, mode) => {
  it('is typed but not built yet', () => {
    expect(mode.name).toBe(name);
    const bc = testContext();
    expect(() => mode.validate(bc)).toThrow('not implemented yet (follow-up)');
    expect(() => mode.pages(bc)).toThrow('not implemented yet (follow-up)');
    expect(() => mode.emitOverview(bc, undefined as never, [])).toThrow('not implemented yet (follow-up)');
    expect(() => mode.emitPage(bc, undefined as never, undefined as never)).toThrow('not implemented yet (follow-up)');
    expect(() => mode.count(bc, undefined as never)).toThrow('not implemented yet (follow-up)');
    expect(() => mode.handPages([])).toThrow('not implemented yet (follow-up)');
  });
});
