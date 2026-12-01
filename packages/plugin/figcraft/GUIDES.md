# Guides: @rxap/plugin-figcraft

- [Generators](#generators)
- [Executors](#executors)
- [The target chain](#the-target-chain)
- [Cache: inputs and outputs](#cache-inputs-and-outputs)
- [Library links](#library-links)
- [Shared design files](#shared-design-files)
- [Git LFS](#git-lfs)
- [Supply chain: playwright pin](#supply-chain-playwright-pin)
- [The e2e suite](#the-e2e-suite)

Options below are those of the `schema.json` files; `--help` of a generator or `pnpm nx show project <p> --json` shows the same.

## Generators

All generators accept `--skipFormat` (default false). `init-*` never touch a file in a way that changes a second run: they keep existing targets and `figcraft.json` (unless `--overwrite`), and leave `project.json` byte-identical.

### init

Workspace setup. Idempotent.

| option | default | meaning |
| --- | --- | --- |
| `--designDir` | `design` | workspace folder of the library files of the kit and of external libraries |
| `--kit` | none | source of the kit file (path, npm package or release URL). Recorded in the serialized generator call; to place the file use `update-library` |

Effects: devDependencies `@rxap/figcraft` and `playwright` (soft), `namedInputs.default` gets `!{projectRoot}/**/*.figcraft`, target defaults for the four `figcraft-*` targets (below), `.gitattributes` LFS rule, `tmp/figcraft-cache` in `.gitignore`.

```sh
pnpm nx g @rxap/plugin-figcraft:init
```

### init-library

| option | default | meaning |
| --- | --- | --- |
| `--project` | the current project | the library |
| `--projects` | | several libraries (comma separated) |
| `--designFile` | `<sourceRoot>/<name>.figcraft` per library | one path = shared design file |
| `--docName` | the project name | document name; set it when libraries share a file |
| `--pageName` | the npm name | the library's page in its file |
| `--group` | none | divider page such as `- Material` |
| `--publish` | unset | publish the file as a FigCraft library |
| `--kit`, `--composition` | none | kit file and contract, relative to the workspace root |
| `--overwrite` | false | overwrite an existing `figcraft.json` |

A project that is not a library or has no `prism-build` target is skipped with a warning. Writes `figcraft/figcraft.json` (mode `library`), `figcraft/overrides.json` (empty), the targets and the tag `figcraft`.

```sh
pnpm nx g @rxap/plugin-figcraft:init-library --project my-lib --publish
```

### init-application

| option | default | meaning |
| --- | --- | --- |
| `--project` | the current project | the application (required) |
| `--prismProject` | the application | project that provides the styleguide build |
| `--designFile` | `<sourceRoot>/app.figcraft` | the design file |
| `--docName` | the project name | document name |
| `--rootSelector` | read from the bootstrap component | selector of the root component |
| `--routes` | `<sourceRoot>/app/app.routes.ts` if it exists | the router file |
| `--viewports` | `[1440, 390]` | reference widths |
| `--selectorPrefix` | none | prefix of the app's own components |
| `--skipProfile` | false | do not write `docs/design/figcraft-guidelines.md` |
| `--overwrite` | false | overwrite an existing `figcraft.json` |

Writes `figcraft.json` (mode `application`), `overrides.json`, `prototype.json`, `screens.json` (through `sync-screens`), `material-overrides.md` (or `--overridesDoc <path>`, written only when missing) and the profile (existing files are kept), adds `syncGenerators` to `figcraft-build`, and warns about components without `@Showcase`.

```sh
pnpm nx g @rxap/plugin-figcraft:init-application --project viewer --prismProject viewer
```

### init-kit

| option | meaning |
| --- | --- |
| `--projects` (required) | the styleguide projects of the framework fork |
| `--libraryName` (required) | name of the published library, e.g. `angular-components` |
| `--designFile` | default `<root>/<libraryName>.figcraft` of each project |
| `--composition` | default `<root>/<libraryName>.composition.json` |
| `--overwrite` | overwrite an existing `figcraft.json` |

Writes `figcraft.json` (mode `kit`, `publish: true`, `compose`, `composition`), `compose.json` (`{}`), `overrides.json`, the targets and `figcraft-update-test` (`nx:run-commands`: `figcraft update-test --config {projectRoot}/figcraft/figcraft.json`).

### sync-screens

An Nx sync generator (attached to `figcraft-build` of applications by `init-application`): new routes of the router file get a screen (root class plus the classes of the route), routes that vanished are marked `removed` (never deleted: they may carry states a person wrote), a route that returns clears the mark. States `<route> (<label>)` follow their base route. It does not create prototype stubs.

| option | meaning |
| --- | --- |
| `--project` | one application; without it every application with a `figcraft.json` |
| `--rootClass` | root component class; default the first chain level of existing screens, else `AppComponent` |

```sh
pnpm nx sync:check      # fails when screens.json is out of sync with a router
pnpm nx sync            # fixes it
```

### screen

| option | meaning |
| --- | --- |
| `--project` | the application |
| `--route` (required) | route of the screen, or the base route of a state or overlay |
| `--chain` | classes from the root layout to the view: adds a new screen |
| `--group` | section on the Screens page |
| `--label` | name of the state or overlay (required without `--chain`) |
| `--act` | steps a reader takes on the last chain level before it is drawn |
| `--overlay` | class of a dialog or sheet: adds an overlay over the route |
| `--click` | selectors that open the overlay |
| `--level` | chain levels the overlay belongs to |
| `--viewports` | viewport names the state is drawn at |
| `--edgeCase` | draw it on the Edge Cases page |

```sh
pnpm nx g @rxap/plugin-figcraft:screen --project viewer --route /upload --label empty --act ".clear"
pnpm nx g @rxap/plugin-figcraft:screen --project viewer --route / --label Menu --overlay MenuPanel --click "button.menu" --level AppComponent
pnpm nx g @rxap/plugin-figcraft:screen --project viewer --route /upload --label "long name" --edgeCase
```

### link

| option | meaning |
| --- | --- |
| `--project` | the application |
| `--screen` (required) | the screen the click happens on |
| `--on` | text of the element to click (the nearest clickable ancestor is wired) |
| `--layer` | a layer name instead of a text |
| `--to` / `--back` / `--url` / `--stay` | exactly one target. `--stay` needs `--effect` (prefix `same:` or `outside:`) and `--why` |
| `--exact`, `--nth`, `--viewport` | refine which element and where |

Give `--on` or `--layer`. A link with the same click target is replaced.

```sh
pnpm nx g @rxap/plugin-figcraft:link --project viewer --screen / --on "Upload" --to /upload
pnpm nx g @rxap/plugin-figcraft:link --project viewer --screen /upload --on "Sort" --stay --effect "same: sorts the list" --why "no new screen"
```

### record-finding

| option | meaning |
| --- | --- |
| `--project` | the project whose finding it is |
| `--key` (required) | pattern on `<variant key> (<mode>)`, e.g. `AppComponent/0 ` |
| `--region` | `x,y,width,height` in the variant image; without it the whole variant |
| `--category` (required) | `override`, `kit-gap`, `rendering`, `fixture` |
| `--why` (required) | the cause in a sentence |
| `--set` | required for `kit-gap`: the kit set that lacks the feature |

Adds an `accept` entry to `overrides.json`; for `override` also a line in the override audit (`figcraft.json#overridesDoc`, default `figcraft/material-overrides.md`; an existing file is appended to, no second heading is added), for `kit-gap` a line under "Kit gaps" in `docs/design/figcraft-guidelines.md`. An entry with the same key and region is replaced; a second call with the same marker does not duplicate the lines.

```sh
pnpm nx g @rxap/plugin-figcraft:record-finding --project viewer --key "UploadComponent/" --category override --why "restyled with utilities"
```

### update-library

Fetch a new version of an external library.

| option | default | meaning |
| --- | --- | --- |
| `--name` (required) | | library, e.g. `angular-components` |
| `--source` (required) | | a folder, an npm package or a release URL holding `<name>.figcraft` and `<name>.composition.json` |
| `--designDir` | `design` | where the files are copied |
| `--force` | false | allow a downgrade |

Copies both files to `<designDir>`, writes `{ name, source, version }` into `libraries` of every `figcraft.json` in the workspace, refuses a downgrade (compares the version of the composition) and lists the sets named under "Kit gaps" in the profile whose definition changed, so they can be re-verified and closed.

```sh
pnpm nx g @rxap/plugin-figcraft:update-library --name angular-components --source ../components/dist/figcraft
```

## Executors

Targets are written by the `init-*` generators; the executors run for the project of the target. All take `config` (default `{projectRoot}/figcraft/figcraft.json`). Each prints its duration (`figcraft-build <project>: <n> ms`; verify prints the finding count and report path).

### capture

| option | default | meaning |
| --- | --- | --- |
| `config` | | the `figcraft.json` |
| `prismOutputPath` | from the config | the static styleguide build |
| `only` | all | capture only these classes; the others keep their captures |
| `viewports` | from the config | widths |
| `hinting` | from the config (`none`) | `none` or `default` |
| `cacheDir` | from the config | capture cache |
| `concurrency` | 4 | parallel pages |

Fails when a capture has an error (`errors` are printed).

### build

| option | default | meaning |
| --- | --- | --- |
| `config` | | the `figcraft.json` |
| `mode` | from the config | `kit`, `library`, `application` |
| `output` | `designFile` | the design file to write (declared as Nx output) |
| `only` | all | build only these classes |
| `kit`, `composition` | from the config | override the kit file and contract |
| `publish` | from the config | publish as a FigCraft library |
| `annotations` | true | Migration annotation per accepted `override` |
| `keepDesignChanges` | false | keep designer edits instead of aborting |
| `keepScripts` | false | keep the per-page scripts in the cache to replay a failing page |
| `designDir` | `design` | folder of the files of external libraries |

Fails (exit 1 in Nx) when the previous file holds design changes and `keepDesignChanges` is not set; the list is printed and the file is not touched.

### verify

| option | default | meaning |
| --- | --- | --- |
| `config` | | the `figcraft.json` |
| `checks` | all | `coverage`, `visual`, `layout`, `prototype`, `tiers`, `references` |
| `modes` | both | `light`, `dark` |
| `report` | `<cacheDir>/verify` | folder of `report.json`, `report.md` and the diff images |
| `kitName` | first library of the config | name of the kit library |

Does not change the design file. For libraries that share a design file all their projects are verified together. The `tiers` check receives every project with a design (mode, linked libraries) and checks that links point downward: application over library over kit.

### changes

| option | default | meaning |
| --- | --- | --- |
| `config` | | the `figcraft.json` |
| `output` | `designFile` | the design file to read |

Prints the changes and fails while any are open; fails with a message when the design file does not exist yet.

## The target chain

```
prism-build  <-  figcraft-capture  <-  figcraft-build  <-  figcraft-verify
                                          ^
                                    ^figcraft-build   (the same target of the dependencies)
```

Written to `nx.json` by `init` as target defaults:

| target | dependsOn | cache | inputs | outputs |
| --- | --- | --- | --- | --- |
| `figcraft-capture` | `prism-build` | yes | `default`, `^default`, `!{workspaceRoot}/**/*.figcraft`, `{projectRoot}/figcraft/**/*`, `{workspaceRoot}/<designDir>/*.figcraft` | `{workspaceRoot}/tmp/figcraft-cache/{projectName}` |
| `figcraft-build` | `^figcraft-build`, `figcraft-capture` | yes | same | `{options.output}` |
| `figcraft-verify` | `figcraft-build` | no | `default`, `!{workspaceRoot}/**/*.figcraft`, `{projectRoot}/figcraft/**/*` | |
| `figcraft-changes` | | no | same as verify | |

A library that is changed builds first, then every project that depends on it; an unchanged library is an Nx cache hit.

## Cache: inputs and outputs

- **Inputs** of capture and build: the project's sources, the sources of its dependencies (`^default`: their design files link into this one), the `figcraft/` folder and the kit files in `<designDir>`.
- **Design files are excluded** from the default input (`namedInputs.default` gets `!{projectRoot}/**/*.figcraft`, and the targets exclude `!{workspaceRoot}/**/*.figcraft` before adding the kit back). A design file changes bytes on every build; inside the default input no figcraft task would ever be a cache hit, and dependents would see the files of their libraries through `^default`. The kit file stays an input on purpose: when it is updated, everything rebuilds.
- **Outputs:** the capture writes `tmp/figcraft-cache/{projectName}`; the build declares `{options.output}` (the design file), so Nx stores and restores it. The cache folder also holds `build-report.json`, the `tokens.<project>.json` and `verify/`.
- `figcraft-verify` and `figcraft-changes` are not cached: they read the result and must run every time.

If you changed a target default by hand, keep the exclusion; `nx g @rxap/plugin-figcraft:init` restores it (merge strategy).

## Library links

A design links the libraries whose components it uses:

1. **From the Nx project graph:** the dependencies of the project that have a `figcraft.json` in mode `library` or `kit`. The linked file is their `designFile`; the contract is the file next to it with `.composition.json`. The link name is the project name, or the `docName` when it differs.
2. **From `figcraft.json` -> `libraries`:** external libraries (the kit, a package from another repository) read from `<designDir>/<name>.figcraft` and `<name>.composition.json`; `update-library` maintains the entries.

Both lists are merged (the same name once). An element of the captured DOM whose selector is in the contract of a linked library is drawn as an instance of that library's set, not as copied layers. Because `figcraft-build` depends on `^figcraft-build`, linked workspace libraries are built before the project that links them.

## Shared design files

Libraries with the same `designFile` are built into one file, each on its own page (`pageName`, default the npm name), grouped by divider pages (`group`, for example `- Angular`, `- Material`). The executor builds all of them together when any of them runs: `figcraft-build` of one project of the group writes the whole file, `figcraft-verify` verifies all their projects. Give them the same `designFile` and `docName`. This repository does this for the 30 libraries of `packages/angular` (`packages/angular/rxap.figcraft`, groups `- Angular` and `- Material`, kit `angular-components`).

## Git LFS

`init` adds `*.figcraft filter=lfs diff=lfs merge=lfs -text` to `.gitattributes`. Design files are zip archives that change on every build; without LFS every regeneration adds a full copy to the history. Run `git lfs install` in each clone. Library files that other repositories fetch with `update-library` are copied into `<designDir>` and fall under the same rule.

## Supply chain: playwright pin

`playwright` is a devDependency written by `init` with an exact version (`1.65.1`), the newest release that was public for more than seven days when the plugin was written. It is not a range: follow the dependency cooldown rules of the repository (`node tools/scripts/dependency-cooldown.mjs`, `pnpm supply-chain:check`) when you raise it. Do not install browsers with an unpinned `npx`; use `pnpm exec playwright install chromium`. The plugin also accepts the newest Chromium in the Playwright cache when the pinned Playwright expects another build.

## The e2e suite

`e2e/figcraft-e2e` tests the packages as published: tarballs are built, published to a local Verdaccio and installed into fresh Nx workspaces. Nothing imports the sources.

```sh
pnpm nx run figcraft-e2e:e2e                                       # everything, about 2 minutes
pnpm nx run figcraft-e2e:e2e -- --testPathPatterns generators      # one scenario
FIGCRAFT_E2E_SKIP_PUBLISH=1 pnpm nx run figcraft-e2e:e2e           # reuse the registry of the last run
FIGCRAFT_E2E_KEEP=1 pnpm nx run figcraft-e2e:e2e                   # keep the temp workspaces
```

Scenarios: `generators`, `library-chain`, `verify-changes`, `standalone-cli`, `application`. Parts that need `playwright`, Chromium, `figcraft-cli`, `zip`/`unzip` or the kit file skip with a warning when they are missing. See [e2e/figcraft-e2e/README.md](../../../e2e/figcraft-e2e/README.md).
