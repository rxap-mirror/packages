# Capture cache

`captureProject` / `runCapture` (`src/lib/capture/capture.ts`) write the cache that build and verify read. Every
shape below is exported as a TypeScript type from `@rxap/figcraft` (`cache-types.ts`).

## Layout

`<cacheDir>` is `figcraft.json#cacheDir` (relative to the workspace root, default `tmp/figcraft-cache`).

```
<cacheDir>/
  tokens.<project>.json              TokensFile
  images/<sha1>.<ext>                shared by all projects (bytes of every <img> / background image layer)
  <project>/
    index.json                       CaptureIndex
    screens.json                     ScreensOutput (only when screens were rendered)
    references.json                  ReferencesIndex (what the pages requested and logged, see below)
    <Class>/<key>.json               CaptureFile
    <Class>/<key>.light.png          reference image, light scheme
    <Class>/<key>.dark.png           reference image, dark scheme
```

Helpers: `cachePaths(workspaceRoot, cacheDir, project)` and `captureBase(outDir, className, key)` (`jobs.ts`).

## Keys

| key                         | meaning                                                          |
| --------------------------- | ---------------------------------------------------------------- |
| `<v>`                       | variant `v`, no state                                            |
| `<v>-s<i>`                  | variant `v` in showcase state `i`                                |
| `<v>-open`                  | variant `v` with the configured surface opened (`states` gets a trailing `open`) |
| `<v>@<viewport>`            | screen level (variant `v`) rendered at reference viewport        |
| `<v>@<viewport>:<label>`    | a level the reader acted on (`act`), or an overlay with a `label` |
| `<v>@<viewport>:<NextClass>`| a layout whose drawing depends on what its outlet holds          |

Captures that are `compose <set>: ...` variants of the kit use the plain `<v>` key.

## `index.json` (`CaptureIndex`)

```jsonc
{
  "project": "ui", "packageName": "@x/ui", "root": "libs/ui",
  "capturedAt": "2026-01-15T10:00:00.000Z",
  "entries": [{
    "className": "ButtonComponent", "title": "Button", "kind": "component" /* | "directive" */,
    "selector": "ui-button, [uiButton]",          // null for a class without selector
    "source": "libs/ui/src/lib/button/button.component.ts",   // relative to the workspace root
    "sections": ["lib"],                           // see sectionPath()
    "description": "",
    "parts": [{ "className": "...", "selector": "..." }],
    "states": ["hover", "open"],                  // showcase states, then the opened surface as "open"
    "variants": [{ "index": 0, "name": "Primary", "description": null,
                   "template": "<ui-button [label]=\"'Save'\"></ui-button>", "inputs": { "label": "Save" } }],
    "captures": [{ "key": "0-s1", "variant": 0, "state": 1, "width": 160, "height": 48,
                   "overlay": true, "outlets": [{ "x": 0, "y": 40, "width": 800, "height": 560, "scroll": true }] }]
  }]
}
```

A showcase variant with `edgeCase: true` (an extreme: long text, many items, empty) carries `"edgeCase": true` in its
`variants` entry (read from the `@Showcase` of the source); the build draws it, like a variant whose name starts with
`edge`, on the Edge Cases page.

A capture record carries one of: `width`/`height` (stored), `excluded: "<reason>"` (the showcase set
`data-prism-excluded`), `empty: true` (nothing drawn) or `error: "<first line>"`. Screen captures add `viewport`, `box`
(the box the level was drawn in), `outletFor` and, for overlays, `overlayOver` (the route). Captures are sorted by
variant, then state (no state first). Classes the project's source does not declare (another library merged into the
shared prism host) are not listed.

A run limited with `only` keeps the previous captures of the classes it did not capture again (`mergePreviousIndex`).

## `references.json` (`ReferencesIndex`)

While it renders, the capture listens to every page (`recordReferences`, `references.ts`) and writes what the `references`
check of verify reads (docs/verify.md): per capture, keyed `<project>/<Class>/<key>`, the requests that failed or answered
with a status of 400 and up or the wrong MIME type for their extension (a `.mjs` served as `text/html` by the SPA
fallback), the console errors and warnings, and the uncaught exceptions. A capture without any of them has no entry. A run
limited with `only` keeps the entries of the classes it did not capture again (`mergeReferences`).

```jsonc
{ "captures": [{ "key": "lib/BtnComponent/0",
                 "requests": [{ "url": "http://127.0.0.1:4200/chunk.mjs", "status": 200, "contentType": "text/html" }],
                 "console": [{ "type": "error", "text": "Failed to load resource" }],
                 "pageErrors": ["TypeError: x is undefined"] }] }
```

## `<Class>/<key>.json` (`CaptureFile`)

```jsonc
{
  "tree": { "width": 160, "height": 48, "children": [ /* layers of serialize-dom.js, see below */ ] },
  "dark": { "<fcId>": { /* __fcColors(): fill?, stroke?, text?, svg? in the dark scheme */ } },
  "decl": { "<fcId>": { "background-color": "var(--mat-sys-primary)", "color": "...", "svg": [...], "platformFont": "Roboto" } }
}
```

Layers have `type` (`frame`, `text`, `image`, `svg`, ...), `fcId`, `name`, box (`x`, `y`, `width`, `height` relative to the
parent) and, by type, fill/border/radius/layout/text properties. Images carry `src` and, once stored, `file`
(`images/<file>`). Kit compose marks add `composeRoot`, `slot`, `bool`, `grow`, `flow`, and `prop` on texts.

## `screens.json` (`ScreensOutput`)

```jsonc
{ "screens": [
  { "route": "/home", "group": "pages", "viewport": "1440",
    "levels": [{ "class": "ShellComponent", "key": "0@1440" }, { "class": "HomePage", "key": "0@1440" }] },
  { "route": "/home + Menu", "group": "overlays", "viewport": "1440", "levels": [ ... ],
    "overlay": { "class": "MenuPanel", "key": "0@1440:menu", "x": 0, "y": 64 } }
] }
```

`levels` lists the capture of every level, root layout first; `overlay` is the capture of the overlay and its offset on the
screen. The `tmp@<viewport>` scratch captures are deleted after the run.

## `tokens.<project>.json` (`TokensFile`)

`{ "light": TokenScheme, "dark": TokenScheme }`, each what `window.__fcTokens()` returns in that colour scheme:
`colors` (`name -> {r,g,b,a}`, the resolved M3 system colours) plus the raw custom properties, type, shape and elevation
tokens (see `Theme` / `ThemeScheme` in `model/types.ts`, which `tokens/token-model.ts` consumes).

## Result of a run

`captureProject` returns `{ project, entries, captures, errors }`; `runCapture` adds `exitCode` (`2` when any error, as the
old CLI exited). A missing build is one entry in `errors` and nothing is written.

## Environment

`playwright` is loaded on demand; `FIGCRAFT_PLAYWRIGHT_PATH` points at another install of it (folder or entry file).
`typescript` is loaded on demand for the source index. Component specs (`*.component.spec.ts`) skip when Playwright or a
Chromium in `~/.cache/ms-playwright` (or `PLAYWRIGHT_BROWSERS_PATH`) is missing.
