import { addProjectConfiguration, readJson, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { linkGenerator } from './generator';

const FILE = 'apps/viewer/figcraft/prototype.json';

describe('link generator', () => {
  let tree: Tree;
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    jest.spyOn(console, 'log').mockImplementation();
    addProjectConfiguration(tree, 'viewer', { root: 'apps/viewer', projectType: 'application' });
  });
  afterEach(() => jest.restoreAllMocks());

  it('creates prototype.json with the link', async () => {
    await linkGenerator(tree, { project: 'viewer', screen: '/', on: 'Open a manual', to: '/upload', skipFormat: true });
    expect(readJson(tree, FILE).links).toEqual([{ on: '/', text: 'Open a manual', to: '/upload' }]);
  });

  it('uses layer instead of text when asked', async () => {
    await linkGenerator(tree, { project: 'viewer', screen: '/', layer: 'button.logo', back: true, skipFormat: true });
    expect(readJson(tree, FILE).links[0]).toEqual({ on: '/', layer: 'button.logo', back: true });
  });

  it('writes stay with effect and why', async () => {
    await linkGenerator(tree, { project: 'viewer', screen: '/', on: 'Menu', stay: true, effect: 'same: opens menu', why: 'overlay', skipFormat: true });
    expect(readJson(tree, FILE).links[0]).toMatchObject({ stay: true, effect: 'same: opens menu', why: 'overlay' });
  });

  it('rejects a link without a target', async () => {
    await expect(linkGenerator(tree, { project: 'viewer', screen: '/', on: 'x', skipFormat: true })).rejects.toThrow(/exactly one/);
  });

  it('is idempotent and replaces the same click target', async () => {
    await linkGenerator(tree, { project: 'viewer', screen: '/', on: 'Go', to: '/a', skipFormat: true });
    await linkGenerator(tree, { project: 'viewer', screen: '/', on: 'Go', to: '/b', skipFormat: true });
    expect(readJson(tree, FILE).links).toEqual([{ on: '/', text: 'Go', to: '/b' }]);
  });
});
