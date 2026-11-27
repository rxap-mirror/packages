import { formatFiles, Tree } from '@nx/devkit';
import { addLink, emptyPrototype, type PrototypeCatalog } from '@rxap/figcraft';
import { readCatalog, requireProject, writeCatalog } from '../../lib/project-files';
import { LinkGeneratorSchema } from './schema';

export async function linkGenerator(tree: Tree, options: LinkGeneratorSchema) {
  const project = requireProject(options);
  const catalog = readCatalog<PrototypeCatalog>(tree, project, 'prototype.json', emptyPrototype);
  const { on, project: _project, skipFormat: _skip, ...rest } = options;
  addLink(catalog, { ...rest, ...(on && { text: on }) });
  writeCatalog(tree, project, 'prototype.json', catalog);
  if (!options.skipFormat) await formatFiles(tree);
}

export default linkGenerator;
