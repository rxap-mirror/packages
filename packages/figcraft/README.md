Generates FigCraft design files from the ng-prism styleguides of Angular code, verifies them against the rendered code and reports design changes back to the code. Core without Nx; ships the `figcraft` CLI (`figcraft capture|build|verify|changes|update-test`).

[![npm version](https://img.shields.io/npm/v/@rxap/figcraft?style=flat-square)](https://www.npmjs.com/package/@rxap/figcraft)

- [What it is](#what-it-is)
- [Three modes](#three-modes)
- [The pipeline](#the-pipeline)
- [CLI](#cli)
- [Files of a project](#files-of-a-project)
- [Documentation](#documentation)

## What it is

`@rxap/figcraft` turns the rendered code into a design file (`.figcraft`) and checks that the file still matches the code:

```
ng-prism static build --capture--> capture cache --build--> <name>.figcraft --verify--> report
                                                                  ^   |
                                              designer edits  ----+   +--changes--> list for the code
```

- **capture** renders every showcase variant, state and screen with Playwright (Chromium), serializes the DOM and stores a PNG per colour scheme.
- **build** writes the design file from the capture cache: pages, sections, component sets, instances of linked libraries, tokens bound to the kit, screens and prototype. It talks to the headless FigCraft through `figcraft-cli`.
- **verify** checks the file against the code and the cache (coverage, visual edge diff, layout, prototype, references, tiers) and never changes it.
- **changes** lists what a designer edited on generated nodes (design to code).

The package has no Nx dependency. Nx workspaces use [`@rxap/plugin-figcraft`](../plugin/figcraft) (generators and executors on top of this core); every other repository, for example the fork of angular/components, uses the CLI.

It requires an ng-prism styleguide per project (`@rxap/plugin-ng-prism`, target `prism-build`).

## Three modes

`figcraft.json` -> `mode` selects what is generated. All three share capture, DOM serialization, token binding, `keepIds` and the verify checks.

| mode | input | output |
| --- | --- | --- |
| `kit` | the showcases of a framework (angular/components fork) plus `compose.json` | the kit file with component sets, composable `Compose/<selector>` sets, token collections `mat-sys` / `mat-components`, text and effect styles, and the contract `composition.json`; published as a FigCraft library |
| `library` | the showcases of one or several libraries | one page per library, one section per source folder, one set per component named like its selector, `composition.json`; several libraries can share one file |
| `application` | the showcases of an app plus the router | pages by tier (Components, Patterns, Layouts, Views, Overlays), the Screens page with the router chains, prototype links, Edge Cases; hand pages are kept |

Details per mode: [docs/build.md](docs/build.md).

## The pipeline

Targets run in this order (Nx: `figcraft-capture` depends on `prism-build`, `figcraft-build` on `figcraft-capture` and `^figcraft-build`, `figcraft-verify` on `figcraft-build`):

1. `prism-build`: the static ng-prism styleguide (not part of this package).
2. `capture`: writes `<cacheDir>/<project>/...` ([docs/capture-cache.md](docs/capture-cache.md)).
3. `build`: writes the design file and `<cacheDir>/build-report.json` ([docs/build.md](docs/build.md)).
4. `verify`: writes `report.json`, `report.md` and diff images to `<cacheDir>/verify` ([docs/verify.md](docs/verify.md)).
5. `changes`: lists design changes; the next `build` refuses to overwrite them.

## CLI

```sh
figcraft <command> [options]
```

| command | does |
| --- | --- |
| `capture` | render the styleguide into the cache (needs `prismOutputPath` in `figcraft.json`) |
| `build` | write the design file |
| `verify` | run the checks, write the report |
| `changes` | list the open design changes of the design file |
| `update-test` | kit mode: check that files linking the kit survive a rebuild of the kit |

| option | applies to | meaning |
| --- | --- | --- |
| `--root <dir>` | all | workspace root (default: the current directory) |
| `--config <file>` | all | the `figcraft.json`, relative to the root (default `figcraft/figcraft.json`) |
| `--project <name>` | all | project name used for the cache folder and the prism keys (default: the name of the root folder) |
| `--only <A,B>` | capture, build | only these classes (the others keep their previous captures) |
| `--viewports <w,h>` | capture | viewport widths, overrides `figcraft.json` |
| `--hinting <none\|default>` | capture | font hinting of Chromium, overrides `figcraft.json` |
| `--keep-design-changes` | build | keep designer changes instead of aborting |
| `--no-annotations` | build | no migration annotations |
| `--checks <list>` | verify | `coverage,visual,layout,prototype,tiers,references` (default all) |
| `--modes <list>` | verify | `light,dark` (default both) |
| `--design-dir <dir>` | build | folder of the files of external libraries (default `design`); a library `x` of `figcraft.json#libraries` is read from `<dir>/x.figcraft` and `<dir>/x.composition.json` |
| `--help`, `-h` | | print the usage, exit 0 |

Exit codes:

| code | meaning |
| --- | --- |
| `0` | success: capture/build without errors, verify without findings, `changes` without open changes |
| `1` | usage or configuration error: unknown command or option, missing or invalid `figcraft.json`, any exception |
| `2` | the command ran and found something: capture or build errors, verify findings, open design changes, a failed `update-test` check |

Example, in a repository without Nx:

```sh
figcraft capture --root . --config figcraft/figcraft.json
figcraft build   --root . --config figcraft/figcraft.json
figcraft verify  --root . --config figcraft/figcraft.json --checks coverage,visual
figcraft changes --root . --config figcraft/figcraft.json   # exit 2 while a designer's edit is open
```

The CLI handles one project per call; libraries that share one design file and linked workspace libraries come from the Nx plugin.

## Files of a project

A project with a design has a folder `<projectRoot>/figcraft/`:

| file | content | mode |
| --- | --- | --- |
| `figcraft.json` | the configuration | all |
| `overrides.json` | `defaults`, per-class `classes` (`skip`, `open`, `viewport`), `accept` (known differences, categories `override`, `kit-gap`, `rendering`, `fixture`) | all |
| `screens.json` | screen catalogue: chains, viewports, overlays, `act` steps, edge cases | application |
| `prototype.json` | prototype links | application |
| `compose.json` | composable sets: properties, slots, geometry | kit |

Field reference: [GUIDES.md](GUIDES.md#reference-figcraftjson).

## Documentation

- [GETSTARTED.md](GETSTARTED.md): prerequisites, first run, expected run times
- [GUIDES.md](GUIDES.md): `figcraft.json` reference, the project files, the two-way workflow, troubleshooting
- [docs/build.md](docs/build.md), [docs/verify.md](docs/verify.md), [docs/capture-cache.md](docs/capture-cache.md): the pipeline stages
- [docs/DEVIATIONS.md](docs/DEVIATIONS.md): where the implementation differs from the specification and the old tools, and what is still open
