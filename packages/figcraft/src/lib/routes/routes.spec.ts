import { parseRoutes } from './routes';

describe('parseRoutes', () => {
  it('lists a flat route with component and lazy loadComponent targets', () => {
    const routes = parseRoutes(`
      import { Routes } from '@angular/router';
      export const routes: Routes = [
        { path: '', component: SplashComponent },
        { path: 'upload', loadComponent: () => import('./upload/upload.component').then((m) => m.UploadComponent) },
        { path: 'about', loadComponent: () => import('./about/about.component') },
      ];`);
    expect(routes).toEqual([
      { route: '/', classes: ['SplashComponent'] },
      { route: '/upload', classes: ['UploadComponent'] },
      { route: '/about', classes: [], lazyDefault: './about/about.component', chain: [{ file: './about/about.component' }] },
    ]);
  });

  it('keeps parameter segments and joins nested paths', () => {
    const routes = parseRoutes(`
      export const routes: Routes = [
        { path: 'iirds', component: LayoutComponent, children: [
          { path: ':language', children: [ { path: ':packageIri/details', component: DetailsComponent } ] },
        ] },
      ];`);
    expect(routes).toEqual([{ route: '/iirds/:language/:packageIri/details', classes: ['LayoutComponent', 'DetailsComponent'] }]);
  });

  it('a layout with an empty path does not add a segment but is part of the chain', () => {
    const routes = parseRoutes(`
      const routes: Routes = [
        { path: '', component: ShellComponent, children: [
          { path: '', component: HomeComponent },
          { path: 'settings', component: SettingsComponent },
        ] },
      ];`);
    expect(routes).toEqual([
      { route: '/', classes: ['ShellComponent', 'HomeComponent'] },
      { route: '/settings', classes: ['ShellComponent', 'SettingsComponent'] },
    ]);
  });

  it('skips redirects and wildcard-only structure without a component', () => {
    const routes = parseRoutes(`
      const routes: Routes = [
        { path: '', redirectTo: 'home', pathMatch: 'full' },
        { path: 'home', component: HomeComponent },
        { path: '**', component: NotFoundComponent },
      ];`);
    expect(routes.map((r) => r.route)).toEqual(['/home', '/**']);
  });

  it('returns an empty list when the file has no routes', () => {
    expect(parseRoutes('export const x = 1;')).toEqual([]);
  });

  it('understands provideRouter inline arrays and array spreads of other routes are ignored', () => {
    const routes = parseRoutes(`
      bootstrapApplication(App, { providers: [provideRouter([{ path: 'a', component: A }, ...other])] });`);
    expect(routes).toEqual([{ route: '/a', classes: ['A'] }]);
  });

  it('follows `children` and spreads that name an array of the same file', () => {
    const routes = parseRoutes(`
      const iirdsRoutes: Routes = [
        { path: 'details', component: DetailsComponent },
        { path: 'search', component: SearchComponent },
      ];
      const extra = [{ path: 'help', component: HelpComponent }];
      export const routes: Routes = [
        { path: 'iirds/:language', component: LayoutComponent, children: iirdsRoutes },
        { path: 'more', children: [...extra] },
        { path: '', component: HomeComponent },
      ];`);
    expect(routes).toEqual([
      { route: '/iirds/:language/details', classes: ['LayoutComponent', 'DetailsComponent'] },
      { route: '/iirds/:language/search', classes: ['LayoutComponent', 'SearchComponent'] },
      { route: '/more/help', classes: ['HelpComponent'] },
      { route: '/', classes: ['HomeComponent'] },
    ]);
  });

  it('does not list the routes of a named children array a second time as top-level routes', () => {
    const routes = parseRoutes(`
      const childRoutes: Routes = [{ path: 'a', component: A }];
      export const routes: Routes = [{ path: 'x', children: childRoutes }];`);
    expect(routes).toEqual([{ route: '/x/a', classes: ['A'] }]);
  });

  it('survives routes that name each other', () => {
    const routes = parseRoutes(`
      const a: Routes = [{ path: 'a', children: b }];
      const b: Routes = [{ path: 'b', children: a }];
      export const routes: Routes = [{ path: 'r', component: R, children: a }];`);
    expect(routes.length).toBeLessThan(10);
  });

  it('keeps the route components of a chain that load lazily with a default export (`chain`: the class, or the file to read it from)', () => {
    const routes = parseRoutes(`
      const tree: Route[] = [
        { path: ':language', loadComponent: () => import('./layout/layout.component'), children: [
          { path: ':about', loadComponent: () => import('./doc/information-unit-view.component').then((m) => m.InformationUnitViewComponent), children: [
            { path: 'pdf', loadComponent: () => import('./doc/pdf.component') },
          ] },
        ] },
      ];
      export const routes: Routes = [{ path: 'iirds', children: tree }];`);
    expect(routes).toHaveLength(1);
    expect(routes[0].route).toBe('/iirds/:language/:about/pdf');
    expect(routes[0].chain).toEqual([{ file: './layout/layout.component' }, { class: 'InformationUnitViewComponent' }, { file: './doc/pdf.component' }]);
    expect(routes[0].classes).toEqual(['InformationUnitViewComponent']);
  });
});
