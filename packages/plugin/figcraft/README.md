Nx generators and executors for [@rxap/figcraft](../../figcraft): set up applications, libraries and kits for generated FigCraft designs and run capture, build, verify and changes as Nx targets.

[![npm version](https://img.shields.io/npm/v/@rxap/plugin-figcraft?style=flat-square)](https://www.npmjs.com/package/@rxap/plugin-figcraft)

- [Install](#install)
- [Generators](#generators)
- [Executors and the target chain](#executors-and-the-target-chain)
- [Documentation](#documentation)

The executors are thin wrappers over the core: they load `figcraft.json` and the files next to it, derive the library links from the Nx project graph and call `runCapture`, `runBuild`, `runVerify`, `detectChanges`. The configuration, the pipeline and the files of a project are described in [@rxap/figcraft](../../figcraft/README.md).

The plugin needs a styleguide build per project: a `prism-build` target from `@rxap/plugin-ng-prism`.

## Install

```sh
pnpm add -D @rxap/plugin-figcraft
pnpm nx g @rxap/plugin-figcraft:init
pnpm nx g @rxap/plugin-figcraft:init-library --project my-lib
```

Step by step: [GETSTARTED.md](GETSTARTED.md).

## Generators

Run `pnpm nx list @rxap/plugin-figcraft` to see them; every generator has `--help`.

| generator | does |
| --- | --- |
| `init` | workspace: target defaults and cache inputs in `nx.json`, LFS rule for `*.figcraft`, cache ignore, devDependencies |
| `init-application` | one application (mode `application`): `figcraft/` folder, screens from the router, targets, design profile, override audit |
| `init-library` | one or more libraries (mode `library`), own or shared design file |
| `init-kit` | the angular/components fork (mode `kit`): `compose.json`, publish, `figcraft-update-test` target |
| `sync-screens` | Nx sync generator: `screens.json` in step with the router |
| `screen` | add a screen, a state, an overlay or an edge case to `screens.json` |
| `link` | add a prototype link to `prototype.json` |
| `record-finding` | accept a verify finding with a category and a reason |
| `update-library` | fetch a new version of an external library (kit, rxap) into `design/` |

Options of each: [GUIDES.md](GUIDES.md#generators).

## Executors and the target chain

`init-*` writes explicit targets to `project.json` (no inferred targets) and the tag `figcraft`:

| target | executor | cached |
| --- | --- | --- |
| `figcraft-capture` | `@rxap/plugin-figcraft:capture` | yes, depends on `prism-build` |
| `figcraft-build` | `@rxap/plugin-figcraft:build` | yes, depends on `^figcraft-build` and `figcraft-capture` |
| `figcraft-verify` | `@rxap/plugin-figcraft:verify` | no, depends on `figcraft-build` |
| `figcraft-changes` | `@rxap/plugin-figcraft:changes` | no |

```sh
pnpm nx run my-lib:figcraft-verify          # prism-build, capture, build, verify
pnpm nx run my-lib:figcraft-changes         # what a designer changed
pnpm nx run-many -t figcraft-build          # all projects, dependencies first
```

Options of each executor: [GUIDES.md](GUIDES.md#executors).

## Documentation

- [GETSTARTED.md](GETSTARTED.md): set up an Nx workspace
- [GUIDES.md](GUIDES.md): generators and executors in detail, cache, library links, shared design files, e2e suite
- [@rxap/figcraft docs](../../figcraft/docs/DEVIATIONS.md): deviations and open points
