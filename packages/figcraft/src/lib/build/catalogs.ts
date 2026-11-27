// The catalogues of the application build: screens.json, prototype.json and overrides.json of the project
// (`<project root>/figcraft/`), and what the capture recorded per screen (`<cacheDir>/<project>/screens.json`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ScreensOutput } from '../capture/cache-types';
import { cachePaths } from '../capture/jobs';
import { emptyOverrides, emptyPrototype, emptyScreens, type OverridesCatalog, type PrototypeCatalog, type ScreensCatalog, type Viewport } from '../catalog/catalog';
import { readJson } from '../util/fs';
import type { BuildContext, BuildProject } from './types';

export interface ResolvedCatalogs {
  screens: ScreensCatalog;
  prototype: PrototypeCatalog;
  overrides: OverridesCatalog;
  captured: ScreensOutput['screens'];
}

const readIf = <T>(file: string): T | undefined => (fs.existsSync(file) ? readJson<T>(file) : undefined);

/** The catalogues of a project: the ones in the build options, else the files of the project; empty ones for none. */
export function catalogsOf(bc: BuildContext, project: BuildProject): ResolvedCatalogs {
  const given = bc.options.catalogs ?? {};
  const dir = path.join(bc.workspaceRoot, project.root, 'figcraft');
  const screens = given.screens ?? readIf<Partial<ScreensCatalog>>(path.join(dir, 'screens.json'));
  const prototype = given.prototype ?? readIf<Partial<PrototypeCatalog>>(path.join(dir, 'prototype.json'));
  const overrides = given.overrides ?? readIf<Partial<OverridesCatalog>>(path.join(dir, 'overrides.json'));
  const captured = given.captured ?? readIf<ScreensOutput>(cachePaths(bc.workspaceRoot, bc.config.cacheDir, project.name).screensFile);
  return {
    screens: { ...emptyScreens(), viewports: configViewports(bc), ...screens },
    prototype: { ...emptyPrototype(), ...prototype },
    overrides: { ...emptyOverrides(), ...overrides, accept: overrides?.accept ?? [], classes: overrides?.classes ?? {} },
    captured: captured?.screens ?? [],
  };
}

/** The reference viewports of the config as screens.json names them (the width), tall enough for a desktop or a phone. */
const configViewports = (bc: BuildContext): Viewport[] => bc.config.viewports.map((w) => ({ name: String(w), width: w, height: w >= 1000 ? 900 : 844 }));
