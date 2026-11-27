import { formatFiles, getProjects, joinPathFragments, readProjectConfiguration, Tree, updateProjectConfiguration } from '@nx/devkit';
import { emptyOverrides } from '@rxap/figcraft';
import { GenerateSerializedSchematicFile } from '@rxap/workspace-utilities';
import { applyTargets, prismOutputPath, writeConfig, writeIfMissing } from '../../lib/init-project';
import initGenerator from '../init/generator';
import { InitKitGeneratorSchema } from './schema';

export async function initKitGenerator(tree: Tree, options: InitKitGeneratorSchema) {
  if (!options.projects?.length) throw new Error('give the projects of the styleguides (projects)');
  if (!options.libraryName) throw new Error('give the libraryName of the kit');
  console.log('figcraft init-kit generator:', options);

  await initGenerator(tree, { skipFormat: true });

  for (const name of options.projects) {
    const project = getProjects(tree).get(name);
    if (!project) throw new Error(`unknown project ${name}`);
    const designFile = options.designFile ?? joinPathFragments(project.root, `${options.libraryName}.figcraft`);
    writeConfig(
      tree,
      name,
      {
        mode: 'kit',
        adapter: 'material',
        docName: options.libraryName,
        designFile,
        composition: options.composition ?? joinPathFragments(project.root, `${options.libraryName}.composition.json`),
        compose: joinPathFragments(project.root, 'figcraft', 'compose.json'),
        publish: true,
        prismOutputPath: prismOutputPath(project, name),
      },
      options.overwrite,
    );
    const dir = joinPathFragments(project.root, 'figcraft');
    writeIfMissing(tree, joinPathFragments(dir, 'compose.json'), '{}\n');
    writeIfMissing(tree, joinPathFragments(dir, 'overrides.json'), JSON.stringify(emptyOverrides(), null, 2) + '\n');
    applyTargets(tree, name, {}, designFile);

    const configured = readProjectConfiguration(tree, name);
    configured.targets!['figcraft-update-test'] ??= {
      executor: 'nx:run-commands',
      options: { command: 'figcraft update-test --config {projectRoot}/figcraft/figcraft.json' },
    };
    updateProjectConfiguration(tree, name, configured);

    GenerateSerializedSchematicFile(tree, project.root, '@rxap/plugin-figcraft', 'init-kit', {
      libraryName: options.libraryName,
      designFile: options.designFile,
      composition: options.composition,
    });
  }

  if (!options.skipFormat) await formatFiles(tree);
}

export default initKitGenerator;
