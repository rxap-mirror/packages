# Guides: @rxap/figcraft

- [Reference: figcraft.json](#reference-figcraftjson)
- [Reference: the other files](#reference-the-other-files)
- [Two-way workflow: code and design](#two-way-workflow-code-and-design)
- [Verify: triage a finding](#verify-triage-a-finding)
- [Edge cases](#edge-cases)
- [Failure behaviour and limits](#failure-behaviour-and-limits)
- [Troubleshooting](#troubleshooting)

## Reference: figcraft.json

`<projectRoot>/figcraft/figcraft.json`. Parsed by `parseConfig` (`src/lib/config/config.ts`): defaults are filled in, an unknown key or an invalid value is an error that lists every problem (`Invalid figcraft.json: - ...`). Paths are relative to the workspace root unless noted.

| field | type | default | meaning |
| --- | --- | --- | --- |
| `$schema` | string | | accepted and ignored (no JSON schema is shipped yet, see [DEVIATIONS](DEVIATIONS.md)) |
| `version` | number | `1` | config format version |
| `mode` | `kit` \| `library` \| `application` | required | what is generated |
| `adapter` | string | `material` | design-system adapter: token bindings, override audit, kit contract. Only `material` is shipped |
| `docName` | string | required | name of the FigCraft document. Libraries that share a design file use the same `docName` |
| `designFile` | string | required | the design file (`.figcraft`) that build writes and verify/changes read |
| `cacheDir` | string | `tmp/figcraft-cache` | the capture cache; also holds `build-report.json` and `verify/` |
| `prismOutputPath` | string | none | folder of the static ng-prism build. Required by `capture` |
| `overridesDoc` | string | `<projectRoot>/figcraft/material-overrides.md` | the markdown file that lists the application's overrides of the design system, relative to the workspace root. `record-finding` appends accepted overrides to it; `init-application` writes its audit there only when the file does not exist |
| `sourceRoot` | string | none | Angular source folder (`src/app`) of an application, for tiers and sections |
| `rootSelector` | string | none | selector of the bootstrapped root component (application): the root layout |
| `routes` | string | none | the router file (application): sync-screens and the tier of route targets |
| `overlayOpeners` | `{ name, pattern }[]` | the three below | patterns that find the classes a source file opens as dialog, sheet or other overlay. `pattern` is a regular expression (flags always `g`); group 1 is the class name. An invalid expression or a missing `name` is an error. Setting the field replaces the defaults |
| `viewports` | number[] | `[1440, 390]` | reference viewport widths of the screens; non-empty, positive integers |
| `fixedTime` | string | `2026-01-15T10:00:00Z` | the clock of the page while capturing, so dates render the same on every run |
| `hinting` | `none` \| `default` | `none` | font hinting of Chromium while capturing |
| `thresholds` | object | see below | visual-check thresholds; missing keys keep their default |
| `kit` | string | none | the kit file that libraries and applications link |
| `composition` | string | none | the kit contract next to it (`<name>.composition.json`). In kit mode: where the contract is written |
| `compose` | string | none | kit mode: the `compose.json`. Required in kit mode |
| `libraries` | `{ name, source, version? }[]` | `[]` | external library files linked from outside the workspace (the kit, an npm package, a release asset). Read from `<designDir>/<name>.figcraft` and `.composition.json`; `update-library` maintains it |
| `group` | string | none | library mode: libraries sharing one file name their group, a divider page such as `- Material` |
| `pageName` | string | the npm name | library mode: the library's page in its file; also the package name in the capture cache |
| `publish` | boolean | unset (no publish) | build also publishes the file as a FigCraft library (kit, library). Nothing is published unless this is true |
| `annotations` | boolean | `true` | write a Migration annotation for every accepted `override` |

The three default `overlayOpeners`:

| name | finds |
| --- | --- |
| `open-call` | `.open(Class` and `.open<T>(Class` (`MatDialog.open`, `MatBottomSheet.open`, services) |
| `open-dialog-directive-token` | `OPEN_DIALOG_DIRECTIVE_COMPONENT_TOKEN ... useValue: Class` |
| `open-dialog-directive-super` | `extends OpenDialogDirective ... super(Class` |

`thresholds` (verify, visual check; defaults `maxDiff 0.1`, `tile 16`, `tileShare 0.12`, `edge 40`, `minTiles 4`, `minPixels 0`):

| key | meaning |
| --- | --- |
| `maxDiff` | share of differing pixels the whole image may have (0.1 = 10 %) |
| `tile` | edge of a hot-spot tile in pixels |
| `tileShare` | share of edge pixels without a match in a tile that makes it hot |
| `edge` | luminance step (0..255) that makes a pixel an edge |
| `minTiles` | neighbouring hot tiles that must touch to be reported |
| `minPixels` | differing pixels below which a variant is not reported |

`overrides.json` -> `defaults` overrides these per project, and `classes.<Class>` per class (`maxDiff`, `minPixels`, `minTiles`). The generators write `defaults` with `minPixels: 200`.

Example, application:

```json
{
  "version": 1,
  "mode": "application",
  "adapter": "material",
  "docName": "viewer",
  "designFile": "apps/viewer/src/app.figcraft",
  "sourceRoot": "apps/viewer/src/app",
  "rootSelector": "app-root",
  "routes": "apps/viewer/src/app/app.routes.ts",
  "viewports": [1440, 390],
  "prismOutputPath": "dist/prism/viewer",
  "kit": "design/angular-components.figcraft",
  "composition": "design/angular-components.composition.json",
  "libraries": [{ "name": "rxap", "source": "@rxap/figcraft-design", "version": "3" }]
}
```

## Reference: the other files

All next to `figcraft.json`. The generators of `@rxap/plugin-figcraft` write them; the shapes below are what capture, build and verify read.

### overrides.json

```json
{
  "defaults": { "maxDiff": 0.1, "minPixels": 200, "tile": 16, "tileShare": 0.12, "minTiles": 4, "edge": 40 },
  "classes": { "UploadComponent": { "skip": true } },
  "accept": [
    { "key": "UploadComponent/", "region": { "x": 0, "y": 0, "width": 200, "height": 60 },
      "category": "override", "why": "restyled with tailwind utilities" }
  ]
}
```

- `defaults` and `accept` are optional (an `overrides.json` with only `classes` is valid).
- `classes.<Class>`: `skip` (nothing is captured), `open` (a surface to open before capture: `{ selector, overlayOnly?, variants? }`), `viewport` (a full-screen layout is drawn at a fixed window size); verify thresholds `maxDiff`, `minPixels`, `minTiles`.
- `accept`: a known difference the hot-spot check reports but does not count (it stays in `report.json` under `visual[].accepted`). `key` is a regular expression on `<project>/<Class>/<variant key> (<mode>)`, e.g. `lib/UploadComponent/0 (light)`; with `region` the hot spot must intersect it. `category` is required:

| category | meaning |
| --- | --- |
| `override` | the code restyles the kit component on purpose (utilities, `!important`). With annotations on, instances get a Migration annotation with `why` |
| `kit-gap` | the kit lacks the feature; `set` names the kit set (required) |
| `rendering` | a difference of the renderers (a frozen animation, glyph positioning) |
| `fixture` | the capture's fixture data differs from what the design draws |

`why` is required: name the cause.

### screens.json (application)

```json
{
  "viewports": [{ "name": "1440", "width": 1440, "height": 900 }, { "name": "390", "width": 390, "height": 844 }],
  "hide": { "AppComponent": [".cookie-banner"] },
  "storage": { "locale": "en" },
  "screens": [
    { "route": "/", "group": "pages", "chain": [{ "class": "AppComponent" }, { "class": "HomeComponent" }] },
    { "route": "/upload (empty)", "chain": [{ "class": "AppComponent" }, { "class": "UploadComponent", "act": [".add", { "fill": "input", "text": "x" }], "label": "empty" }],
      "viewports": ["1440"], "edgeCase": false },
    { "route": "/old", "chain": [{ "class": "AppComponent" }], "removed": true }
  ],
  "overlays": [
    { "name": "Menu", "label": "Menu", "over": ["/"], "level": ["AppComponent"], "click": ["button.menu"], "class": "MenuPanel" }
  ]
}
```

- A screen is a chain of classes from the root layout to the view; levels are inserted into the `router-outlet` slot of the level above. `variant` (default 0), `act` (steps a reader takes before the level is drawn: a Playwright selector to click, or `{ click }`, `{ fill, text }`; `viewport` limits a step to one viewport) and `label` per level.
- A state of a route is named `<route> (<label>)`. `viewports` limits it to some viewports, `edgeCase: true` draws it on the Edge Cases page, `removed: true` marks a route that no longer exists (set by `sync-screens`; verify reports it until the entry is deleted; the build skips it).
- `overlays`: dialogs, sheets, menus opened over routes (`over`) by the `click` steps; `class` may be a record per viewport name.
- `hide`: selectors hidden per class while capturing; `storage`: localStorage seed of every render (`null` removes a key).

### prototype.json (application)

```json
{
  "flows": [{ "route": "/", "name": "Start" }],
  "links": [
    { "on": "/", "text": "Upload", "to": "/upload" },
    { "on": "/upload", "text": "Cancel", "back": true },
    { "on": "/", "text": "Docs", "url": "https://example.com/docs" },
    { "on": "/upload", "text": "Sort", "stay": true, "effect": "same: sorts the list", "why": "no new screen" }
  ]
}
```

A link has exactly one target (`to`, `back`, `url` or `stay`). `stay` needs `effect` (prefix `same:` or `outside:`) and `why`. Click target: `text` or `layer`, refined by `exact`, `nth` (a number or `"all"`), `viewport`, `scope` (`screen`), `backdrop`, `after` (ms, an `afterDelay` on the frame). The click lands on the nearest clickable ancestor of the text, never on the text. A link whose screen or button is missing is left out and listed in `report.prototype.missing`. Details: [BUILD.md](BUILD.md).

### compose.json (kit)

Keys of `sets` are the composable kit sets (`Compose/<key>`): the selectors that mark their parts (`root`, `text`, slots, optional parts, `open` for a surface opened first), forced layout and `geometry`. The kit build writes the contract `composition.json` from it. The shape is read by `build/emit-compose.ts` and `capture/capture.ts` (`ComposeSpec`); generator `init-kit` creates it as `{}`.

## Two-way workflow: code and design

The design file is not a pure build artifact. The build generates it, afterwards a designer may edit it in FigCraft. The JSON files only hold the frame (which screens, chains, states, links exist and which findings are accepted); everything visible comes from the capture of the code.

**Marker.** After building a layer the build stamps it with plugin data `fcGenerated` (a 16 hex character hash of its generated properties) and `fcGeneratedProps` (a snapshot, so a change can be shown property by property). A layer whose current hash differs from `fcGenerated` was changed by a human; no second file is needed as a base. Not stamped: pages, hand pages, separators, the `Library components` page, instances and layers inside an instance. Details: [VERIFY.md](VERIFY.md).

**Code to design** (regenerate): `capture`, `build`. Hand pages (every page that is not generated: `Third-party`, an `Edge Cases` page without edge cases, anything a designer added) are carried over by `keepIds`, as are node, variable and style ids and the published library.

**Design to code:**

```sh
figcraft changes --root . --config figcraft/figcraft.json
```

lists node, page, property, old and new value (and the component or file in the code when known) and exits 2 while changes are open. A change is a task for the code or for the `@Showcase`. When it is implemented the regeneration produces the same value and the change disappears from the list.

**Conflicts.** `build` runs the check on the previous design file before it builds anything. With open changes it stops with the list (exit 2) and touches nothing. Choose:

- implement the change in code, then `capture` and `build` again, or
- `figcraft build --keep-design-changes`: the edits are set again on the new file after the ids were carried over, and the result names what was `kept` and what was `dropped` (the layer is gone, or the old snapshot was too big to name the property). They stay open as design changes until the code produces them.

Not detected: layers a designer deleted or added by hand inside a generated container (the marker only knows what it stamped).

## Verify: triage a finding

`verify` writes `<cacheDir>/verify/report.md` (tables, the 20 worst variants, accepted differences) and `report.json`, plus a diff image per variant. Read a finding, then either fix the code/showcase or accept it with a category and a reason (generator `record-finding` in Nx, or edit `overrides.json` by hand):

| finding | usual action |
| --- | --- |
| coverage: class without a set, capture error | fix the showcase (`@rxap/plugin-ng-prism`), re-capture |
| visual hot spot | fix the code; if the difference is intended, `accept` with `override` / `kit-gap` / `rendering` / `fixture` |
| layout overlap or sticks out | rebuild; report a bug when it persists |
| prototype: button without a click | add a link (`link` generator, `prototype.json`) |
| references: failed request, wrong MIME type, console error | fix the fixture or the styleguide; known noise via `ignoreConsole` of `runVerify` |
| tiers: link goes upwards | fix the dependency (application > library > kit) |

Checks and exit code in [VERIFY.md](VERIFY.md): `0` clean, `2` findings, `1` for errors such as a missing design file or a failing `figcraft-cli`.

## Edge cases

Extremes (long text, many items, empty) are drawn on a generated `Edge Cases` page instead of their normal place, and verified like every variant. A showcase variant is one when it has `edgeCase: true` in its `@Showcase` or a name that starts with `edge` (any case). A screen is one with `edgeCase: true` in `screens.json`. Without any edge case the page stays a hand page that `keepIds` carries over; with one it is generated, and hand-drawn frames on it are not carried (see [DEVIATIONS](DEVIATIONS.md)).

## Failure behaviour and limits

- **Corrupt design file.** A parent cycle in a design file used to send every walk up the tree into an endless loop. The walks now share one guarded helper that throws a clear error, and `keepIds` checks the previous file first.
- **Timeouts.** A `figcraft-cli` run is killed (`SIGKILL`) after 10 minutes; the error names the script. Every run reports its duration.
- **Nothing exits the process** inside the core; the CLI returns the exit code.
- **`figcraft.json` and JSON files** that cannot be parsed fail with the file name (`<file> is not valid JSON`).
- **Capture errors** are returned as data (`errors`), do not abort the other variants, and give exit 2.
- **Overlays** are verified by their panel only; `references.json` is written during the capture, so a project without a capture has nothing to check.
- **CLI scope.** The CLI builds one project per call. Libraries that share one file, library links derived from the Nx project graph and the `tiers` check across files need the Nx plugin.

## Troubleshooting

| symptom | cause and fix |
| --- | --- |
| `figcraft config not found: ...` (exit 1) | `--config` is relative to `--root` |
| `Invalid figcraft.json: - unknown key ...` | a typo or a field of a newer version; fix the key |
| `no styleguide build: set prismOutputPath in figcraft.json` | run `prism-build` and set `prismOutputPath` |
| `playwright` cannot be resolved | install it (pinned) or set `FIGCRAFT_PLAYWRIGHT_PATH` |
| Chromium missing | `pnpm exec playwright install chromium` |
| build aborts listing design changes | see [Conflicts](#two-way-workflow-code-and-design) |
| text wraps differently in the design | check `hinting` is `none` and the font is installed (`fontFallbacks` in `build-report.json`) |
| a cache hit hides a changed library | design files must be excluded from the Nx default input (the plugin's `init` does this) |
| a `figcraft-cli` step takes 10 minutes and dies | a hanging FigCraft process; run the named script by hand with `figcraft-cli run` |
