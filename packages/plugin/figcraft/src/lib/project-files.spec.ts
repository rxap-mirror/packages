import { addProjectConfiguration, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { figcraftDir, readCatalog, writeCatalog } from './project-files';

describe('project files', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
  });

  it('puts the files into <projectRoot>/figcraft', () => {
    expect(figcraftDir(tree, 'viewer')).toBe('apps/viewer/figcraft');
  });

  it('fails for an unknown project', () => {
    expect(() => figcraftDir(tree, 'nope')).toThrow();
  });

  it('returns the fallback for a missing file and does not write it', () => {
    expect(readCatalog(tree, 'viewer', 'screens.json', () => ({ screens: [] }))).toEqual({ screens: [] });
    expect(tree.exists('apps/viewer/figcraft/screens.json')).toBe(false);
  });

  it('round-trips a catalogue', () => {
    writeCatalog(tree, 'viewer', 'screens.json', { screens: [1] });
    expect(readCatalog(tree, 'viewer', 'screens.json', () => ({}))).toEqual({ screens: [1] });
  });

  it('reports a file that is not valid json with its path', () => {
    tree.write('apps/viewer/figcraft/screens.json', '{ nope');
    expect(() => readCatalog(tree, 'viewer', 'screens.json', () => ({}))).toThrow(/apps\/viewer\/figcraft\/screens\.json/);
  });
});
