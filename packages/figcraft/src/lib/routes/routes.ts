// Reads the routes out of an Angular router file, so `sync-screens` can keep screens.json in step with the app.
import type * as TS from 'typescript';

export interface RouteInfo {
  /** the full URL pattern, e.g. `/iirds/:language/details` */
  route: string;
  /** the component classes from the outermost layout to the view */
  classes: string[];
  /** a `loadComponent: () => import('./x')` without `.then`; the class is the default export of that file */
  lazyDefault?: string;
  /**
   * Only when a component of the chain loads lazily without `.then` (its class is the default export of the file): every
   * level, the class where the route names it, the file where it must be read from.
   */
  chain?: ChainEntry[];
}

export interface ChainEntry {
  class?: string;
  /** the file of a lazy default export, as written in the `import()` */
  file?: string;
}

const load = (): typeof TS => {
  // loaded lazily: only the generators and the build need the compiler
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('typescript') as typeof TS;
};

/** Every routable leaf of the `Routes` arrays in `source`. */
export function parseRoutes(source: string): RouteInfo[] {
  const ts = load();
  const sf = ts.createSourceFile('routes.ts', source, ts.ScriptTarget.Latest, true);
  const out: RouteInfo[] = [];

  const prop = (o: TS.ObjectLiteralExpression, name: string): TS.Expression | undefined => {
    for (const p of o.properties) {
      if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && p.name.text === name) {
        return p.initializer;
      }
    }
    return undefined;
  };

  /** the class and lazy default file a `loadComponent` arrow resolves to */
  const lazy = (expr: TS.Expression): { cls?: string; file?: string } => {
    let file: string | undefined;
    let cls: string | undefined;
    const visit = (n: TS.Node) => {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) file = a.text;
      }
      ts.forEachChild(n, visit);
    };
    visit(expr);
    // `.then((m) => m.Class)`
    const then = /\.then\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\.(\w+)/.exec(expr.getText(sf));
    if (then) cls = then[2];
    return { cls, file };
  };

  // arrays of the file by name: `children: iirdsRoutes` and `...iirdsRoutes` point at them
  const named = new Map<string, TS.ArrayLiteralExpression>();
  const collect = (n: TS.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isArrayLiteralExpression(n.initializer)) named.set(n.name.text, n.initializer);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  const arrayOf = (e: TS.Expression | undefined): TS.ArrayLiteralExpression | undefined =>
    !e ? undefined : ts.isArrayLiteralExpression(e) ? e : ts.isIdentifier(e) ? named.get(e.text) : undefined;
  const walking = new Set<TS.ArrayLiteralExpression>();

  const walk = (routes: TS.ArrayLiteralExpression, base: string[], chain: ChainEntry[]) => {
    // routes that name each other would loop
    if (walking.has(routes)) return;
    walking.add(routes);
    for (const el of routes.elements) {
      if (ts.isSpreadElement(el)) {
        const spread = arrayOf(el.expression);
        if (spread) walk(spread, base, chain);
        continue;
      }
      if (!ts.isObjectLiteralExpression(el)) continue;
      const pathExpr = prop(el, 'path');
      if (!pathExpr || !ts.isStringLiteralLike(pathExpr)) continue;
      if (prop(el, 'redirectTo')) continue;
      const segments = pathExpr.text ? [...base, ...pathExpr.text.split('/').filter(Boolean)] : base;

      const compExpr = prop(el, 'component');
      const loadExpr = prop(el, 'loadComponent');
      const classes = [...chain];
      let lazyDefault: string | undefined;
      if (compExpr && ts.isIdentifier(compExpr)) classes.push({ class: compExpr.text });
      else if (loadExpr) {
        const { cls, file } = lazy(loadExpr);
        if (cls) classes.push({ class: cls });
        else if (file) {
          lazyDefault = file;
          classes.push({ file });
        }
      }

      const children = arrayOf(prop(el, 'children'));
      if (children) {
        const before = out.length;
        walk(children, segments, classes);
        // a layout whose children do not cover its own path is not routable itself
        if (out.length === before && (compExpr || loadExpr)) out.push(leaf(segments, classes, lazyDefault));
      } else if (compExpr || loadExpr) {
        out.push(leaf(segments, classes, lazyDefault));
      }
    }
    walking.delete(routes);
  };

  const leaf = (segments: string[], chain: ChainEntry[], lazyDefault?: string): RouteInfo => ({
    route: '/' + segments.join('/'),
    classes: chain.flatMap((e) => (e.class ? [e.class] : [])),
    ...(lazyDefault && { lazyDefault }),
    ...(chain.some((e) => e.file) && { chain }),
  });

  const found = new Set<TS.ArrayLiteralExpression>();
  const find = (n: TS.Node) => {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isArrayLiteralExpression(n.initializer) && looksLikeRoutes(n)) {
      found.add(n.initializer);
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ['provideRouter', 'forRoot', 'forChild'].includes(n.expression.text)) {
      const a = n.arguments[0];
      if (a && ts.isArrayLiteralExpression(a)) found.add(a);
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ['forRoot', 'forChild'].includes(n.expression.name.text)) {
      const a = n.arguments[0];
      if (a && ts.isArrayLiteralExpression(a)) found.add(a);
    }
    ts.forEachChild(n, find);
  };
  const looksLikeRoutes = (d: TS.VariableDeclaration) =>
    (d.type && /Routes\b/.test(d.type.getText(sf))) || /routes/i.test(d.name.getText(sf));
  find(sf);

  // inner arrays that are children of an outer one are walked from the outer one only
  const inner = new Set<TS.Node>();
  for (const arr of found) {
    const mark = (n: TS.Node) => {
      if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === 'children') {
        const target = arrayOf(n.initializer);
        if (target) inner.add(target);
      }
      if (ts.isSpreadElement(n)) {
        const target = arrayOf(n.expression);
        if (target) inner.add(target);
      }
      ts.forEachChild(n, mark);
    };
    mark(arr);
  }
  for (const arr of found) if (!inner.has(arr)) walk(arr, [], []);
  return out;
}
