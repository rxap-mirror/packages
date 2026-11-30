// `figcraft capture|build|verify|changes|update-test`: the core without Nx. Nx workspaces use the executors of
// @rxap/plugin-figcraft; the fork of angular/components (Bazel/pnpm) and any other repository uses this CLI.
import { parseArgs } from 'node:util';
import * as path from 'node:path';
import { loadProject } from '../config/load-project';
import type { FigcraftConfig } from '../config/config';
import { selectorClasses } from '../capture/selector-classes';
import { mergeCompositions } from '../capture/merge-composition';

export interface CliDeps {
  capture(options: any): Promise<{ exitCode: number; errors: string[] }>;
  build(options: any): Promise<{ exitCode: number; errors: string[]; warnings: string[] }>;
  verify(options: any): Promise<{ exitCode: number; reports: { md: string }; result: { findings: unknown[] } }>;
  /** the open design changes of a design file */
  changes(file: string): { nodeId: string; name: string; page: string; property: string }[];
  formatChanges?(changes: unknown[]): string;
  updateTest(options: any): Promise<{ exitCode: number }>;
  stdout(message: string): void;
  stderr(message: string): void;
}

export const USAGE = `usage: figcraft <command> [options]

commands:
  capture|build|verify|changes|update-test

options:
  --root <dir>              workspace root (default: the current directory)
  --config <file>           figcraft.json (default: figcraft/figcraft.json)
  --project <name>          project name: cache folder and prism keys (default: the folder name)
  --only <A,B>              capture/build only these classes
  --viewports <w,h>         capture: viewport widths
  --hinting <none|default>  capture: font hinting
  --keep-design-changes     build: keep designer changes instead of aborting
  --no-annotations          build: no migration annotations
  --checks <list>           verify: coverage,visual,layout,prototype,tiers,references,instances
  --modes <list>            verify: light,dark
  --design-dir <dir>        folder of the files of external libraries (default: design)
  --help
`;

const list = (v?: string): string[] | undefined => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

export async function runCli(argv: string[], deps: CliDeps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        root: { type: 'string' },
        config: { type: 'string' },
        project: { type: 'string' },
        only: { type: 'string' },
        viewports: { type: 'string' },
        hinting: { type: 'string' },
        'keep-design-changes': { type: 'boolean' },
        'no-annotations': { type: 'boolean' },
        checks: { type: 'string' },
        modes: { type: 'string' },
        'design-dir': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    deps.stderr(`${(e as Error).message}\n${USAGE}`);
    return 1;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    deps.stdout(USAGE);
    return 0;
  }
  const command = positionals[0];
  if (!command) {
    deps.stderr(USAGE);
    return 1;
  }
  if (!['capture', 'build', 'verify', 'changes', 'update-test'].includes(command)) {
    deps.stderr(`unknown command ${command}\n${USAGE}`);
    return 1;
  }

  try {
    const workspaceRoot = path.resolve(values.root ?? process.cwd());
    const configPath = values.config ?? 'figcraft/figcraft.json';
    const project = loadProject(workspaceRoot, configPath);
    const name = values.project ?? path.basename(workspaceRoot);
    const projectRoot = project.projectRoot || '.';
    const config: FigcraftConfig = {
      ...project.config,
      ...(values.viewports && { viewports: list(values.viewports)!.map(Number) }),
      ...(values.hinting && { hinting: values.hinting as 'none' | 'default' }),
    };
    const designDir = values['design-dir'] ?? 'design';
    const linkedLibraries = config.libraries.map((l) => ({
      name: l.name,
      file: path.resolve(workspaceRoot, designDir, `${l.name}.figcraft`),
      composition: path.resolve(workspaceRoot, designDir, `${l.name}.composition.json`),
    }));

    switch (command) {
      case 'capture': {
        const dist = project.prismDist;
        if (!dist) throw new Error('no styleguide build: set prismOutputPath in figcraft.json');
        const result = await deps.capture({
          workspaceRoot,
          config,
          projects: [{ name, root: projectRoot, packageName: config.pageName ?? name, dist }],
          only: list(values.only),
          screens: project.screens,
          overrides: project.overrides,
          composition: mergeCompositions(project.composition?.sets, linkedLibraries.map((l) => l.composition)),
          compose: project.compose,
        });
        result.errors.forEach((e) => deps.stderr(e));
        return result.exitCode === 0 ? 0 : 2;
      }
      case 'build': {
        const result = await deps.build({
          workspaceRoot,
          config,
          projects: [{ name, root: projectRoot, packageName: config.pageName ?? name, pageName: config.pageName, group: config.group }],
          only: list(values.only),
          keepDesignChanges: values['keep-design-changes'] ?? false,
          annotations: values['no-annotations'] ? false : config.annotations,
          overrides: project.overrides,
          linkedLibraries,
          warn: (m: string) => deps.stderr(m),
        });
        result.errors.forEach((e) => deps.stderr(e));
        return result.exitCode === 0 ? 0 : 2;
      }
      case 'verify': {
        const cacheDir = path.resolve(workspaceRoot, config.cacheDir);
        const result = await deps.verify({
          file: path.resolve(workspaceRoot, config.designFile),
          outDir: path.join(cacheDir, 'verify'),
          cacheDir,
          projects: [{ name, packageName: config.pageName ?? name, classes: selectorClasses(workspaceRoot, { root: projectRoot }) }],
          overrides: project.overrides ?? { defaults: {}, classes: {}, accept: [] },
          thresholds: config.thresholds,
          kitName: config.libraries[0]?.name ?? 'angular-components',
          checks: list(values.checks),
          modes: list(values.modes),
          workspaceRoot,
        });
        deps.stdout(`${result.result.findings.length} finding(s); report: ${result.reports.md}`);
        return result.exitCode === 0 ? 0 : 2;
      }
      case 'changes': {
        const changes = deps.changes(path.resolve(workspaceRoot, config.designFile));
        if (!changes.length) {
          deps.stdout('No design changes.');
          return 0;
        }
        deps.stdout(deps.formatChanges ? deps.formatChanges(changes) : changes.map((c) => `${c.page} / ${c.name}: ${c.property}`).join('\n'));
        return 2;
      }
      default: {
        const result = await deps.updateTest({ workspaceRoot, config });
        return result.exitCode === 0 ? 0 : 2;
      }
    }
  } catch (e) {
    deps.stderr((e as Error).message);
    return 1;
  }
}
