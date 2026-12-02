Nx generators and executors for @rxap/figcraft: set up applications, libraries and kits for generated FigCraft designs and run capture, build, verify and changes as Nx targets.
[![npm version](https://img.shields.io/npm/v/@rxap/plugin-figcraft?style=flat-square)](https://www.npmjs.com/package/@rxap/plugin-figcraft)
[![commitizen friendly](https://img.shields.io/badge/commitizen-friendly-brightgreen.svg?style=flat-square)](https://commitizen.github.io/cz-cli/)
[![styled with prettier](https://img.shields.io/badge/styled_with-prettier-ff69b4.svg?style=flat-square)](https://github.com/prettier/prettier)
![Libraries.io dependency status for latest release, scoped npm package](https://img.shields.io/librariesio/release/npm/@rxap/plugin-figcraft)
![npm](https://img.shields.io/npm/dm/@rxap/plugin-figcraft)
![NPM](https://img.shields.io/npm/l/@rxap/plugin-figcraft)

- [Installation](#installation)
- [Get started](#get-started)
- [Guides](#guides)
- [Generators](#generators)
  - [init](#init)
  - [screen](#screen)
  - [link](#link)
  - [record-finding](#record-finding)
  - [sync-screens](#sync-screens)
  - [init-library](#init-library)
  - [init-application](#init-application)
  - [init-kit](#init-kit)
  - [update-library](#update-library)
- [Executors](#executors)
  - [capture](#capture)
  - [build](#build)
  - [verify](#verify)
  - [changes](#changes)

# Installation

**Add the package to your workspace:**
```bash
npm install @rxap/plugin-figcraft
```
With pnpm or yarn use `pnpm add` or `yarn add` instead of `npm install`.

**Execute the init generator:**
```bash
nx g @rxap/plugin-figcraft:init
```
# Get started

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

# Guides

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

# Generators

## init
> Set up the workspace for generated FigCraft designs: target defaults, git lfs for *.figcraft, cache ignore, devDependencies

```bash
nx g @rxap/plugin-figcraft:init
```

Option | Type | Default | Description
--- | --- | --- | ---
designDir | string | design | Workspace folder that holds the library files of the kit and of external libraries.
kit | string |  | Source of the kit file: a path, an npm package or a release URL of the fork. When set, update-library copies it into designDir.
skipFormat | boolean | false | Whether to skip formatting generated files.

## screen
> Add a screen, a state (act steps), an overlay or an edge case to screens.json

```bash
nx g @rxap/plugin-figcraft:screen
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The application project.
route | string |  | The route of the screen (the base route for a state or an overlay).
label | string |  | Name of the state or overlay.
act | array |  | Steps a reader takes on the last chain level before it is drawn.
chain | array |  | Classes from the root layout to the view; adds a new screen.
group | string |  | Section on the Screens page.
overlay | string |  | Class of a dialog or sheet; adds an overlay over the route.
click | array |  | Selectors that open the overlay.
level | array |  | Chain levels the overlay belongs to.
viewports | array |  | Viewport names this state is drawn at.
edgeCase | boolean |  | Draw the state on the Edge Cases page.
skipFormat | boolean | false | Whether to skip formatting generated files.

## link
> Add a prototype link to prototype.json

```bash
nx g @rxap/plugin-figcraft:link
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The application project.
screen | string |  | The screen the click happens on.
on | string |  | The text of the element to click (the nearest clickable ancestor is wired, never the text).
layer | string |  | A layer name to click instead of a text.
to | string |  | The route the click leads to.
back | boolean |  | The click goes back.
url | string |  | An external URL.
stay | boolean |  | The click leads nowhere new; needs effect and why.
effect | string |  | What a stay click does (prefix &#x60;same:&#x60; or &#x60;outside:&#x60;).
why | string |  | Why the click stays.
exact | boolean |  | Match the text exactly.
nth | number |  | Which match to take when several elements fit.
viewport | string |  | Only at this viewport.
skipFormat | boolean | false | Whether to skip formatting generated files.

## record-finding
> Classify a verify finding: accept it with category and reason (override list, kit gap in the profile)

```bash
nx g @rxap/plugin-figcraft:record-finding
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The project whose verify finding this is.
key | string |  | Pattern on &#x60;&lt;variant key&gt; (&lt;mode&gt;)&#x60;, e.g. &#x60;AppComponent/0 &#x60;.
region | string |  | &#x60;x,y,width,height&#x60; in the variant image; omitted: the whole variant.
category | string |  | What caused the difference.
why | string |  | The cause, in a sentence.
set | string |  | kit-gap: the kit set that lacks the feature.
skipFormat | boolean | false | Whether to skip formatting generated files.

## sync-screens
> Keep screens.json in step with the router: add new routes, mark vanished ones (Nx sync generator for figcraft-build)

```bash
nx g @rxap/plugin-figcraft:sync-screens
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The application project; without it every application with a figcraft.json is synced.
rootClass | string |  | The root component class; default: the first chain level of the existing screens, else AppComponent.
skipFormat | boolean | false | Whether to skip formatting generated files.

## init-library
> Set up libraries for generated FigCraft designs: figcraft.json, targets, one design file per library or a shared one

```bash
nx g @rxap/plugin-figcraft:init-library
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The library project.
projects | array |  | Several library projects.
designFile | string |  | The design file. Default: one file per library, &#x60;&lt;root&gt;/src/&lt;name&gt;.figcraft&#x60;. Pass one path to share a file.
pageName | string |  | Page of the library in its file. Default: the npm name.
group | string |  | Separator page that groups libraries sharing a file, e.g. &#x60;- Material&#x60;.
publish | boolean |  | Publish the file as a FigCraft library so other repositories can link it.
overwrite | boolean | false | Overwrite an existing figcraft.json.
skipFormat | boolean | false | Whether to skip formatting generated files.
kit | string |  | The kit file the libraries link, relative to the workspace root.
composition | string |  | The kit contract next to it.
docName | string |  | Name of the FigCraft document. Default: the project name; set it when libraries share one file.

## init-application
> Set up an application for generated FigCraft designs: config, screens from the router, targets, design profile, override audit

```bash
nx g @rxap/plugin-figcraft:init-application
```

Option | Type | Default | Description
--- | --- | --- | ---
project | string |  | The application project.
prismProject | string |  | The project that provides the styleguide build. Default: the application itself.
designFile | string |  | The design file. Default: &#x60;&lt;root&gt;/src/app.figcraft&#x60;.
docName | string |  | Name of the FigCraft document. Default: the project name.
rootSelector | string |  | Selector of the root component. Default: read from the bootstrap component.
routes | string |  | The router file. Default: &#x60;&lt;sourceRoot&gt;/app/app.routes.ts&#x60; when it exists.
overridesDoc | string |  | The markdown file that lists the overrides of the design system, recorded as &#x60;figcraft.json#overridesDoc&#x60;. The audit is written there only when the file does not exist. Default: &#x60;&lt;root&gt;/figcraft/material-overrides.md&#x60;.
viewports | array | 1440,390 | Reference viewport widths.
selectorPrefix | string |  | Selector prefix of the application&#x27;s own components.
skipProfile | boolean | false | Do not write docs/design/figcraft-guidelines.md.
overwrite | boolean | false | Overwrite an existing figcraft.json.
skipFormat | boolean | false | Whether to skip formatting generated files.

## init-kit
> Set up the angular/components fork for the kit mode: compose.json, publish, update-test target

```bash
nx g @rxap/plugin-figcraft:init-kit
```

Option | Type | Default | Description
--- | --- | --- | ---
projects | array |  | The styleguide projects of the framework fork.
libraryName | string |  | Name of the published library, e.g. angular-components.
designFile | string |  | The kit file. Default: &#x60;&lt;root&gt;/&lt;libraryName&gt;.figcraft&#x60; of the first project.
composition | string |  | The kit contract. Default: &#x60;&lt;root&gt;/&lt;libraryName&gt;.composition.json&#x60;.
overwrite | boolean | false | Overwrite an existing figcraft.json.
skipFormat | boolean | false | Whether to skip formatting generated files.

## update-library
> Fetch a new version of an external library (kit, rxap): copy file and composition, record the version, report closed kit gaps

```bash
nx g @rxap/plugin-figcraft:update-library
```

Option | Type | Default | Description
--- | --- | --- | ---
name | string |  | The library, e.g. angular-components or rxap.
source | string |  | A folder, an npm package or a release URL that holds &#x60;&lt;name&gt;.figcraft&#x60; and &#x60;&lt;name&gt;.composition.json&#x60;.
designDir | string | design | Workspace folder the files are copied into.
force | boolean | false | Allow a downgrade.
skipFormat | boolean | false | Whether to skip formatting generated files.
# Executors

## capture
> Render the ng-prism styleguide with Playwright and serialize every variant, state and screen


Option | Type | Default | Description
--- | --- | --- | ---
config | string | {projectRoot}/figcraft/figcraft.json | The figcraft.json of the project.
prismOutputPath | string |  | The static styleguide build; overrides the config.
only | array |  | Capture only these classes; the others keep their previous captures.
viewports | array |  | Viewport widths; overrides the config.
hinting | string |  | Font hinting of Chromium; &#x60;none&#x60; avoids text overflow differences.
cacheDir | string |  | The capture cache; overrides the config.
designDir | string | design | Workspace folder that holds the kit and the library files with their contracts.
concurrency | number | 4 | Parallel pages.

## build
> Write the .figcraft design file from the capture (pages, sets, instances, tokens, screens, prototype)


Option | Type | Default | Description
--- | --- | --- | ---
config | string |  | The figcraft.json of the project. Default: &#x60;&lt;projectRoot&gt;/figcraft/figcraft.json&#x60;.
mode | string |  | Overrides the mode of figcraft.json.
output | string |  | The design file to write. Default: designFile of the config.
only | array |  | Build only these classes.
kit | string |  | The kit file to link; overrides the config.
composition | string |  | The kit contract; overrides the config.
publish | boolean |  | Publish the file as a FigCraft library (kit, library).
annotations | boolean | true | Write a migration annotation for every accepted override.
keepDesignChanges | boolean | false | Keep what a designer changed in the file instead of aborting.
keepScripts | boolean | false | Keep the per-page scripts in the cache to replay a failing page.
designDir | string | design | Folder with the files of external libraries.

## verify
> Check the design file against the rendered code: coverage, edge diff, layout, prototype, references, tiers


Option | Type | Default | Description
--- | --- | --- | ---
config | string |  | The figcraft.json of the project. Default: &#x60;&lt;projectRoot&gt;/figcraft/figcraft.json&#x60;.
checks | array |  | The checks to run; default all.
modes | array |  | Colour schemes the visual check renders; default both.
report | string |  | Folder of report.json, report.md and the diff images. Default: &#x60;&lt;cacheDir&gt;/verify&#x60;.
kitName | string |  | Name of the kit library; default: the first library of the config.

## changes
> List what a designer changed on generated nodes (design to code); exit 2 while open


Option | Type | Default | Description
--- | --- | --- | ---
config | string |  | The figcraft.json of the project. Default: &#x60;&lt;projectRoot&gt;/figcraft/figcraft.json&#x60;.
output | string |  | The design file to read; default: designFile of the config.

