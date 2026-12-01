# Get started with @rxap/plugin-figcraft

## 1. Prerequisites

- an Nx workspace with Angular projects that have a styleguide: a `prism-build` target (`@rxap/plugin-ng-prism`, `pnpm nx g @rxap/plugin-ng-prism:init-library --project my-lib`)
- `figcraft-cli` on the `PATH` (the headless FigCraft), `zip` and `unzip`
- Chromium for Playwright and the fonts of the app (see [@rxap/figcraft GETSTARTED](../../figcraft/GETSTARTED.md#1-prerequisites))
- Git LFS for the `.figcraft` files

## 2. Set up the workspace

```sh
pnpm add -D @rxap/plugin-figcraft
pnpm nx g @rxap/plugin-figcraft:init
pnpm exec playwright install chromium
```

`init` adds the devDependencies `@rxap/figcraft` and `playwright` (soft: a version you already have stays; Playwright is pinned to `1.65.1`, the newest release that was older than the seven-day supply-chain cooldown when it was written), the target defaults in `nx.json`, `*.figcraft filter=lfs diff=lfs merge=lfs -text` in `.gitattributes` and `tmp/figcraft-cache` in `.gitignore`. Run `git lfs install` once per clone so the rule takes effect. `pnpm install` afterwards.

Option: `--designDir` (default `design`): the folder for the library files of the kit and of external libraries.

## 3. Set up a library

```sh
pnpm nx g @rxap/plugin-figcraft:init-library --project my-lib
pnpm nx run my-lib:figcraft-verify
```

This writes `libs/my-lib/figcraft/figcraft.json` and `overrides.json`, the four `figcraft-*` targets and the tag `figcraft`. The design file is `libs/my-lib/src/my-lib.figcraft`. The first run builds the styleguide (`prism-build`), captures it, builds the design file and verifies it. Reports: `tmp/figcraft-cache/verify/report.md`.

Several libraries into one file (for example the rxap libraries into `packages/angular/rxap.figcraft`):

```sh
pnpm nx g @rxap/plugin-figcraft:init-library --projects authentication,authorization \
  --designFile packages/angular/rxap.figcraft --docName rxap --group "- Angular" \
  --kit packages/angular/angular-components.figcraft
```

Without `--designFile` every library gets its own file and its `docName` is the project name. A shared file needs `--designFile` and `--docName` the same for all; use one call per group, because `group` is a single value. The page of each library is named after its npm name. `--pageName`, like every other option, applies to all projects of the call: use it with `--project` only.

## 4. Set up an application

```sh
pnpm nx g @rxap/plugin-figcraft:init-application --project viewer
pnpm nx run viewer:figcraft-verify
```

This reads the root selector from the bootstrap component, finds `app.routes.ts`, seeds `screens.json` from the router, writes `overrides.json`, `prototype.json`, `material-overrides.md` (an audit of where the app restyles Material; `--overridesDoc <path>` writes it to a file you already keep, only when that file does not exist, and records the path in `figcraft.json#overridesDoc`) and the design profile `docs/design/figcraft-guidelines.md`, and warns about components without `@Showcase`. The `figcraft-build` target gets `syncGenerators: ["@rxap/plugin-figcraft:sync-screens"]`, so `nx sync` keeps `screens.json` in step with the router.

## 5. Set up a kit (fork of angular/components)

```sh
pnpm nx g @rxap/plugin-figcraft:init-kit --projects my-styleguide --libraryName angular-components
```

Writes `figcraft/compose.json` (`{}`), `publish: true`, the contract path and the target `figcraft-update-test`. A Bazel/pnpm repository without Nx uses the `figcraft` CLI instead.

## 6. Daily use

```sh
pnpm nx run my-lib:figcraft-build           # regenerate the design (builds dependencies first)
pnpm nx run my-lib:figcraft-verify          # check it
pnpm nx run my-lib:figcraft-changes         # a designer edited the file: what changed
pnpm nx run my-lib:figcraft-capture --only=ButtonComponent   # re-capture one class, keep the rest of the cache
pnpm nx run my-lib:figcraft-build --only=ButtonComponent --excludeTaskDependencies   # rebuild it without re-running the chain
```

Exit code: a failing target exits with 1 in Nx. The CLI of the core uses 2 for findings (see [the CLI reference](../../figcraft/README.md#cli)).

Further reading: [GUIDES.md](GUIDES.md).
