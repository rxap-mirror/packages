# old-parity-app

A tiny application capture (`capture/`), its sources (`app-src/`) and catalogues (`catalogs/`), and the page scripts the
viewer's `tools/figcraft/build.mjs` (angular-21-test-verification worktree of enduradocs/viewer) wrote for it
(`old-scripts/`, the kit path replaced by `%KIT%`). To record them again, build a scratch workspace with
`tools/figcraft/{build,lib,keep-ids,token-catalog,token-model,tokens,declared}.mjs` and the catalogues, `apps/viewer/src/app`
= `app-src` (`.ts.txt` renamed to `.ts`), `tmp/figcraft-cache` = `capture`, `design/angular-components.figcraft` (+ an empty composition) and a git
repository with the `origin` `https://gitlab.com/rxap/packages.git`, then run `node tools/figcraft/build.mjs --keep-scripts`
and copy `tmp/figcraft-cache/scripts/*.json`.
