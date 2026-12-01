# Get started with @rxap/figcraft

This page uses the CLI (no Nx). In an Nx workspace use [`@rxap/plugin-figcraft`](../plugin/figcraft/GETSTARTED.md), which runs the same core.

## 1. Prerequisites

| need | why | check |
| --- | --- | --- |
| Node.js 22+ | runtime | `node -v` |
| an ng-prism static build of the project | the capture renders it | the folder is `figcraft.json#prismOutputPath` |
| `playwright` and a Chromium | the capture | see below |
| `figcraft-cli` on the `PATH` | the headless FigCraft: build and verify run their scripts through it | `figcraft-cli --help` |
| `zip` and `unzip` | `.figcraft` files are zip archives; keepIds, changes and verify unpack and repack them | `zip -v && unzip -v` |
| the fonts of the app | FigCraft lays text out with an installed family; a missing one is replaced (listed in `build-report.json` as a font fallback) and text may wrap differently | `fc-list` |
| hinting `none` (default) | headless Chromium hints glyphs fully by default, which rounds every advance and breaks text onto other lines than in FigCraft; the capture starts Chromium with `--font-render-hinting=none` | `figcraft.json#hinting` |

Playwright and the browser (pin the version, do not install the newest release; see the supply-chain rule of the repository):

```sh
pnpm add -D playwright@1.65.1
pnpm exec playwright install chromium
```

`playwright` is loaded on demand. `FIGCRAFT_PLAYWRIGHT_PATH` points at another install of it (folder or entry file). If the pinned Playwright expects a Chromium build that is not installed, the capture falls back to the newest `chromium-<build>` in `~/.cache/ms-playwright` (or `PLAYWRIGHT_BROWSERS_PATH`).

`.figcraft` files are binary: keep them in Git LFS (`*.figcraft filter=lfs diff=lfs merge=lfs -text` in `.gitattributes`). The cache (`tmp/figcraft-cache` by default) does not belong in Git.

## 2. Configure a project

Create `figcraft/figcraft.json` next to the project's `package.json`:

```json
{
  "version": 1,
  "mode": "library",
  "adapter": "material",
  "docName": "my-lib",
  "designFile": "libs/my-lib/src/my-lib.figcraft",
  "pageName": "@scope/my-lib",
  "kit": "design/angular-components.figcraft",
  "composition": "design/angular-components.composition.json",
  "prismOutputPath": "dist/prism/my-lib"
}
```

`mode`, `docName` and `designFile` are required (kit mode also needs `compose`). Unknown keys are an error. Every field: [GUIDES.md](GUIDES.md#reference-figcraftjson).

Optional but usual: `figcraft/overrides.json` (`{ "defaults": {}, "classes": {}, "accept": [] }`). Applications add `screens.json` and `prototype.json`.

## 3. Run it

```sh
figcraft capture --root . --config libs/my-lib/figcraft/figcraft.json --project my-lib
figcraft build   --root . --config libs/my-lib/figcraft/figcraft.json --project my-lib
figcraft verify  --root . --config libs/my-lib/figcraft/figcraft.json --project my-lib
figcraft changes --root . --config libs/my-lib/figcraft/figcraft.json --project my-lib
```

- `--root` is the workspace root; `figcraft.json` paths (`designFile`, `cacheDir`, `kit`, `prismOutputPath`) are relative to it. `--config` is relative to it as well.
- `--project` names the cache folder (`<cacheDir>/<project>`) and the prism keys. Without it the name of the root folder is used.
- `capture` writes `<cacheDir>/<project>/` and fails with exit 2 when the styleguide build is missing or a capture has an error.
- `build` writes `designFile`. It refuses to overwrite designer edits of the previous file (exit 2, a list of the edits); see [the two-way workflow](GUIDES.md#two-way-workflow-code-and-design).
- `verify` prints `N finding(s); report: <path>` and exits 2 when there are findings. Reports: `<cacheDir>/verify/report.md` and `report.json`.

Exit codes: `0` success, `1` usage or configuration error, `2` findings or errors. Full CLI reference: [README.md](README.md#cli).

## 4. Expected run times

Measured on this repository (32 core machine, 30 libraries with a styleguide, shared design file):

| step | time |
| --- | --- |
| all 30 `prism-build` plus `figcraft-capture`, no cache | about 11 min |
| `figcraft-build` (everything captured) | about 4 s |
| `figcraft-verify` | about 4 s |
| the e2e suite (`figcraft-e2e`) | about 2 min |

The capture and the styleguide builds are the cost; build and verify read the cache. `--only A,B` re-captures only the named classes and keeps the rest of the cache. A single `figcraft-cli` call is killed after 10 minutes (the error names the script); every run prints its duration.

## 5. Next

- [GUIDES.md](GUIDES.md): the configuration and the project files in detail, the code-design workflow, troubleshooting
- [docs/build.md](docs/build.md), [docs/verify.md](docs/verify.md)
