import { formatFiles, Tree } from '@nx/devkit';
import { addScreen, addScreenState, emptyScreens, type ScreensCatalog } from '@rxap/figcraft';
import { GenerateSerializedSchematicFile, GetProjectRoot } from '@rxap/workspace-utilities';
import { readCatalog, requireProject, writeCatalog } from '../../lib/project-files';
import { ScreenGeneratorSchema } from './schema';

export async function screenGenerator(tree: Tree, options: ScreenGeneratorSchema) {
  const project = requireProject(options);
  const catalog = readCatalog<ScreensCatalog>(tree, project, 'screens.json', emptyScreens);

  if (options.chain?.length) {
    addScreen(catalog, {
      route: options.route,
      ...(options.group && { group: options.group }),
      chain: options.chain.map((c) => ({ class: c })),
      ...(options.viewports?.length && { viewports: options.viewports }),
      ...(options.edgeCase && { edgeCase: true }),
    });
  } else {
    if (!options.label) throw new Error('give a label for the state, or a chain for a new screen');
    addScreenState(catalog, {
      route: options.route,
      label: options.label,
      act: options.act,
      viewports: options.viewports,
      edgeCase: options.edgeCase,
      ...(options.overlay && { overlay: { class: options.overlay, click: options.click ?? [], level: options.level ?? [] } }),
    });
  }

  writeCatalog(tree, project, 'screens.json', catalog);
  GenerateSerializedSchematicFile(tree, GetProjectRoot(tree, project), '@rxap/plugin-figcraft', 'screen', options);
  if (!options.skipFormat) await formatFiles(tree);
}

export default screenGenerator;
