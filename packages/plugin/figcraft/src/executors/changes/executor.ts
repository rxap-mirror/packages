import { ExecutorContext } from '@nx/devkit';
import { detectChanges, formatChanges, readFigcraftDoc } from '@rxap/figcraft';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadProject } from '../../lib/load-project';
import { ChangesExecutorSchema } from './schema';

export default async function changesExecutor(options: ChangesExecutorSchema, context: ExecutorContext): Promise<{ success: boolean }> {
  try {
    const name = context.projectName;
    if (!name) throw new Error('the changes executor runs for a project');
    const root = context.projectsConfigurations.projects[name].root;
    const project = loadProject(context.root, options.config ?? `${root}/figcraft/figcraft.json`);
    const file = path.resolve(context.root, options.output ?? project.config.designFile);
    if (!fs.existsSync(file)) throw new Error(`design file ${path.relative(context.root, file)} does not exist yet; run figcraft-build first`);

    const changes = detectChanges(readFigcraftDoc(file));
    if (!changes.length) {
      console.log('No design changes: the file equals what the code generates.');
      return { success: true };
    }
    console.log(formatChanges(changes));
    return { success: false };
  } catch (e) {
    console.error((e as Error).message);
    return { success: false };
  }
}
