import { formatFiles, getProjects, joinPathFragments, readProjectConfiguration, Tree, visitNotIgnoredFiles } from '@nx/devkit';
import { DEFAULT_OVERLAY_OPENERS, emptyOverrides, emptyPrototype } from '@rxap/figcraft';
import { GenerateSerializedSchematicFile } from '@rxap/workspace-utilities';
import { applyTargets, prismOutputPath, writeConfig, writeIfMissing } from '../../lib/init-project';
import { overridesDocPath } from '../../lib/project-files';
import { PROFILE } from '../record-finding/generator';
import initGenerator from '../init/generator';
import { syncScreensGenerator } from '../sync-screens/generator';
import { profileTemplate } from './profile';
import { InitApplicationGeneratorSchema } from './schema';

const OVERRIDE_PATTERNS: [string, RegExp][] = [
  ['::ng-deep', /::ng-deep/],
  ['.mat-mdc-* selectors', /\.mat-mdc-[\w-]+/],
  ['!important', /!important/],
  ['ViewEncapsulation.None', /ViewEncapsulation\.None/],
];

function sourceFiles(tree: Tree, dir: string): string[] {
  const files: string[] = [];
  visitNotIgnoredFiles(tree, dir, (f) => {
    if (/\.(ts|scss|css|html)$/.test(f) && !/\.(spec|test|showcase)\./.test(f)) files.push(f);
  });
  return files;
}

/** Where the application overrides the design system: the audit `material-overrides.md` starts from. */
export function auditOverrides(tree: Tree, files: string[], sourceRoot: string): string {
  const rows: string[] = [];
  for (const f of files) {
    const text = tree.read(f, 'utf-8') as string;
    const hits = OVERRIDE_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
    if (hits.length) rows.push(`- \`${f.replace(`${sourceRoot}/`, '')}\`: ${hits.join(', ')}`);
  }
  return `# Overrides of the design system

CSS that restyles the design system is an error: it is not drawn. Fix the code, or accept the difference in
\`overrides.json\` (category \`override\`) with a reason.

${rows.length ? rows.join('\n') : '_none found_'}
`;
}

/**
 * Components but no @Showcase. The decorators of a class are everything between the previous class and this one, in any
 * order (`@Showcase<T>({...})` is written before `@Component` as often as after it).
 */
export function missingShowcases(tree: Tree, files: string[]): string[] {
  const missing: string[] = [];
  for (const f of files.filter((x) => x.endsWith('.ts'))) {
    const text = tree.read(f, 'utf-8') as string;
    let from = 0;
    for (const m of text.matchAll(/export\s+(?:abstract\s+)?class\s+(\w+)/g)) {
      const decorators = text.slice(from, m.index);
      from = m.index + m[0].length;
      if (/@Component\s*\(/.test(decorators) && !/@Showcase\b/.test(decorators)) missing.push(m[1]);
    }
  }
  return missing;
}

function bootstrapInfo(tree: Tree, sourceRoot: string): { cls?: string; selector?: string } {
  const main = joinPathFragments(sourceRoot, 'main.ts');
  if (!tree.exists(main)) return {};
  const cls = /bootstrapApplication\(\s*(\w+)/.exec(tree.read(main, 'utf-8') as string)?.[1];
  if (!cls) return {};
  for (const f of sourceFiles(tree, sourceRoot)) {
    const text = tree.read(f, 'utf-8') as string;
    if (new RegExp(`export\\s+class\\s+${cls}\\b`).test(text)) {
      return { cls, selector: /selector:\s*['"`]([^'"`]+)['"`]/.exec(text)?.[1] };
    }
  }
  return { cls };
}

export async function initApplicationGenerator(tree: Tree, options: InitApplicationGeneratorSchema) {
  if (!options.project) throw new Error('the project option is required');
  const name = options.project;
  const project = getProjects(tree).get(name);
  if (!project) throw new Error(`unknown project ${name}`);
  if (project.projectType !== 'application') throw new Error(`${name} is not an application; use init-library for libraries`);
  console.log('figcraft init-application generator:', options);

  await initGenerator(tree, { skipFormat: true });

  const sourceRoot = project.sourceRoot ?? joinPathFragments(project.root, 'src');
  const appDir = joinPathFragments(sourceRoot, 'app');
  const { cls, selector } = bootstrapInfo(tree, sourceRoot);
  const routes = options.routes ?? (tree.exists(joinPathFragments(appDir, 'app.routes.ts')) ? joinPathFragments(appDir, 'app.routes.ts') : undefined);
  const designFile = options.designFile ?? joinPathFragments(sourceRoot, 'app.figcraft');
  const prism = options.prismProject ? readProjectConfiguration(tree, options.prismProject) : project;

  writeConfig(
    tree,
    name,
    {
      mode: 'application',
      adapter: 'material',
      docName: options.docName ?? name,
      designFile,
      sourceRoot: appDir,
      rootSelector: options.rootSelector ?? selector,
      routes,
      viewports: options.viewports ?? [1440, 390],
      overlayOpeners: DEFAULT_OVERLAY_OPENERS,
      prismOutputPath: prismOutputPath(prism, options.prismProject ?? name),
      overridesDoc: options.overridesDoc,
    },
    options.overwrite,
  );

  const dir = joinPathFragments(project.root, 'figcraft');
  writeIfMissing(tree, joinPathFragments(dir, 'overrides.json'), JSON.stringify(emptyOverrides(), null, 2) + '\n');
  writeIfMissing(tree, joinPathFragments(dir, 'prototype.json'), JSON.stringify(emptyPrototype(), null, 2) + '\n');

  await syncScreensGenerator(tree, { project: name, rootClass: cls ?? 'AppComponent', skipFormat: true });

  const files = sourceFiles(tree, appDir);
  writeIfMissing(tree, options.overridesDoc ?? overridesDocPath(tree, name), auditOverrides(tree, files, sourceRoot));
  if (!options.skipProfile) writeIfMissing(tree, PROFILE, profileTemplate(name, designFile));

  const missing = missingShowcases(tree, files);
  if (missing.length) {
    console.warn(
      `${missing.length} component(s) have no @Showcase and will not be in the design: ${missing.join(', ')}. ` +
        'Add showcases with @rxap/plugin-ng-prism.',
    );
  }

  applyTargets(tree, name, { 'figcraft-build': { syncGenerators: ['@rxap/plugin-figcraft:sync-screens'] } }, designFile);

  GenerateSerializedSchematicFile(tree, project.root, '@rxap/plugin-figcraft', 'init-application', {
    designFile: options.designFile,
    docName: options.docName,
    rootSelector: options.rootSelector,
    routes: options.routes,
    viewports: options.viewports,
    prismProject: options.prismProject,
  });

  if (!options.skipFormat) await formatFiles(tree);
}

export default initApplicationGenerator;
