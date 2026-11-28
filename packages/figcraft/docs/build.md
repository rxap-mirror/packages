# Build

`buildProject` / `runBuild` (`src/lib/build/build.ts`) turn the capture cache into the design file (`figcraft.json#designFile`).
All three modes are ported (library, application, kit). Everything is exported from `@rxap/figcraft` except the test doubles
(`src/lib/build/testing.ts`).

```ts
import { buildProject, runBuild, parseConfig } from '@rxap/figcraft';

const result = await runBuild({
  workspaceRoot,
  config: parseConfig(readJson('libs/ui/figcraft/figcraft.json')),
  projects: [{ name: 'ui', root: 'libs/ui', packageName: '@x/ui' }],
});
process.exitCode = result.exitCode; // 0, or 2 when the build failed (the message is in result.errors)
```

`buildProject` throws on anything that stops the build (no capture, no kit, a failing `figcraft-cli` step); `runBuild` is the
same without throwing: the failure is the only entry of `errors` and `exitCode` is `2`. Nothing calls `process.exit`.

## Pipeline

1. **Context** (`createBuildContext`). Reads what the old `build.mjs` kept in module globals: the capture index of every
   project that has one (`<cacheDir>/<project>/index.json`), the theme (`tokens.<first project>.json`), the kit
   (`figcraft.json#kit`, unzipped: variable and style names, the layers), the composition contract of the kit and the linked
   libraries, the font families FigCraft can lay text out with (`text.fonts`), the forge of the repository. Creates the
   design-system adapter's token model (restricted to what the kit publishes), the report, the set of imported kit
   variables and the references of the variant components.
2. **Mode.** `modeFor(config.mode)` (or `options.mode`): `validate`, `pages`, `count` per page.
3. **Scripts.** One `BuildScript` per page. The first one names the file, links the kit (`library.add`) and every
   `linkedLibraries` entry, renames the first page and draws the overview; the others `page.add`. Pages with `select` get
   `page.select` and the base mode of the system collection. Library pages are drawn by `mode.emitPage`.
4. **Run.** Script *i* runs through `FigcraftCli.run` with `in` = the temporary file of the script before (none for the
   first) and `out` = `<designFile>.tmp.figcraft`. The result of every named step gives the node id of `as`; the ids of the
   imported svg layers and of the variant components are collected for the post processors.
5. **Post processors**: the built-in `bindSvgColors`, those of the mode (`wirePrototype`, `annotateMigrations`), `options.postProcessors`,
   and last `markGeneratedLayers`, which stamps the layers of the generated pages with `fcGenerated` (see docs/verify.md;
   not the pages, hand pages, separators, `Library components`, instances) before `keepIds` renumbers the file.
6. **`keepIds`** when the design file exists (and is larger than 4 KiB): carries the node, variable and style ids and the
   published library of the previous file over, plus `mode.handPages(pages)` (pages the build does not generate). Before
   anything is built the previous file is checked: it holds design changes (a stamped layer whose hash differs, i.e. an edit
   made in the design tool), the build throws a `DesignChangesError` listing them (`runBuild`: exit code 2) and touches
   nothing. With `keepDesignChanges` the edits are set again on the layers with the same ids once `keepIds` ran
   (`applyDesignChanges`; the marker keeps the generated value, so they stay design changes until accepted in the code);
   layers a designer deleted from, or drew into, a generated container (docs/verify.md, "Deleted and added layers") are
   carried by `keepIds` itself, which has both files: the drawn-in layers are put under the rebuilt container, the deleted
   ones removed again. `BuildResult.designChanges` and `report.designChanges` say what was `kept` and what was `dropped` (the
   layer or container is gone, the deleted layer is still in use, or the snapshot was too big to name the property).
   `keepIds` matches layers that share a `prismKey` (a section named like a section on another page) on their own page.

   **Hand-drawn frames on generated pages.** A page the build regenerates (a tier page, `Screens`, a generated `Edge Cases`,
   the overview) used to lose what a designer drew directly on it. `keepIds` (`carryPages`, `handFrameRoots`) now carries
   the top-level layers nobody generated over: with the page's children manifest (docs/verify.md) the ones it does not list,
   in a file without one the ones with neither an `fcGenerated` marker nor a `prismKey`; only for a page the previous file
   stamped. They are re-attached after the generated content, with their children and images, and put below its bottom
   edge (80 px gap) when they would sit above that; frames already below are not moved, so a rebuild does not shift them
   and sideways positions never change. They get no marker and are not design changes. `report.handPages.frames` lists them
   (`<page> / <name>`). Hand pages are carried whole as before.
7. **`arrangeLibraryPage`**: FigCraft puts its copy of every imported kit component on the `Library components` page at
   the place it has in the kit; the components are laid out in rows by name, 80 px apart.
8. **Publish** (`config.publish`): `page.select 0`, `library.publish`; `no changes to publish` is not an error
   (`result.published === 'unchanged'`).
9. The temporary file replaces the design file; `build-report.json` is written to `<cacheDir>`.

## Library mode

Pages: `Overview`, the libraries without a group, then per group (sorted) a divider page named like the group
(`- Material`) followed by the library pages (sorted by npm name). A library's group and page name are
`BuildProject.group` / `pageName`; for a file with a single library `figcraft.json#group` / `#pageName` apply. Without a
page name the page is named like the npm package.

Each library page has one section per folder below `src/lib` (nested like the folders; classes directly in `src/lib` go
into a section named like the library folder; a page whose classes all sit in folders gets them as top-level sections),
one component set per drawn class named like its first Angular selector (`x (Class)` when that name is taken), a variant per
capture (`variant=<name>, state=<state>`, plus `viewport=…` for sets with screen captures), the template as the variant's
description, a dev resource linking the source in the forge, and a note section `Without a showcase` listing classes with
a selector that were not drawn (and why: the skip reason, `showcase renders nothing`, `no @Showcase`).

Colours, radii, type and elevation are bound to the kit's variables and styles wherever the declared CSS chain renders the
captured value in light and dark (`TokenBinder`); other values stay literal and are listed per class in the report
(`rawColors`).

## Application mode

One file for an Angular application (`figcraft.json#mode: "application"`, the first project of `projects`). Pages, in order:
`Foundations` (the overview), `Third-party` (hand), `Components`, `Patterns`, `---`, `Layouts`, `Views`, `Overlays`, `- - -`,
`Screens`, `Edge Cases` (hand). Hand pages are every page that is not a tier page, `Screens`, `Foundations` or a separator:
the build creates them empty and `keepIds` carries their content over.

**Tiers** (`resolveTiers`, `tiers.ts`; the decision per selector is `report.tiers`): a `<router-outlet>` in the template
(comments removed) or `config.rootSelector` is a **Layout**; a `loadComponent` / `component:` target of `config.routes`
a **View**; a class one of `config.overlayOpeners` opens (the scanners of `capture/targets.ts`, applied to the sources
below `config.sourceRoot`) an **Overlay**; a component that holds hosts of our own components but paints nothing itself
(`ownLook`) a **Pattern**; everything else a **Component**. Sections mirror the folders (`CacheEntry.sections`, the
section of the classes directly in the source folder is named like it, `app`).

**Screens** (`emitScreens`): per group of `screens.json` a section, per screen a row, per viewport a frame
`<route> @ <w>x<h>` holding the capture of the root layout and every further chain level inserted into the `router-outlet`
slot of the level above; an overlay screen is `<route> + <overlay>`, its overlay instance sits on top (`arrange.back` for
the chain). A state only some viewports reach (`viewports`) leaves the other columns empty, `removed` screens are
skipped, a level the capture did not record is listed in `report.screens.missing`. The Screens page is emitted after
the pages before it ran (`BuildContext.variantIds` holds the node id of every variant).

The catalogues come from `BuildOptions.catalogs` or from `<project root>/figcraft/{screens,prototype,overrides}.json` and
`<cacheDir>/<project>/screens.json` (what the capture recorded).

**Prototype** (`wirePrototype`, a post processor of the application mode; `prototype.json`): per viewport and link the text
layers containing `text` in the screen (`scope: "screen"` the whole screen, else its overlay when it has one; `layer` finds
a layer by name, `backdrop` the overlay's backdrop; `exact` takes the whole text, `nth` / `"all"` pick among the buttons)
are traced to the nearest clickable ancestor (`clickableAround`, never the text) and get one `onClick` interaction: the
first link that reaches a button wins. `to` navigates to the screen at the same viewport (`{on}`, `{base}` are replaced;
`on` may be a list), `back` goes back, `url` opens it, `stay` + `effect` + `why` keeps the screen and stores the reason as
plugin data `stay`, `after` is an `afterDelay` on the frame, `viewport` limits a link to one viewport, `flows` start at a
route's frames (`<name> <width>`). A link whose screen or button is missing is left out and listed in
`report.prototype.missing`. Frames on every page that drew screens (Screens, Edge Cases) are wired. With neither links nor
flows nothing runs.

**Edge cases.** Showcase variants with `edgeCase: true` (or a name that starts with `edge`, any case) and screens with
`edgeCase: true` are drawn on `Edge Cases` instead of their normal place: the screens first (their sections keyed
`<project>/screens/edge/<group>`), the component sets of the edge variants below them (keyed
`<project>/edge/<Class>`, sections `<project>/edge/section/...`; variant keys do not change, so the coverage and visual
checks treat them like any other variant). A class none of whose drawn captures is a normal one stays whole on its tier
page. When there is an edge case the page is generated (the previous file's version is replaced); without one it stays a
hand page that `keepIds` carries over. Name edge screens `<route> (edge: <case>)`: the frame is `<route> @ <w>x<h>`.

**Migration annotations** (`annotateMigrations`, a post processor of the application mode, `BuildOptions.annotations`, default
`config.annotations` = true). Where the code restyles a framework element outside its theme or token API, an `accept` of
category `override` (overrides.json) records it. The design draws the plain kit instance; every instance inside a variant
whose key the accept's pattern matches (on `<project>/<Class>/<key> (light|dark)`, like verify) and that meets its `region`
(in the variant's coordinates) gets a FigCraft annotation of the category `Migration` (created when the file has none)
with the reason as label (`annotation.addCategory`, `annotation.add`). An instance is annotated once. `report.annotations`
counts them. The annotations are written before `keepIds`, which
keeps the layer ids, so a rebuilt instance carries its annotation and the next build writes it again on the same node.
Annotation categories are numbered per file (`custom-1`, ...): `keepIds` (`mergeAnnotationCategories`) keeps the categories
of the previous file by name, adds the ones only the rebuilt file has (a clashing id is renumbered) and points the
annotations of the rebuilt layers at them, so `Migration` stays one category and the categories a designer added, and the
annotations on hand-drawn layers that name them, survive a rebuild.

**Linked libraries.** An element whose selector is in the composition contract of a linked library
(`LinkedLibrary.composition`) is captured as an instance (hand the merged `sets` of the kit and the linked libraries to
the capture's `composition` option) and drawn as an instance of that library's set: `library.import` names the library
(`ComposeSetInfo.library`), the layers of the set (part geometry) are read from the library's file, and every linked
library is added to the document (`library.add`).

## Kit mode

The design file that is the kit other files link (`figcraft.json#mode: "kit"`, `compose` required, `composition` the
contract that is written). The file links nothing: its variables and styles are local (`BuildContext.localKit`: no
`library.*` commands for them, `style.apply` instead of `library.applyStyle`, `variable.setMode`), the token model is not
restricted to a kit, `composeSets` is empty (the old contract says nothing about the new build).

* **Pages**: `Foundations` (`emitFoundations`), then the pages of the library mode (dividers by group, one page per library).
  `BuildMode.emitOrder` makes the pages emit first and Foundations last, because the foundations create the component
  tokens (`mat-components`) and CSS system colours (`color-scheme/...`) the other pages registered while binding colours; the
  scripts still run in page order.
* **Foundations**: collection `mat-sys` (Light/Dark) from the captured theme (`TokenBinder.sysVariables`), collection
  `mat-components` (`comp`, aliases of the system tokens), text styles `mat-sys-<role>` bound to the type scale variables,
  effect styles `mat-sys-level<n>`, and an overview of colours, type scale and elevations (`emit-foundations.ts`).
* **Composable sets** (`emit-compose.ts`): the captures of showcase variants named `compose <key>: <property>=<value>, ...`
  are not part of their class's component set; per compose.json key they make `Compose/<key>`: every variant is the captured
  root element (`composeGeometry` lays them in a grid: first variant property across, the others down), a root that is the
  slot gets an inner slot frame (`slotInRoot`), an unpainted root grows to the captured bounds (`fitToCapture`), marked texts
  become text properties, optional parts boolean properties, projection areas slots (`LayerCtx.compose` registry); the
  children of such a variant get constraints from the edges they sit at and the sizing the capture says. A key without
  variant properties is a single main component. compose.json and the capture disagreeing (unknown value, property, a
  declared text/boolean/slot not captured) fails the build with the key. The sets are drawn in a `Compose` section above the
  component sets of the page.
* **composition.json** (`composition.ts`, written by `KitMode.finish` after the file is published): see below.
* **Publish** (`config.publish`) and `keepIds` as in the other modes, so files linking the kit keep working.

`composition.json`, keyed by Angular selector (the compose.json key):

```jsonc
{
  "_doc": "...how to map a rendered element...",
  "library": { "name": "<docName>", "id": "<manifest id>", "version": 1 },
  "sets": {
    "button[matButton]": {
      "component": "Compose/button[matButton]",   // name of the set in the library
      "id": 17214,                                // node id of the set (or of the single component)
      "type": "componentSet",                     // or "component"
      "class": "MatButton",
      "import": "@angular/material/button",       // <package name>[/<first section of the class>]
      "root": "button[matButton]",                // compose.json root, default the key
      "variants": { "appearance": { "default": "text", "options": ["text", "elevated"], "match": { "elevated": ".mat-mdc-raised-button" } } },
      "text": { "label": { "selector": ".mdc-button__label", "default": "Label" } },
      "placeholder": { },                         // only when compose.json has placeholder texts
      "boolean": { "showIcon": { "selector": ":scope > mat-icon", "default": true } },
      "slots": { "labelContent": { "selector": "..." } },
      "open": true,                               // only for a set that needs an opened surface
      "templates": { "<button matButton>": { "appearance": "text" } }
    }
  }
}
```

`runUpdateTest(options)` (`update-test.ts`, the CLI's `figcraft update-test`) checks that files linking the kit keep working
when it is rebuilt: it builds a small kit (`sample`) and a consumer file with an instance of every variant, text overrides,
variable and style bindings and (with `composable`) text properties and slot content; rebuilds the kit in full over the same
file, edits it like an upstream change (primary colour, one variant's text), publishes, accepts the update in the consumer
and checks that nothing was lost. It needs `figcraft-cli`, works in `<cacheDir>/update-test/` and returns `{exitCode, failures,
dir}` (`exitCode` 2 on a failed check). Without `projects` it takes the projects that have a capture in the cache.

## BuildOptions

| option | meaning |
| --- | --- |
| `workspaceRoot`, `config` | the workspace and the parsed `figcraft.json` |
| `projects` | `{name, root, packageName, group?, pageName?}[]`: the libraries of the file (all libraries sharing the design file) |
| `only` | build only these classes |
| `output` | the file to write, default `config.designFile` |
| `keepScripts` | keep the page scripts in `<cacheDir>/scripts` (default cli only) |
| `cli` | a `FigcraftCli`; default the real `figcraft-cli` |
| `linkedLibraries` | `{name, file, composition?}[]` other libraries to link, computed by the plugin from the project graph and `config.libraries`; their composition contracts feed the instance geometry |
| `compose` | (kit mode) compose.json `sets`; default `config.compose` |
| `catalogs` | `{screens?, prototype?, overrides?, captured?}` (application mode); default: the files of the project |
| `annotations` | write Migration annotations for accepted overrides (application mode); default `config.annotations` |
| `keepDesignChanges` | carry the design changes made in the file over a rebuild instead of refusing it (every mode) |
| `overrides` | `{classes: {X: {skip: 'reason'}}}`: classes left out |
| `forge` | `{kind: 'gitlab' | 'github' | 'none', baseUrl?, branch?}`; default from `git remote get-url origin`, branch from `origin/HEAD`, else `development` |
| `overview` | `{generatedFrom?, tool?}` for the overview text |
| `postProcessors` | `PostProcessor[]` (after the built-in ones and those of the mode, e.g. `wirePrototype`) |
| `mode` | a `BuildMode`, instead of `modeFor(config.mode)` |
| `log`, `warn` | progress and warnings |

## Design-system adapter

`DesignSystemAdapter` (`src/lib/adapters/adapter.ts`) is everything the build knows about the design system: the names of the
kit's collections (`mat-sys`, `mat-components`), the base mode, the page chrome variables and text styles, the kit sets that
take the geometry of the captured parts, and `createTokens` (the token model restricted to the kit). `materialAdapter` wraps
`TokenModel` and `tokenCatalog`; `figcraft.json#adapter` picks it (`resolveAdapter`).

## FigcraftCli

`FigcraftCli.run(script, {in, out, label})` returns one `StepResult` per step (`as` and `id` filled in). The real one
(`createFigcraftCli`, `defaultFigcraftCli`) runs `figcraft-cli run <script.json> [--in X] [--out Y]` and throws with the
`"ok":false` lines. `FakeFigcraftCli` (`build/testing.ts`, not exported) records the scripts and fabricates ids; use it to
test an orchestration without the binary.

## The report

`<cacheDir>/build-report.json` (`BuildReport`):

| key | meaning |
| --- | --- |
| `rawColors` | per class, the colours of our own CSS that no token renders |
| `svgs`, `images`, `gradients`, `layers` | counters |
| `skipped` | `<Class>: <reason>` |
| `fontFallbacks`, `missingFonts` | `<font> -> <platform font>` counts; families FigCraft cannot lay out |
| `notInKit` | kit variables the capture binds to but the kit lacks |
| `kitSets` | instances per kit set |
| `tiers` | component to tier (application mode) |
| `instances`, `missingSlots` | instances of kit sets; slots the kit variant does not have |
| `emptyCaptures` | captures marked `empty: true` in `index.json` (the page rendered nothing), as `<project>/<Class>/<key>`; no frame is drawn for them (absent when there are none). A class where every capture is empty is also listed on the page's `Without a showcase` note ("showcase renders nothing") |
| `designChanges` | `{kept, dropped}` counts with `keepDesignChanges` |
| `screens`, `prototype`, `annotations`, `handPages` | application mode: `screens` `{drawn, missing}`, `prototype` `{links, flows, missing}`, `annotations` the Migration annotations written; `handPages` is the `keepIds` result (hand pages carried, `frames`: hand-drawn frames kept on generated pages) |
| `tokens` | `{bound, heuristic, raw, numeric, conflicts}` of the token model |

## Extension points (application and kit mode)

* **`BuildMode`**: `validate`, `pages`, `count`, `emitOverview`, `emitPage`, `handPages`, optional `postProcessors`. A `PageSpec` has a `kind`
  (`overview`, `library`, `divider`, `hand`, `tier`, `screens`), an optional `project`/`tier`, `select` and the `count`.
  `kind` `hand`, `divider` and `overview` are not drawn by `emitPage`; hand pages are carried over by `keepIds`.
  `emitPage(bc, s, project, {entries, missing, rootName})` draws any subset of a project's classes (a tier) and
  `emitOverviewSection` draws an overview from `[style, text]` lines.
* **`PostProcessor`** (`{name, run(context)}`), run after the scripts and before `keepIds`. The context has the document
  (`file`), the `cli`, every page's `script`, step `results` and `ids` (node id by `as`), `svgs`, and `variantIds`
  (`<Class>/<capture key>` to node id): `wirePrototype` and the `fcGenerated` marker belong here. `BuildScript.data` is a
  free bag for what a mode keeps next to its steps (screen frames, prototype links).
* **`LayerCtx`**: `helpers` (the slot-content section), `outlets`, `backdrop`, `flow`.
* **`BuildContext.variantRefs`**: the variant component of every set, resolved to node ids in `PostProcessContext.variantIds`.

## Deviations from the old pipeline

`src/lib/build/old-parity.spec.ts` replays a fixture capture (`__fixtures__/old-parity`) and compares the page scripts with the ones
the old `tools/figcraft/build.mjs` produced for it; the only difference is the overview text below.

Where the viewer copy fixed a bug that also affects library mode, the fix is taken (marked `// DEVIATION:` in the code):

* variant rows are keyed by variant, viewport and label: a labelled capture (`<variant>@<viewport>:<label>`) no longer lands
  on the unlabelled row; library captures have no viewport or label, so library layouts are unchanged;
* the `Library components` page is arranged (`arrangeLibraryPage`);
* the overview text is parametrized (document name, library folder, tool, kit name); `(tools/figcraft)` became
  `(@rxap/figcraft)`;
* kit mode: the composable sets are drawn in one `Compose` section per library page (the kit script had one per entry point),
  the entry point of a class is the first section of its capture entry (there is no `entryPoint` / `Examples` kind in the
  capture index, so no `Examples` section), the `_doc` text of composition.json names this package, and the kit's
  per-auto-layout child sizing (`layoutSizingH` ...) applies only in kit mode and to composable variants;
* edge cases (new): a class with only edge variants is not moved off its tier page; the hand-drawn frames on a generated
  Edge Cases page (like on any generated page) are carried over below the generated content;
* application mode: the overview text is parametrized (document name, kit) instead of naming the viewer and its tools;
* the forge link supports GitLab, GitHub and none; the default branch can be configured;
* publishing happens only when `config.publish` is set.
