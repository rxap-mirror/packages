import { formatFiles, readNxJson, Tree, updateNxJson } from '@nx/devkit';
import {
  AddPackageJsonDevDependency,
  CoerceIgnorePattern,
  CoerceTargetDefaults,
  GenerateSerializedSchematicFile,
  Strategy,
} from '@rxap/workspace-utilities';
import { assertFigcraftCliVersion } from '@rxap/figcraft';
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

  // the targets need figcraft-cli >= 0.19: say so now instead of in the first build
  try {
    assertFigcraftCliVersion();
  } catch (e) {
    console.warn(`figcraft init: ${(e as Error).message}`);
  }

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

const DESIGN_FILES = '!{projectRoot}/**/*.figcraft';

function initTargetDefaults(tree: Tree, designDir: string) {
  const nxJson = readNxJson(tree) ?? {};

  // The design file of a project lives inside the project and changes bytes on every build: left in the
  // `default` input it would invalidate the next run of every task of that project (and, through `^default`, of
  // every dependent). Excluding it here applies to all tasks and to `^default`.
  nxJson.namedInputs ??= {};
  const named = (nxJson.namedInputs['default'] ??= ['{projectRoot}/**/*']);
  if (!named.includes(DESIGN_FILES)) named.push(DESIGN_FILES);
  // A build is invalidated by its sources, the sources of its dependencies (their design files link into it), the
  // configuration and the kit. Design files themselves are outputs and change bytes on every build, so they are
  // excluded first; the kit file is added back after the exclusion.
  const exclude = '!{workspaceRoot}/**/*.figcraft';
  const configuration = '{projectRoot}/figcraft/**/*';
  const kit = `{workspaceRoot}/${designDir}/*.figcraft`;
  const inputs = ['default', '^default', exclude, configuration, kit];
  const readInputs = ['default', exclude, configuration];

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
      // Not cached: the design file is both the output and, for the next run, what a designer edited. A cache hit would
      // restore the old output over those edits without a warning. The build is fast; the capture is the cached part.
      cache: false,
      dependsOn: ['^figcraft-build', 'figcraft-capture'],
      inputs,
    },
    Strategy.MERGE,
  );
  // an older init cached the build and declared the design file as its output
  const build = nxJson.targetDefaults?.['figcraft-build'] as { cache?: boolean; outputs?: string[] } | undefined;
  if (build && !Array.isArray(build)) {
    build.cache = false;
    if (JSON.stringify(build.outputs) === JSON.stringify(['{options.output}'])) delete build.outputs;
  }
  CoerceTargetDefaults(
    nxJson,
    'figcraft-verify',
    { cache: false, dependsOn: ['figcraft-build'], inputs: readInputs },
    Strategy.MERGE,
  );
  CoerceTargetDefaults(nxJson, 'figcraft-changes', { cache: false, inputs: readInputs }, Strategy.MERGE);

  updateNxJson(tree, nxJson);
}

export default initGenerator;
