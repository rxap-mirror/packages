# Deviations and open points

Where `@rxap/figcraft` and `@rxap/plugin-figcraft` differ from the specification (`plugin-figcraft-spec.md`, draft of 2026-11-27) and from the three old pipelines (angular/components `prism/scripts/figcraft`, rxap `tools/figcraft`, the viewer's `tools/figcraft`), and what is still open. Sources: the `// DEVIATION:` comments in `packages/figcraft/src`, the commit messages since `410e57d4f`, and the decisions of the project owner.

## Decisions taken

| decision | consequence |
| --- | --- |
| The packages are TypeScript with CommonJS output (`"type": "commonjs"`), not the `.mjs` scripts of the old tools | the old modules are ported as typed functions: options instead of globals and argv, errors returned as data, nothing calls `process.exit` |
| `*.figcraft` files are stored in Git LFS (rule added to `.gitattributes`: `*.figcraft filter=lfs diff=lfs merge=lfs -text`; the `init` generator writes it) | the spec named the cache ignore but not the LFS rule |
| Equality with the old, committed `rxap.figcraft` is a **plausibility check, not a requirement**: the old output may be flawed | differences found by comparing a regenerated file with the old one are analysed one by one; they are fixed in the new code only when the old behaviour was right |
| The documentation is in English, the specification is German | |

## Known differences to the old output

Found by regenerating `packages/angular/rxap.figcraft` (30 libraries) and comparing:

| difference | reason |
| --- | --- |
| 3 renders that draw nothing are marked `empty` in the capture cache, instead of phantom frames in the design | the old output has a frame for each; the new one records that nothing was drawn. Verify lists them under `empty` |
| text widths are not rounded | the new output keeps the captured width; the old output has rounded widths. Accepted as a difference, not a defect |
| 4 extra `router-outlet` frames in `ngx-material-authentication` | the new output has four `router-outlet` frames that the old output does not have. The reason is not analysed; plausible, not yet confirmed as wanted |
| `library.publish` runs only when `figcraft.json#publish` is true | publishing is an explicit choice: the build calls `library.publish` only when `figcraft.json#publish` is true (the executor option `publish` overrides it). The CLI has no publish flag |
| `src/lib` is not a section of its own | fixed after the comparison (the first version created a section named `lib`); the old layout has no section for `src/lib` and one per folder below it |
| the capture names the package after `pageName` (the npm name), not after the Nx project | fixed after the comparison; the cache recorded the project name |
| prototype stubs are not created by `sync-screens`; `verify` reports a button without a click | see the table below |
| edge cases are marked by the `edgeCase` flag or a name that starts with `edge` | the old pipelines had no edge cases |

## Deviations from the specification

| spec point | what is implemented | reason |
| --- | --- | --- |
| 4: `sync-screens` also reconciles `prototype.json` with the clickable elements and creates stubs with `todo` | `sync-screens` only reconciles `screens.json` (new routes get a screen, vanished ones `removed`). Prototype stubs are not created; `verify` (check `prototype`) reports every reachable button, link, `mat-form-field`, `mat-select`, `mat-expansion-panel-header` or `summary` without a click as a finding | the verify finding serves as the to-do list; no further reason is recorded |
| 4: `init` ... "probes `figcraft-cli`, Chromium and fonts; places the kit (calls `update-library`)" | `init` sets target defaults, LFS rule, cache ignore, `@rxap/figcraft` and `playwright` as devDependencies and records `designDir` / `kit`. It does not probe the tools and does not copy the kit; the kit is placed by `update-library` | not recorded; the prerequisites are listed in `GETSTARTED.md`. Treat as open |
| 2: a JSON schema for every file of `figcraft/` | not shipped (`packages/figcraft/schemas` is empty). `figcraft.json` is validated in code (`parseConfig`), the other files are read with defaults | open, see below |
| 3: `changes` exits 2 while changes are open | the CLI exits 2. The Nx executor returns `success: false`, which Nx reports as exit 1 | an Nx executor returns only success or failure |
| 3: executor options `capture`: `prismOutputPath`, `config`, `only`, `viewports`, `hinting`, `cacheDir` | adds `concurrency` (parallel pages, default 4) | speed |
| 3: `build` options | adds `keepDesignChanges`, `keepScripts`, `designDir` (the spec names the CLI flag `--keep-design-changes`) | design-changes guard, replay of a failing page, location of external library files |
| 3: `verify` options | adds `kitName`; `report` is a folder, default `<cacheDir>/verify` | |
| 3: inputs of the Nx cache are the styleguide build, the configuration and the kit | `namedInputs.default` excludes `{projectRoot}/**/*.figcraft`, and the figcraft targets exclude `{workspaceRoot}/**/*.figcraft` before adding the kit back; `figcraft-build` declares `{options.output}` as its output | a project's design file changes bytes on every build; inside the default input no figcraft task was ever a cache hit and dependents saw their libraries' files through `^default` |
| 4: `init-library` options `project` / `projects`, `designFile`, `pageName`, `group`, `publish` | adds `docName` (shared design files), `kit`, `composition` (paths recorded in `figcraft.json`), `overwrite`, `skipFormat` | several libraries in one file must share the document name; the kit location is per workspace |
| 5: "new components designed in FigCraft are hand components marked planned; coverage lists them as planned" | not implemented. A component drawn by a designer without code is a hand page or hand node, and coverage does not know it | open, see below |
| 5: the marker hashes the generated properties | as specified (`fcGenerated`, plus `fcGeneratedProps` for the per-property report) | the snapshot is an addition: a change is shown with its old value |
| 6/8: skills, adoption prompt, ng-prism `edgeCase` field, the angular/components fork | outside the packages | tracked elsewhere |

## Deviations from the old tools (code comments)

| where | deviation | reason |
| --- | --- | --- |
| `capture/capture.ts` | an attribute without a value (`data-prism-excluded`) is an exclusion with the reason `excluded` | the viewer copy stored an empty reason and crashed on the missing tree |
| `verify/layout.ts` | the finding item is the whole path (`page / section / set`) | the viewer printed the page and the parent only |
| `verify/layout.ts` | a variant that sticks out of its set is reported too | the viewer checked sections only |
| `build/geometry.ts` | rows of a set are keyed by variant, viewport and label | the viewer copy's fix; the old rxap build keyed by variant only (library captures have neither viewport nor label, so the library layout is unchanged) |
| `build/post-process.ts` (`arrangeLibraryPage`) | the `Library components` page is arranged (rows by name, 80 px apart) in every mode | the old library build imported no kit components; the viewer copy arranges. Composable sets need it too |
| `build/edge.ts` | edge variants move to the Edge Cases page; a class with only edge variants is not moved | the old pipeline had no edge cases |
| `build/modes/application-mode.ts` | a generated `Edge Cases` page replaces the page of the previous file; hand-drawn frames on it are not carried | a page is either generated or hand-drawn |
| `build/modes/application-mode.ts`, `library-mode.ts` | the overview text is parametrized (document name, library folder, tool `@rxap/figcraft`, kit) instead of naming the app, `tools/figcraft` and a project document | the text must be valid outside the three repositories. `old-parity.spec.ts` treats this as the one expected difference |
| `build/emit-layer.ts` | children of an auto layout that span the frame fill it only in kit mode and for composable variants | the kit script did this for every auto layout; the library and application pipelines never did |
| `build/emit-compose.ts` | the import path of a class is `<package>/<first section>` | the kit script knew an `entryPoint`; the capture index has sections, whose first one is the entry point folder |
| `build/composition.ts` | the `_doc` text of `composition.json` names this package | it named `scripts/figcraft/build-library.mjs` |

## Open

| point | state |
| --- | --- |
| Application mode vs the viewer | **compared (2026-11-28)**, building the viewer from its own capture cache into a temp folder, nothing written to the viewer repository. Result: the same 11 pages, the same tiers (Views 20, Overlays 14, Patterns 13, Components 45, Layouts 4), the same 182 screens and 1146 prototype links, the same variables and styles; Screens, Views and Overlays have the same node counts. The generated Components and Patterns pages hold 40 and 21 nodes more, the `Library components` page is no longer listed (a fresh build hides it, as the old build did). Found and fixed on the way: `routes` and `sourceRoot` were resolved against the project root (every view and dialog landed on Components); a refused `Library components` arrange (newer FigCraft) is now a warning. Takes about 55 s |
| New verify findings | **triaged for the first viewer test (2026-11-30).** The 3 console errors are fixed in the styleguide host of `@rxap/layout`; the missing label of directive showcases is fixed in the capture (directives are drawn with their host). The 18 remaining visual findings of the 30 libraries are accepted with a reason in the `overrides.json` of their project (`rendering`: header icon circles a few pixels off in `Layout`/`Sidenav`, native browser buttons instead of Material buttons in the `Error` and `Changelog` dialogs, glyph edges; `TableSelectInput` dark scheme with a class `maxDiff`). Verify reports 0 findings with them. The offset of the header circles and the dark `TableSelectInput` remain open improvements |
| JSON schemas for the files of `figcraft/` | not shipped |
| `planned` components (design first) | not implemented |
| The `4 extra router-outlet frames` in `ngx-material-authentication` | plausible; not confirmed against the intent |
| Skills (`figcraft-design`), adoption of the viewer and the fork, ng-prism `edgeCase` field | outside these packages |
| Old scripts | the root `package.json` still has the scripts `figcraft:capture|build|verify` that run `tools/figcraft/*.mjs`; they are removed after the adoption |

## Own components as instances (decision 6, 2026-11-30, phase 1)

The old pipelines drew every embedded component of the project itself as copied layers; only kit elements were instances.
Now an embedded host of an own component (`host` in the capture, from the element selectors of the project's components)
is an **instance of the variant of its set** that looks most like it:

- **Match:** structural best fit (`build/own-instances.ts`): layers depth first by type and name, text content left out; a tie
  goes to the closer size. The DOM carries no input values, so inputs are not used. Below a share of 0.8 the nearest variant
  is still instanced and `verify` reports `instance-mismatch`.
- **Size and texts:** the instance has the size of the capture; texts that differ from the variant are overrides
  (`node.find` + `node.set characters`), by position. When the number of texts differs nothing is overridden
  (`ownInstances.textsUnpaired` in `build-report.json`).
- **Order:** the sets of a page are drawn after all its sections exist, bottom-up (`build/own-registry.ts`); sets embedded
  from an earlier page need no waiting. A cycle is a build error.
- **No silent fallback:** a host whose set is not built yet is drawn as layers and listed in `ownInstances.layerCopies`;
  `verify --checks instances` reports it, and every frame named like an own host inside a variant, as `layer-copy`.
- **Switch:** `figcraft.json` → `ownInstances: false` restores the old behaviour (layers, sets drawn in place); the parity specs
  against the old build use it.
- **Capture:** the contracts of the linked libraries (`<design dir>/<name>.composition.json`) are merged into the capture's
  composition, so their components become instances too.
- **Not yet (phase 2):** slots for projected content (`ng-content`) of own sets, text properties, a contract file for own sets,
  library mode against other libraries of the same workspace.

### The bridge: derived variants (decision 6, user decision C, 2026-11-30)

Target: every state and width in which a component is embedded is an `@Showcase` variant of that component. Until then
(`build/own-derived.ts`): a host that no showcase variant fits (structure below 0.8, a text without counterpart, or width or height
more than 1.5 px off) gets a **derived variant** in the set of its component, generated from the usage capture, and the instance
uses it. It is marked (`pluginData.derived` = where it is used, description, variant name `derived <class> <key>`), named by a
hash of selector, structure and size (stable across builds), and listed in `build-report.json` → `ownInstances.derived`.
`verify --checks instances` reports each as `missing-showcase` (the to-do list for the showcases). A showcase variant that fits
the usage replaces it in the next build. Known limit: a derived variant does not follow edits of the other variants.

### Responsive mains (decision 6, user decision of 2026-12-01: own components only, absolute fallback, reported)

Capture format 2 (`CaptureFile.layout`): an empty growing child of a flex row (`<span class="grow">`) is a `spacer` frame, so the
gaps around it are the row gap and `verifiedLayout` maps the row; growing children carry `layoutSizingH/V: fill`; a flex
container that cannot be mapped exactly says why (`unmappedLayout`: wrap, absolute child, direction, order, gap, main or cross
alignment) and keeps absolute children. In the variants of own sets (`ownInstances`) the build applies the sizing of the children
and constraints (including centre) to frames no layout places; the unmapped frames are listed in `build-report.json` →
`unmappedLayout`. A variant captured with format 2 without unmapped frames is `responsive`: the fit test no longer compares size,
nor the place and size of what an auto layout decides, so another width or text length is no longer a derived variant.
Old captures (without the format) behave as before. Recapture after updating.
