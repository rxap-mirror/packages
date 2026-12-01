import * as fs from 'node:fs';
import * as path from 'node:path';
import { walk } from '../util/fs';

export interface SelectorClass {
  kind: 'component' | 'directive';
  selector: string;
  className: string;
  /** relative to the workspace root */
  source: string;
}

/**
 * Every component and directive with a selector in a project (spec, stories, showcase and prism files left out).
 */
export function selectorClasses(workspaceRoot: string, project: { root: string }): SelectorClass[] {
  const out: SelectorClass[] = [];
  for (const file of walk(path.join(workspaceRoot, project.root))) {
    if (!file.endsWith('.ts') || /\.(spec|stories|showcase)\.ts$/.test(file)) continue;
    if (/[/\\]prism[/\\]/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(
      /@(Component|Directive)\(\s*\{[\s\S]*?selector:\s*['"`]([^'"`]+)['"`][\s\S]*?\}\s*\)[\s\S]*?export\s+(?:abstract\s+)?class\s+(\w+)/g,
    )) {
      out.push({
        kind: m[1].toLowerCase() as SelectorClass['kind'],
        selector: m[2].replace(/\s+/g, ' '),
        className: m[3],
        source: path.relative(workspaceRoot, file),
      });
    }
  }
  return out;
}
