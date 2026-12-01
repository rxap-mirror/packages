import { formatFiles, joinPathFragments, Tree } from '@nx/devkit';
import { acceptFinding, emptyOverrides, type OverridesCatalog, type Region } from '@rxap/figcraft';
import { appendOnce, figcraftDir, readCatalog, requireProject, writeCatalog } from '../../lib/project-files';
import { RecordFindingGeneratorSchema } from './schema';

export const PROFILE = 'docs/design/figcraft-guidelines.md';

function parseRegion(region: string): Region {
  const n = region.split(',').map((x) => Number(x.trim()));
  if (n.length !== 4 || n.some((x) => !Number.isFinite(x))) {
    throw new Error(`region must be "x,y,width,height", got "${region}"`);
  }
  return { x: n[0], y: n[1], width: n[2], height: n[3] };
}

export async function recordFindingGenerator(tree: Tree, options: RecordFindingGeneratorSchema) {
  const project = requireProject(options);
  const catalog = readCatalog<OverridesCatalog>(tree, project, 'overrides.json', emptyOverrides);
  const entry = acceptFinding(catalog, {
    key: options.key,
    category: options.category,
    why: options.why,
    ...(options.region && { region: parseRegion(options.region) }),
    ...(options.set && { set: options.set }),
  });
  writeCatalog(tree, project, 'overrides.json', catalog);

  const marker = `<!-- ${entry.key}${entry.region ? ` @${JSON.stringify(entry.region)}` : ''} -->`;
  if (entry.category === 'override') {
    appendOnce(
      tree,
      joinPathFragments(figcraftDir(tree, project), 'material-overrides.md'),
      '# Overrides of the design system',
      marker,
      `${marker}\n- \`${entry.key}\`: ${entry.why}`,
    );
  } else if (entry.category === 'kit-gap') {
    appendOnce(
      tree,
      PROFILE,
      '# FigCraft guidelines',
      marker,
      `${tree.exists(PROFILE) && (tree.read(PROFILE, 'utf-8') as string).includes('## Kit gaps') ? '' : '## Kit gaps\n\n'}${marker}\n- **${entry.set}** (\`${entry.key}\`): ${entry.why}`,
    );
  }

  if (!options.skipFormat) await formatFiles(tree);
}

export default recordFindingGenerator;
