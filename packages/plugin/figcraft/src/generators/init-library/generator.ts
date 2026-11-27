import { formatFiles, getProjects, joinPathFragments, readJson, Tree } from '@nx/devkit';
import { emptyOverrides } from '@rxap/figcraft';
import { CoerceArrayItems } from '@rxap/utilities';
import { GenerateSerializedSchematicFile } from '@rxap/workspace-utilities';
import { applyTargets, prismOutputPath, writeConfig, writeIfMissing } from '../../lib/init-project';
import initGenerator from '../init/generator';
import { InitLibraryGeneratorSchema } from './schema';

export async function initLibraryGenerator(tree: Tree, options: InitLibraryGeneratorSchema) {
  const names: string[] = [];
  CoerceArrayItems(names, options.projects ?? []);
  if (options.project) CoerceArrayItems(names, [options.project]);
  if (!names.length) throw new Error('give a project or projects');
  console.log('figcraft init-library generator:', options);

  await initGenerator(tree, { skipFormat: true });

  const projects = getProjects(tree);
  for (const name of names) {
    const project = projects.get(name);
    if (!project) throw new Error(`unknown project ${name}`);
    if (project.projectType !== 'library') {
      console.warn(`${name} is not a library, skipped (use init-application for applications)`);
      continue;
    }
    if (!project.targets?.['prism-build']) {
      console.warn(`${name} has no prism-build target, skipped: set it up with @rxap/plugin-ng-prism:init-library first`);
      continue;
    }

    const pkgFile = joinPathFragments(project.root, 'package.json');
    const npmName: string | undefined = tree.exists(pkgFile) ? readJson(tree, pkgFile).name : undefined;
    const designFile =
      options.designFile ?? joinPathFragments(project.sourceRoot ?? joinPathFragments(project.root, 'src'), `${name}.figcraft`);
    writeConfig(
      tree,
      name,
      {
        mode: 'library',
        adapter: 'material',
        docName: options.docName ?? name,
        designFile,
        pageName: options.pageName ?? npmName ?? name,
        group: options.group,
        publish: options.publish,
        kit: options.kit,
        composition: options.composition,
        prismOutputPath: prismOutputPath(project, name),
      },
      options.overwrite,
    );
    writeIfMissing(
      tree,
      joinPathFragments(project.root, 'figcraft', 'overrides.json'),
      JSON.stringify(emptyOverrides(), null, 2) + '\n',
    );
    applyTargets(tree, name, {}, designFile);

    GenerateSerializedSchematicFile(tree, project.root, '@rxap/plugin-figcraft', 'init-library', {
      designFile: options.designFile,
      docName: options.docName,
      pageName: options.pageName,
      group: options.group,
      publish: options.publish,
      kit: options.kit,
      composition: options.composition,
    });
  }

  if (!options.skipFormat) await formatFiles(tree);
}

export default initLibraryGenerator;
