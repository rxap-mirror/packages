# verify and design changes

`runVerify` checks a generated design file (`.figcraft`) against the code and the capture cache. Everything the checks
produce is data (`VerifyResult`): nothing exits the process, the caller exits with `exitCode(result)`.

```ts
const { result, exitCode, reports } = await runVerify({
  file: 'apps/viewer/src/app.figcraft',
  outDir: 'tmp/figcraft-cache/verify',
  cacheDir: 'tmp/figcraft-cache',
  projects, // { name, packageName, classes: selectorClasses(...) }[]
  overrides, // overrides.json
  kitName: 'angular-components',
});
process.exitCode = exitCode;
```

## Checks

| Check        | What it finds                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| `coverage`   | a class with a showcase but no component set, nothing captured, the set on the wrong page (build-report tiers), the set not named after the selector, a captured variant missing, a capture error. Classes without a showcase (or on the `skip` list of overrides.json) are listed as `uncovered`, variants that render nothing (`empty: true` in index.json, the same ones the build lists as `emptyCaptures` in build-report.json) or that the showcase excludes as `empty`, each by `<package> <Class> <capture key>: <why>` - also when the class has no component set because every variant is empty. |
| `visual`     | every variant rendered by FigCraft (Light and Dark mode of the kit's `mat-sys`) against the browser's PNG: share of differing pixels above `maxDiff`, hot spots, a size difference over 2 px. |
| `layout`     | siblings that overlap (sections and sets on a page - the page "Library components" like any other -, sets in a section, variants in a set), a child that sticks out of its section or set, an overlay larger than its screen frame. |
| `prototype`  | on the `Screens` page: a click that is not on a button or link, a `stay` without an `outside:`/`same:` reason (leads nowhere), a reachable button, link, `mat-form-field`, `mat-select`, `mat-expansion-panel-header` or `summary` without a click. Hidden and disabled controls and the inside of a form field are skipped; an overlay screen only needs the overlay's controls; a screen with an `afterDelay` needs none. |
| `tiers`      | dependencies across files point downward (`application` > `library` > `kit`): no library links an application, a kit links nothing above it, applications do not link each other, libraries link each other without a cycle. Input: `designDocs` (`{ name, mode, links }[]`). |
| `references` | what the capture recorded per variant: assets that were not found (status 400+ or a failed request), assets served with the wrong MIME type (a `.mjs` answered as `text/html`), console errors and uncaught exceptions. |

`checks` selects a subset (default all), `modes` the colour schemes (`light`, `dark`).

### The references input

The capture writes `<cacheDir>/<project>/references.json`; a project without the file has nothing to check:

```json
{
  "captures": [
    {
      "key": "lib/BtnComponent/0",
      "requests": [{ "url": "http://localhost/chunk.mjs", "status": 200, "contentType": "text/html" }],
      "console": [{ "type": "error", "text": "Failed to load resource" }],
      "pageErrors": ["TypeError: x is undefined"]
    }
  ]
}
```

`ignoreConsole` (substrings or patterns) drops known noise.

## Visual comparison

Both images (the export of the variant, the capture's PNG) are flattened on the mode's surface colour
(`tokens.<project>.json` `<mode>.colors.surface`, or the `surface` option) and cropped to the common area.

- A pixel differs when its YIQ colour distance exceeds pixelmatch's 0.15 threshold and no pixel of the other image
  within one pixel matches it (glyph positioning differs a pixel between Chrome and FigCraft). The share of differing
  pixels must stay below `maxDiff` (and the count above `minPixels`).
- **Hot spots**: an edge is a luminance step over `edge` (0..255) to the neighbours. An edge with none within a pixel
  in the other image means a part moved, grew or is missing. A tile of `tile` x `tile` px is hot when `tileShare` of
  its pixels are such an edge; neighbouring hot tiles join into a region; a region of `minTiles` tiles or more is a
  finding, wherever the share of the whole image stands.
- An overlay variant is compared on its panel only (the capture's tree children but the `cdk-overlay-backdrop`).
- A diff image is written next to the export (`<key>.diff.png`: differing pixels red, unmatched edges magenta, the
  five worst regions outlined blue).

Thresholds: `figcraft.json` `thresholds`, overridden by `overrides.json` `defaults`, overridden per class
(`maxDiff`, `minPixels`, `minTiles`).

The PNG decoding and the diff are pure Node (`decodePng`, `diffRasters` on RGBA buffers): no browser is needed.
`pngjs` is not a dependency; `png.ts` inflates and unfilters 8-bit RGB/RGBA itself.

## Accepting known differences

`overrides.json` `accept` lists differences the hot-spot check reports but does not count (they stay in
`report.json` under `visual[].accepted`, with category and reason):

```json
{ "key": "UploadComponent/", "region": { "x": 0, "y": 0, "width": 200, "height": 60 }, "category": "override", "why": "..." }
```

`key` is a regular expression on `<variant key> (<mode>)` (`lib/UploadComponent/0 (light)`); with a `region` the hot
spot must intersect it. Categories:

| Category    | Meaning                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------- |
| `override`  | the app restyles the kit component on purpose (Tailwind utilities, `!important`)            |
| `kit-gap`   | the kit lacks the feature; `set` names the kit set the gap is in                            |
| `rendering` | a difference of the renderers (a frozen animation, glyph positioning)                       |
| `fixture`   | the capture's fixture data differs from what the design draws                               |

## Report

`report.json` is the `VerifyResult`:

```ts
{ file, counts: { classes, sets, variants }, findings: { check, item, message }[],
  uncovered: { project, className, kind, selector, source, reason }[], empty: string[],
  visual: { key, mode, ratio, sizeDelta, max, spots?, accepted? }[] }
```

`report.md` has the same content for people: a table of findings per check, the median and the 20 worst variants,
the findings, the variants that render nothing, the classes without a showcase, the accepted differences.

## Exit codes

`exitCode(result)`: `0` clean, `2` findings. `1` is for errors (an exception from `runVerify`: a missing document,
a failing `figcraft-cli`).

## The export step

`runVerify` renders the variants with `figcraft-cli` (`FigcraftCli` of `io/figcraft-cli`, injectable): per mode a
script of `page.select` + `library.setVariableMode` for every page not named `-...`, then one `command.batch` of
`file.export` (`png`, `includeBoundingBox`). The script is also kept as `<outDir>/export-<mode>.json`.

## Design changes: the `fcGenerated` marker

A designer edits a generated file in the design tool; the next build would silently overwrite it. To tell the two
apart the build stamps every generated layer with plugin data, after it has built the layer:

- `fcGenerated`: a stable hash (16 hex characters) over the layer's generated properties: `type`, `name`, text
  `characters` and `style`, `width`, `height`, `transform`, `fills`, `strokes`, `stroke`, `effects`, `corners`,
  `layout`, `child_layout`, `constraints`, `opacity`, `visible`, `clip`, ... (`GENERATED_KEYS`).
  Not part of it (`EXCLUDED_KEYS`): `plugin_data`, ids and the tree (`id`, `parent`, `children`), `interactions` and the
  prototype wiring, `prismKey`, everything an instance inherits (`component`, `source`, `overrides`, `props`), variable
  and style bindings (ids), annotations. Key order does not matter, numbers are rounded to a thousandth.
- `fcGeneratedProps`: a compact JSON snapshot of the hashed properties, so a change can be reported property by
  property with its old value. Values over 512 characters are stored as `{ "$h": <hash> }` (the change is found, the
  old value is not shown); a snapshot over 4096 characters is not stored (the change is then reported once for the
  layer, property `*`).

Instances and layers inside an instance (`source`) are never marked: they inherit the plugin data of their main
component, a mark on them would be the main component's.

```ts
markGenerated(doc.nodes); // or markGeneratedFile('app.figcraft')
const changes = detectChanges(doc); // { nodeId, name, page, property, oldValue?, newValue, prismKey?, source? }[]
changesExitCode(changes); // 0 clean, 2 open
conflictsForBuild(prevDoc, { keepDesignChanges }); // what a rebuild would overwrite
assertNoConflicts(prevDoc); // throws DesignChangesError with the list
```

The build (`buildProject`) does both ends: `markGeneratedLayers` is its last post processor (before `keepIds`, so the hashes
survive the renumbering), and before building it runs `assertNoConflicts` on the previous file unless `keepDesignChanges`
is set, in which case the edits are set again on the new file after `keepIds` (docs/build.md, "Pipeline").

`prismKey` is the nearest `prismKey` up the tree (the variant, else the component set), `source` the plugin data
`fcSource` up the tree or `sourceOf(prismKey)`.

### Deleted and added layers: the children manifest

The hash only knows the layers that are still there. Next to it the build stamps every generated layer that has a child
list, and every generated page, with `plugin_data.fcChildren`: the list of its children at build time, in order, a JSON
array of `"<hash>:<type>:<name>"` strings (`src/lib/changes/manifest.ts`).

- `hash` is 8 characters: the first 8 of the child's `fcGenerated` (an edit does not change the marker, a rebuild does), or
  for a layer that is never marked (an instance) `~` and 7 characters of a hash over its type and name.
- `name` is cut to 32 characters. A list over 8192 characters keeps names of 8 characters, then none; when even the
  hashes do not fit nothing is stored and that container is not checked. A file built before the manifest existed has
  none: nothing is reported for it until it is rebuilt.

`detectChanges` compares the children of every such layer with its manifest as a multiset of hashes:

| `property` | meaning | `nodeId` / `name` / `parent` |
| --- | --- | --- |
| `deleted` | a manifest entry has no child any more: a designer deleted the generated layer (or moved it out of its container) | the container / the deleted layer's name / the container; `oldValue` is the entry `{hash, type, name}` |
| `added` | a child is not in the manifest: drawn by hand into a generated container, or a copy of a generated layer | the new layer / its name / the container; `newValue` is its type |

`page`, `prismKey` and `source` name the owner as for any other change; `isStructural(change)` tells the two kinds from a
changed property. A generated page has a manifest too, but only `deleted` is reported for it: what a designer draws
directly on a generated page is not a conflict.
Limits: a renamed instance is a `deleted` plus an `added` one; a generated layer dragged into another container is
`deleted` from the first (and not `added` to the second, it still has its marker).

`conflictsForBuild` / `assertNoConflicts` include both, so a rebuild refuses to destroy them. With `keepDesignChanges`
the build (`keepIds`) re-applies them: an `added` layer, with its subtree, is put under the rebuilt container that has the
id the old one had (the id is kept through the `prismKey` / name matching), at its old position, and no generated layer
takes its id; a `deleted` layer is removed from the rebuilt container again (found by its marker, else the one child of that
type and name). What cannot be re-applied is `dropped` in `BuildResult.designChanges` (and warned about): the container
or the layer is not in the rebuilt file, or another layer still refers to the layer that would be removed (an instance of a
deleted component). Both stay design changes afterwards, as the manifest is the generated one.
