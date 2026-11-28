# figcraft-e2e

Integration layer of `@rxap/figcraft` and `@rxap/plugin-figcraft`: proves that the packages, **as published**, work in a
correctly set up consumer. Nothing here imports the sources of the packages; everything runs against the tarballs a release
would publish, installed from a local Verdaccio into fresh workspaces outside the repository.

```sh
pnpm nx run figcraft-e2e:e2e                      # everything (build, publish, all scenarios)
pnpm nx run figcraft-e2e:e2e -- --testPathPatterns generators   # one scenario
FIGCRAFT_E2E_SKIP_PUBLISH=1 pnpm nx run figcraft-e2e:e2e        # reuse the registry of the last run (no build)
FIGCRAFT_E2E_KEEP=1 pnpm nx run figcraft-e2e:e2e                # keep the temp workspaces (the path is printed)
```

The project is tagged `e2e` and has no `test` target (the jest config is `jest.e2e.config.ts`, which the jest plugin does
not infer from), so `nx run-many -t test` and `nx affected -t test` never start it. It is not in the release group.

## Environment variables

| variable | effect |
| --- | --- |
| `FIGCRAFT_E2E_SKIP_PUBLISH=1` | do not build or publish; reuse the packages in `tmp/figcraft-e2e/verdaccio/storage` (needs one earlier full run). Saves about 20 s. |
| `FIGCRAFT_E2E_KEEP=1` | keep `/tmp/figcraft-e2e/run-*` (template, every scenario workspace, their `*.log` command logs) |
| `FIGCRAFT_E2E_PORT` | registry port (default 4874, so it can run next to `workspace:e2e-pm` on 4873) |
| `PLAYWRIGHT_BROWSERS_PATH` | Playwright browser cache (default `~/.cache/ms-playwright`); the plugin falls back to the newest cached Chromium whatever the pinned playwright expects |

## What `global-setup` does

1. computes the publish closure: `@rxap/figcraft`, `@rxap/plugin-figcraft` and every `@rxap/*` workspace package they reach through
   `dependencies`/`peerDependencies` (npm name to Nx project through `project.json`; currently `utilities`, `node-utilities`,
   `workspace-utilities`)
2. starts Verdaccio with a generated config (storage `tmp/figcraft-e2e/verdaccio`); `@rxap/**` is **never proxied** to npmjs, so a
   workspace dependency missing from the closure is a 404 in the install, everything else comes from npmjs
3. `nx run-many -t build --configuration=production` of the closure, the dist transforms of the release
   (`tools/scripts/dist-transforms.mjs`), every package republished as `<version>.e2e.<runId>` with `npm publish --tag e2e`
4. creates the template workspace once: `create-nx-workspace --pm npm --preset apps --workspaces=false` (at this repository's Nx version),
   `@rxap/plugin-figcraft@e2e`, `@rxap/figcraft@e2e` and `playwright` at the version the `init` generator pins, a baseline git commit
5. probes the capabilities (see below); `global-teardown` stops Verdaccio and removes the run directory

Supply chain: the consumer installs the Nx version of this repository (not the newest), and every third-party dependency of the
closure that this repository pins in its `package.json` is pinned the same way through npm `overrides` (a range such as
`xml2js ^0.6.2` would resolve to the newest release). Each run has its own npm cache.

`createWorkspace(name)` copies the template (node_modules included, a few seconds), so every scenario starts from a fresh workspace; the
Nx cache of a scenario lives in its own `.nx`. `createPlainProject(name)` makes a directory without Nx for the CLI scenario.
`Workspace` has `nx(...)`, `figcraft([...])`, `git`, `commit`, `dirty`, `write`/`json` helpers; every command is logged to
`<scenario>/<name>.log`.

## Scenarios

| spec | proves |
| --- | --- |
| `generators` | `init` (target defaults, LFS rule in `.gitattributes`, cache ignore, devDependencies), `init-library` for two libraries (explicit targets in `project.json`, `figcraft.json`, merged defaults), `init-application` (config, screens from the router, profile, `syncGenerators`), `sync-screens` as an Nx sync generator (`nx sync:check` fails for a new route, `nx sync` fixes it, a vanished route is marked `removed`), `screen`, `link`, `record-finding`, `update-library` (folder source with a fake kit and composition, version recorded, downgrade refused, kit-gap report); idempotency (second run, `git status` clean) |
| `library-chain` | `nx run ui-forms:figcraft-build` builds `ui-core` first (task graph through `--graph`, order from the output), writes `.figcraft` files with the page and component set, is a cache hit the second time, a changed dependent invalidates only itself, a changed dependency invalidates itself |
| `verify-changes` | `figcraft-verify` writes its report, `figcraft-changes` exits 0 after the build; a designer edit of a generated fill (the `.figcraft` unzipped, changed, zipped) gives `figcraft-changes` non-zero and a listing, `figcraft-build` aborts and leaves the file alone, `--keepDesignChanges` succeeds and keeps the change |
| `standalone-cli` | in a plain directory without Nx: `figcraft --help` (0), unknown command / option / missing or invalid config (1), `capture`, `build`, `verify`, `changes` with `--root . --config figcraft/figcraft.json` from the installed package, exit 2 on open design changes, `--keep-design-changes` |
| `application` | `init-application` on a fixture app, the task graph builds its libraries first, `figcraft-build` / `figcraft-verify` / `figcraft-changes` of the application. The build part runs when the published `ApplicationMode` is implemented (capability `applicationMode`); otherwise it is registered as `it.todo` |

Fixtures are generated by `src/support/fixtures.ts`: no Angular install. A library is a `project.json` with a `prism-build` target that
copies a hand-written static page speaking the ng-prism protocol (`window.__PRISM_MANIFEST__`, `.demo-wrap[data-prism-rendered]`) to
`dist/prism/<name>`, plus TypeScript files with `@Component` and `@Showcase` that the capture's source index finds. The kit every design
links is the real `packages/angular/angular-components.figcraft`, copied to `design/angular-components.figcraft`.

## Skips

A scenario part registers as skipped, with a `[figcraft-e2e] SKIP ...` warning, when a capability is missing:
`playwright` (npm install failed), `chromium` (no `chromium-<build>` in the Playwright cache), `figcraftCli` (`figcraft-cli` not on the PATH),
`zip` (zip/unzip), `kit` (the kit file), `applicationMode`. The generator scenarios and the CLI usage tests need none of them.

## Known bugs

There are none registered. A bug found by a scenario is first written as `it.failing` with a name starting `TODO(bug-N): ...` (it passes while the bug exists and fails when the bug is fixed; then turn it into a plain `it` and delete the workaround noted in `src/support/design.ts`). The earlier ones (cache inputs, declared output, `overrides.json` handling, a stable `project.json`) are fixed and their tests are plain tests.

## Runtime

About 2 minutes for the full suite on a 32 core machine: setup 35 s (build and publish 20 s, template 15 s), the scenarios 10 to 30 s each.
