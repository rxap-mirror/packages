import { formatFiles, readNxJson, Tree, updateNxJson } from '@nx/devkit';
import {
  AddPackageJsonDevDependency,
  CoerceIgnorePattern,
  CoerceTargetDefaults,
  GenerateSerializedSchematicFile,
  Strategy,
} from '@rxap/workspace-utilities';
import { InitGeneratorSchema } from './schema';

/** Version of the figcraft core a generated workspace depends on (set by the release). */
export const FIGCRAFT_VERSION = '^0.0.1-dev.0';
/** Newest playwright release older than seven days when this plugin was written (supply-chain cooldown). */
export const PLAYWRIGHT_VERSION = '1.65.1';

export const LFS_RULE = '*.figcraft filter=lfs diff=lfs merge=lfs -text';
export const CACHE_DIR = 'tmp/figcraft-cache';

export async function initGenerator(tree: Tree, options: InitGeneratorSchema) {
  options.designDir ??= 'design';
  console.log('figcraft init generator:', options);

  await AddPackageJsonDevDependency(tree, '@rxap/figcraft', FIGCRAFT_VERSION, { soft: true });
  await AddPackageJsonDevDependency(tree, 'playwright', PLAYWRIGHT_VERSION, { soft: true });

  initTargetDefaults(tree, options.designDir);

  CoerceIgnorePattern(tree, '.gitattributes', [LFS_RULE]);
  CoerceIgnorePattern(tree, '.gitignore', [CACHE_DIR]);

  GenerateSerializedSchematicFile(tree, '/', '@rxap/plugin-figcraft', 'init', {
    designDir: options.designDir,
    kit: options.kit,
  });

  if (!options.skipFormat) {
    await formatFiles(tree);
  }
}

function initTargetDefaults(tree: Tree, designDir: string) {
  const nxJson = readNxJson(tree) ?? {};
  const inputs = ['default', '{projectRoot}/figcraft/**/*', `{workspaceRoot}/${designDir}/*.figcraft`];

  CoerceTargetDefaults(
    nxJson,
    'figcraft-capture',
    {
      cache: true,
      dependsOn: ['prism-build'],
      inputs,
      outputs: [`{workspaceRoot}/${CACHE_DIR}/{projectName}`],
    },
    Strategy.MERGE,
  );
  CoerceTargetDefaults(
    nxJson,
    'figcraft-build',
    {
      cache: true,
      dependsOn: ['^figcraft-build', 'figcraft-capture'],
      inputs,
      outputs: ['{options.output}'],
    },
    Strategy.MERGE,
  );
  CoerceTargetDefaults(
    nxJson,
    'figcraft-verify',
    { cache: false, dependsOn: ['figcraft-build'], inputs },
    Strategy.MERGE,
  );
  CoerceTargetDefaults(nxJson, 'figcraft-changes', { cache: false, inputs }, Strategy.MERGE);

  updateNxJson(tree, nxJson);
}

export default initGenerator;
