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
      { route: '/about', classes: [], lazyDefault: './about/about.component' },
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
});
