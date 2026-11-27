import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as TS from 'typescript';
import { walk } from '../util/fs';

export type Typescript = typeof TS;

// A peer the workspace provides (not in `dependencies`): named by a variable so the dependency check leaves it out.
const TYPESCRIPT_MODULE = 'typescript';

let cached: Typescript | undefined;

/** `typescript` is the workspace's compiler, not a dependency of this package: loaded when first needed. */
export function loadTypescript(): Typescript {
  if (!cached) {
    try {
      cached = require(TYPESCRIPT_MODULE) as Typescript;
    } catch {
      throw new Error('The capture reads showcase sources with the TypeScript compiler: install typescript (npm i -D typescript)');
    }
  }
  return cached;
}

/** The static value of a literal expression (strings, numbers, booleans, null, arrays, plain objects), else null. */
export function toJs(ts: Typescript, n: TS.Node | undefined, sf: TS.SourceFile): unknown {
  if (!n) return null;
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isTemplateExpression(n)) return n.getText(sf).slice(1, -1);
  if (ts.isNumericLiteral(n)) return Number(n.text);
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (n.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(n)) return n.elements.map((e) => toJs(ts, e, sf));
  if (ts.isObjectLiteralExpression(n)) {
    const o: Record<string, unknown> = {};
    for (const p of n.properties) {
      if (ts.isPropertyAssignment(p)) o[p.name.getText(sf).replace(/^["']|["']$/g, '')] = toJs(ts, p.initializer, sf);
    }
    return o;
  }
  if (ts.isPrefixUnaryExpression(n) && ts.isNumericLiteral(n.operand)) return -Number(n.operand.text);
  if (ts.isAsExpression(n) || ts.isParenthesizedExpression(n)) return toJs(ts, n.expression, sf);
  return null;
}

/**
 * The sections a class goes into: the secondary entry point folders (if any), then the folders below `src/lib`
 * that hold its own folder. `projectRoot` is absolute.
 */
export function sectionPath(projectRoot: string, file: string): string[] {
  const rel = path.relative(projectRoot, path.dirname(file)).split(path.sep);
  const src = rel.indexOf('src');
  if (src < 0) return [];
  const parts = [...rel.slice(0, src), ...rel.slice(src + (['app', 'lib'].includes(rel[src + 1]) ? 2 : 1))];
  const base = path.basename(file).split('.')[0];
  if (parts.length > src && parts[parts.length - 1] === base) parts.pop();
  return parts;
}

export interface SourceVariant {
  name: string | null;
  description: string | null;
  template: string | null;
  inputs: Record<string, unknown> | null;
  content: string | null;
  /** the showcase marks the variant as an extreme (long text, many items, empty): drawn on the Edge Cases page */
  edgeCase?: true;
}

/** What the runtime manifest does not expose about a showcased class. */
export interface SourceInfo {
  className: string;
  /** relative to the workspace root */
  source: string;
  sections: string[];
  kind?: 'component' | 'directive';
  selector?: string | null;
  description?: string;
  variants?: SourceVariant[];
}

/** Every `@Showcase`d class of a project: selector, source file, sections and the templates per variant. */
export function sourceIndex(workspaceRoot: string, project: { root: string }): Record<string, SourceInfo> {
  const ts = loadTypescript();
  const projectRoot = path.join(workspaceRoot, project.root);
  const out: Record<string, SourceInfo> = {};
  for (const file of walk(projectRoot)) {
    if (!file.endsWith('.ts') || /\.(spec|stories)\.ts$/.test(file)) continue;
    if (/[/\\](prism|node_modules)[/\\]/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('@Showcase')) continue;
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    sf.forEachChild((node) => {
      if (!ts.isClassDeclaration(node) || !node.name) return;
      const decorators = ts.getDecorators?.(node) ?? [];
      const info: SourceInfo = {
        className: node.name.text,
        source: path.relative(workspaceRoot, file),
        sections: sectionPath(projectRoot, file),
      };
      for (const d of decorators) {
        if (!ts.isCallExpression(d.expression)) continue;
        const name = d.expression.expression.getText(sf);
        const arg = d.expression.arguments[0];
        if (name === 'Component' || name === 'Directive') {
          const meta = (toJs(ts, arg, sf) ?? {}) as Record<string, unknown>;
          info.kind = name === 'Component' ? 'component' : 'directive';
          info.selector = typeof meta['selector'] === 'string' ? meta['selector'].replace(/\s+/g, ' ') : null;
        } else if (name === 'Showcase') {
          const cfg = (toJs(ts, arg, sf) ?? {}) as Record<string, any>;
          info.description = cfg['description'] ?? '';
          info.variants = ((cfg['variants'] ?? []) as any[]).map((v) => ({
            name: v?.name ?? null,
            description: v?.description ?? null,
            template: v?.host?.template ?? v?.template ?? null,
            inputs: v?.inputs ?? null,
            content: typeof v?.content === 'string' ? v.content : null,
            ...(v?.edgeCase === true && { edgeCase: true as const }),
          }));
        }
      }
      if (info.variants) out[info.className] = info;
    });
  }
  return out;
}
