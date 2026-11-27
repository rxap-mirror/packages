import { ConfigError, parseConfig, type FigcraftConfig } from '@rxap/figcraft';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface LoadedProject {
  config: FigcraftConfig;
  /** the project root, relative to the workspace root (the folder above `figcraft/`) */
  projectRoot: string;
  /** absolute folder of the static styleguide build */
  prismDist?: string;
  screens?: any;
  prototype?: any;
  overrides?: any;
  compose?: any;
  composition?: any;
}

const readJsonIf = (file: string): any => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined);

/** Reads figcraft.json (validated, with defaults) and the catalogues next to it. */
export function loadProject(workspaceRoot: string, configPath: string): LoadedProject {
  const file = path.resolve(workspaceRoot, configPath);
  if (!fs.existsSync(file)) throw new Error(`figcraft config not found: ${configPath}`);
  let config: FigcraftConfig;
  try {
    config = parseConfig(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    if (e instanceof ConfigError) throw new Error(`${configPath}: ${e.message}`);
    throw new Error(`${configPath} is not valid JSON: ${(e as Error).message}`);
  }
  const dir = path.dirname(file);
  const abs = (p?: string) => (p ? path.resolve(workspaceRoot, p) : undefined);
  const composition = readJsonIf(abs(config.composition) ?? '');
  return {
    config,
    projectRoot: path.relative(workspaceRoot, path.dirname(dir)).split(path.sep).join('/'),
    prismDist: abs(config.prismOutputPath),
    screens: readJsonIf(path.join(dir, 'screens.json')),
    prototype: readJsonIf(path.join(dir, 'prototype.json')),
    overrides: readJsonIf(path.join(dir, 'overrides.json')),
    compose: readJsonIf(abs(config.compose) ?? ''),
    composition,
  };
}
