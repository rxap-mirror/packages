import { formatFiles, getProjects, joinPathFragments, Tree } from '@nx/devkit';
import type { ExternalLibrary, FigcraftConfig } from '@rxap/figcraft';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { figcraftDir } from '../../lib/project-files';
import { PROFILE } from '../record-finding/generator';
import { UpdateLibraryGeneratorSchema } from './schema';

interface Composition {
  library?: { name?: string; version?: string | number };
  version?: string | number;
  sets?: Record<string, unknown>;
}

/** Numeric, dotted version compare ("2" > "1", "1.10" > "1.9"); falls back to string order. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny)) {
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

const versionOf = (c: Composition): string => String(c.library?.version ?? c.version ?? '0');

async function fetchFile(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not download ${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** The library file and its composition from a folder, an npm package or a release URL. */
async function readSource(tree: Tree, name: string, source: string): Promise<{ file: Buffer; composition: Buffer }> {
  const files = [`${name}.figcraft`, `${name}.composition.json`];
  if (/^https?:\/\//.test(source)) {
    const base = source.endsWith(`/${name}`) ? source : `${source.replace(/\/$/, '')}/${name}`;
    const [file, composition] = await Promise.all([fetchFile(`${base}.figcraft`), fetchFile(`${base}.composition.json`)]);
    return { file, composition };
  }
  let dir = path.resolve(tree.root, source);
  if (!fs.existsSync(dir)) {
    try {
      dir = path.dirname(require.resolve(`${source}/package.json`, { paths: [tree.root] }));
    } catch {
      throw new Error(`source ${source} is neither a folder, a package nor a URL`);
    }
  }
  const find = (f: string) => [path.join(dir, f), path.join(dir, 'design', f)].find((p) => fs.existsSync(p));
  const [figcraft, composition] = files.map(find);
  if (!figcraft) throw new Error(`${files[0]} not found in ${source}`);
  if (!composition) throw new Error(`${files[1]} not found in ${source}`);
  return { file: fs.readFileSync(figcraft), composition: fs.readFileSync(composition) };
}

/** The sets the profile lists under "Kit gaps". */
function gapSets(tree: Tree): string[] {
  if (!tree.exists(PROFILE)) return [];
  const section = (tree.read(PROFILE, 'utf-8') as string).split('## Kit gaps')[1] ?? '';
  return [...section.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
}

export async function updateLibraryGenerator(tree: Tree, options: UpdateLibraryGeneratorSchema) {
  const designDir = options.designDir ?? 'design';
  const { name } = options;
  console.log('figcraft update-library generator:', options);

  const { file, composition } = await readSource(tree, name, options.source);
  const next = JSON.parse(composition.toString()) as Composition;
  const compositionPath = joinPathFragments(designDir, `${name}.composition.json`);
  const previous = tree.exists(compositionPath) ? (JSON.parse(tree.read(compositionPath, 'utf-8') as string) as Composition) : undefined;

  if (previous && !options.force && compareVersions(versionOf(next), versionOf(previous)) < 0) {
    throw new Error(`downgrade of ${name} from ${versionOf(previous)} to ${versionOf(next)}; pass --force to allow it`);
  }

  tree.write(joinPathFragments(designDir, `${name}.figcraft`), file);
  tree.write(compositionPath, composition);

  const version = versionOf(next);
  for (const [project] of getProjects(tree)) {
    const configFile = joinPathFragments(figcraftDir(tree, project), 'figcraft.json');
    if (!tree.exists(configFile)) continue;
    const config = JSON.parse(tree.read(configFile, 'utf-8') as string) as Partial<FigcraftConfig>;
    const libraries: ExternalLibrary[] = (config.libraries ??= []);
    const entry = libraries.find((l) => l.name === name);
    // a project without a kit (not the kit itself) links the library that was just copied
    if (config.mode !== 'kit' && !config.kit) {
      config.kit = joinPathFragments(designDir, `${name}.figcraft`);
      config.composition ??= compositionPath;
    }
    if (entry) Object.assign(entry, { source: options.source, version });
    else libraries.push({ name, source: options.source, version });
    tree.write(configFile, JSON.stringify(config, null, 2) + '\n');
  }

  if (previous) {
    const changed = gapSets(tree).filter((s) => JSON.stringify(previous.sets?.[s]) !== JSON.stringify(next.sets?.[s]));
    if (changed.length) {
      console.log(`kit gaps whose set changed in ${name} ${version} - re-verify and close them if fixed: ${changed.join(', ')}`);
    }
  }

  if (!options.skipFormat) await formatFiles(tree);
}

export default updateLibraryGenerator;
