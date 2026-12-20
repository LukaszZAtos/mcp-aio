# R405 — Regenerated localized screenshots and screenshot gate

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `da113cb4` after `git pull --rebase origin main`. During the
round remote `main` advanced to `32817988` (including console UI changes), so
`git pull --rebase --autostash origin main` was run again and all screenshots
and checks were rerun on `32817988`. Before commit remote `main` advanced
again through `f7a16410` and `90385c10` to `d0d0a001` without console UI
changes, so the tree was rebased onto `d0d0a001`, the security report was
refreshed, and the gates and tests were rerun; another
`git pull --rebase origin main` runs before the final proof push. Version
stays **0.1.75**
(no bump, publish, tag or force push). The
**102,400 B** page/Javascript limit, deploy workflow, `Site version` workflow,
release keys, console UI, RAG code and auto-update code were not changed.

## Regenerated screenshots and manifest

The six localized hero captures (one per page language) were regenerated from
the current live local console by `scripts/capture-hero.mjs`. The script:

- builds the current console client (`npm run build:client` from `console/`)
  and starts `console/server.ts` in demo mode on a free loopback port;
- drives `?lang=<lang>&view=overview` in Chromium for `en, pl, de, es, fr, uk`
  at **1440x900, deviceScaleFactor 2** (2880x1800 PNG), selects the default
  `phosphor` theme, and reads the language catalogues from
  `console/src/lib/locales/<lang>.ts`;
- validates the rendered DOM in each language: `html lang`, overview
  navigation label, heading, table headers, tools/groups counts from
  `/api/overview` against `src/facts.ts`, the `phosphor` theme, and the
  absence of Polish diacritics outside Polish;
- rejects identical captures (all six SHA-256 values are distinct) and refuses
  uncommitted console UI changes so the recorded commit identifies the UI in
  the pixels;
- writes `public/images/hero/console-overview-<lang>.png` (predictable path)
  and `src/hero.generated.json`.

The old hero files were captured at 14:23 UTC before the latest console UI
commit `32817988` (16:20 UTC), so they were stale. The new shots come from
`328179888c7d15d6d5194e25a70a9a7493038d01`, which is after that UI change.
The manifest now records top-level `commit` and `consoleUiCommit`, and every
shot carries `lang`, `file`, `path`, `route`, `viewport`, `theme`, `commit`,
`sha256`, `bytes`, `width` and `height`.

| Language | Route | Viewport | Theme | Path | SHA-256 | Commit | Bytes |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| en | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-en.png` | `aaa88a7f998ec697532319940219146251509fb0e0774a7e1080a50892e4802f` | `328179888c7d` | 827,515 |
| pl | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-pl.png` | `b49bf77407bcc7c440d7630b568150d021e1c12228e3dc04b315e343c29a0b4b` | `328179888c7d` | 845,242 |
| de | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-de.png` | `0c27eadf6d212e24001fac00dbbead0e7014523ae7658f158a38bc7db79b9772` | `328179888c7d` | 858,314 |
| es | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-es.png` | `fda0ea628fd9b9ca5af77e6de2f5abb65fb311bc0d1f2c1a510fffa94d7b13d1` | `328179888c7d` | 851,990 |
| fr | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-fr.png` | `ae2e654f69175ad5d00082c7b5aadb8265a66d53d90086b737428418559dd232` | `328179888c7d` | 857,518 |
| uk | overview | 1440x900 @2 | phosphor | `public/images/hero/console-overview-uk.png` | `e55b69df60b4b768dd39688d3d6389ddb8b855b563dbd86a387f908d3f37a1d8` | `328179888c7d` | 808,127 |

Capture counts per language: **en 1, pl 1, de 1, es 1, fr 1, uk 1** (6 total).
No hand-made or reused image is used; every language has its own capture and
its own SHA-256.

## Screenshot gate

New `scripts/check-screenshots.mjs --check` runs in the root `npm run build`
chain (before `vite build`) and as the `site-screenshots` artifact in
`console/scripts/verify-generated.mts` (no new workflow). It fails with the
exact reason when:

1. a shot's manifest language does not match the page language from
   `src/content.ts` (`SHOT_LANGS` and `console-overview-<lang>.png`);
2. the manifest SHA-256 does not match the bytes of the file on disk;
3. the shot's recorded commit is older than the last commit touching the
   console UI it depicts (`console/src` excluding the `server/` API handlers,
   or `console/index.html`), or is not a    real commit in this repository (in a shallow checkout such as CI's default
   depth-1 clone, the gate first runs `git fetch --unshallow --filter=blob:none`
   so commit and UI history are available);
4. required fields are missing or wrong: route `overview`, viewport
   1440x900 @2, theme `phosphor`, predictable path, one shot per page
   language, no duplicate language/file/hash.

Pass output:

```text
$ node scripts/check-screenshots.mjs --check
check-screenshots: PASS — 6 localized screenshots match page languages, disk SHA-256 hashes and console UI history (shots from 328179888c7d; last console UI change 32817988 Preserve the preferred locale and use active API language during catalog outages)
```

Negative test — manifest entry pointed at the wrong language:

```text
$ node scripts/check-screenshots.mjs --check --manifest <wrong-language.json>
check-screenshots: 2 screenshot problem(s)
  screenshot console-overview-en.png: manifest language "de" does not match page language "en"
  screenshot console-overview-en.png: file is console-overview-en.png, expected console-overview-de.png for manifest language de
check-screenshots: FAIL — screenshots do not match page languages, disk hashes or console UI history
exit 1
```

Other negative checks from the same gate:

```text
$ node scripts/check-screenshots.mjs --check --manifest <wrong-hash.json>
check-screenshots: 1 screenshot problem(s)
  screenshot console-overview-en.png: file hash does not match the file on disk (manifest 0000000000000000000000000000000000000000000000000000000000000000, disk aaa88a7f998ec697532319940219146251509fb0e0774a7e1080a50892e4802f)
check-screenshots: FAIL — screenshots do not match page languages, disk hashes or console UI history
exit 1

$ node scripts/check-screenshots.mjs --check --manifest <older-commit.json>
check-screenshots: 1 screenshot problem(s)
  screenshot console-overview-en.png: commit a1e9bdd0564c is older than the last console UI change 32817988 (Preserve the preferred locale and use active API language during catalog outages)
check-screenshots: FAIL — screenshots do not match page languages, disk hashes or console UI history
exit 1
```

The gate's own negative test is in the existing
`console/tests/site-gallery-data.test.ts` suite: it clones the manifest, points
the `en` entry at `de`, runs the gate with `--manifest` and asserts exit 1 and
the exact message `manifest language "de" does not match page language "en"`.
The same suite also checks the wrong-hash and older-commit failures and the
new per-shot fields (route, viewport, theme, path, commit). Suite count stays
**88**; `check-images.mjs` still validates all six hero sources, responsive
outputs and the gallery.

`cd console && npm run verify:generated` now reports **11/11 artifacts fresh**,
including:

```text
fresh  site-screenshots  src/hero.generated.json, public/images/hero/console-overview-<lang>.png
       check: node scripts/check-screenshots.mjs --check (0.2s, exit 0)
       fix:   node scripts/capture-hero.mjs
PASS verify:generated: 11/11 artifacts fresh (3.0s)
```

## Hermes Agent block in all six languages

The Hermes Agent install block is present in all six rendered pages. The real
page was loaded in Chromium for `en, pl, de, es, fr, uk` and all three Hermes
places rendered:

- `#start [data-start-host="hermes-agent"]`: YAML config block and CLI block
  (`hermes-config`, `hermes-cli`);
- `#start [data-zero-config-block="hermes"]`: zero-config Hermes commands;
- `#connect #host-tab-hermes-agent` / `#host-panel-hermes-agent`: Connect
  host tab and CLI/YAML panel after opening the Hermes tab.

The command text is shared, not translated, and is byte-identical in all six
languages:

```sh
hermes mcp add mcp-aio --url https://mcp.zielu.uk/mcp?profile=gateway
hermes mcp test mcp-aio
hermes mcp list
hermes mcp configure mcp-aio
```

The YAML block is also identical in all six languages:

```yaml
mcp_servers:
  mcp-aio:
    url: "https://mcp.zielu.uk/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

Only the prose around the commands is translated. The six Connect notes are
distinct, non-empty and in the page language; non-Polish pages contain no
Polish diacritics. The Chromium run reported `commandsIdentical: true`,
`markersPresent: true` (all four commands present in every language) and
`notesDistinct: 6`. `console/tests/site-start-data.test.ts` passes in all six
languages with the Hermes YAML + CLI blocks and no raw token. No block was
missing, so no copy was added.

The documented command was run once against the packed local server tarball.
The public npm name is not published yet, so the command uses the packed local
tarball in place of the registry name, from an empty temporary directory:

```text
$ cd agent-env-mcp-server && npm pack --silent --pack-destination /tmp/r405-hermes-tarball-cVO0rA
agent-env-mcp-server-0.2.0.tgz
$ cd /tmp/r405-hermes-tarball-cVO0rA/empty
$ npx --yes "file:/tmp/r405-hermes-tarball-cVO0rA/agent-env-mcp-server-0.2.0.tgz" config hermes --oauth --auth token
# Default profile: gateway. To widen explicitly: change --profile gateway to --profile coding (40-tool coding profile) or --profile full (all tools). OAuth is the default; a token is only needed as an environment reference.
mcp_servers:
  mcp-aio:
    url: "https://mcp.zielu.uk/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
exit 0
```

The YAML lines match the site's Hermes config block exactly; the command is
the documented `config hermes` path from `console/docs/hosts/hermes.md` (and
`npx agent-env-mcp-server config hermes` before the npm release). A second
check with `npx --yes "file:/tmp/r405-hermes-tarball-cVO0rA/agent-env-mcp-server-0.2.0.tgz"
setup --host hermes --config /tmp/r405-hermes-tarball-cVO0rA/hermes-config.yaml --json`
also exited 0, returned `"method": "yaml"`, `"mode": "dry-run"`, `"wrote": false`
and the OAuth snippet with `auth: oauth` (the default); its notes document the
interactive alternative `hermes mcp add mcp-aio --url ... --auth oauth` plus
`hermes mcp login mcp-aio`. The Hermes Agent CLI itself is not installed in
this VM (`which hermes` has no answer); the site's four `hermes mcp` commands
were checked against `console/docs/hosts/hermes.md` and the rendered six
language pages, and the packed tarball command above confirmed the generated
Hermes configuration matches the site block.

## Chromium QA at 375 px and axe

Real Chromium (`chromium_headless_shell` 1194) against the built preview
(`vite preview` on port 4210) for the root page `/`. **12 cases**: 6 languages
(`en`, `pl`, `de`, `es`, `fr`, `uk`) x 2 colour schemes (dark, light) at
**375x667**. All 12 pass.

| Language | Cases | Doc overflow | Visible elements outside viewport | Axe violations | Console errors | Page errors | Hero image language/loaded |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| en | 2 | 0 | 0 | 0 | 0 | 0 | en / true |
| pl | 2 | 0 | 0 | 0 | 0 | 0 | pl / true |
| de | 2 | 0 | 0 | 0 | 0 | 0 | de / true |
| es | 2 | 0 | 0 | 0 | 0 | 0 | es / true |
| fr | 2 | 0 | 0 | 0 | 0 | 0 | fr / true |
| uk | 2 | 0 | 0 | 0 | 0 | 0 | uk / true |

- **Axe:** `axe-core` full-document scan after all lazy sections loaded, no
  rules filtered: **0 violations across 12 scans**.
- **Overflow:** `document.documentElement.scrollWidth - window.innerWidth` is
  **0** in every case; **0** visible elements outside the 375 px viewport
  (screen-reader-only clipped elements excluded).
- **Console errors:** 0 console errors and 0 page errors in all 12 cases.
- **Hero:** all six pages load and display the matching language capture
  (`/images/resp/console-overview-<lang>-1280.webp` or its responsive set) and
  the `img` has non-zero natural width. Each rendered page's `html lang`
  matches the language used for its shot.

## Page budget after the change

`node scripts/initial-closure.mjs` after the final build:

| Measure | Before (R401 baseline on main) | After R405 | Limit |
| --- | ---: | ---: | ---: |
| Initial entry chunk | `index-CHuTJVxJ.js` | `index-yBAEGg6V.js` | — |
| Initial JS gzip level 9 | 90,086 B | **90,089 B** | **102,400 B** |
| Headroom | 12,314 B | **12,311 B** | — |

`npm run build` reports `check-budget: main JS 88 kB gzip of 100 kB`,
`check-budget: EN page 100.5 kB gzip of 120 kB` and `check-budget: within
budget`. R405 adds no console UI or initial page JavaScript; the slight byte
change is the refreshed site build identity (`src/build-id.ts` =
`b24af1241aec041c`) and assets from the new hero sources.

## Local gate results

| Check | Result |
| --- | --- |
| Root `npm run build` | PASS — includes `node scripts/check-screenshots.mjs --check`, `check-images` (6 hero, 186 gallery), `check-budget: within budget`; initial JS 90,089 B gzip |
| Root `npm run typecheck` | PASS — `tsc --noEmit` |
| `cd console && npm run lint` | PASS — `tsc --noEmit` |
| `cd console && npm run typecheck` | PASS — `tsc --noEmit` |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS — `facts match: 0.1.75 with 382 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles` |
| `cd console && npm run verify:generated` | PASS — 11/11 artifacts fresh (includes `site-screenshots`) |
| `cd console && npm run security:scan` | PASS — `high=0 medium=112 files=378 packages=391 poisoningTools=382 poisoningSkills=6 ... surfacePin=match surfaceManifest=match`; report refreshed in `console/docs/proof-security/dependency-scan.md` |
| `cd console && npm run i18n:gate` | PASS — `115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths` |
| `cd console && npx tsx tests/site-gallery-data.test.ts` | PASS — gallery/hero suite with the new wrong-language, wrong-hash and stale-commit gate tests |
| `cd console && npx tsx tests/site-start-data.test.ts` | PASS — Hermes Agent YAML + CLI in all six languages |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS — 29 files, every link, anchor and number matches (run after this proof update) |
| `cd console && npm test` | PASS — exit 0, `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (full 88-suite run on the rebased base; `site-gallery-data.test.ts` and `site-start-data.test.ts` rerun on the final tree) |
| Chromium 375 px QA + axe | PASS — 12 cases, 0 axe violations, 0 overflow, 0 console errors, 0 page errors, Hermes commands identical |
| `git pull --rebase origin main` before commit | PASS — rebased onto `d0d0a001`, then the gate-fix commit `40cfbc66` rebased onto latest `main`; security report refreshed; no other chat commits reverted |

## CI

CI URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50654406536
(manual `workflow_dispatch` of `ci.yml`, head
`40cfbc66dbfc6b00b77d5e528737fbf0a3a4faa7`, run 912).

- **First dispatch:** run `50653345697` on `6a1eb545` failed in
  `Dependency and surface scan` at `verify:generated` because the fresh
  depth-1 checkout did not contain capture commit `32817988` or the console
  UI history. Fixed in `40cfbc66`: the gate now runs
  `git fetch --unshallow --filter=blob:none` in a shallow clone before reading
  commit and UI history. The harness reproduced the same depth-1 failure
  locally, then passed on a depth-1 clone with the fix (including the
  wrong-language negative case).
- **Final dispatch:** run `50654406536` has **20 CI jobs succeeded**, including
  `Dependency and surface scan` (`verify:generated` 11/11 fresh in the shallow
  checkout), `Root site`, `Operator console`, `Console widths`, `Real Chromium`,
  `Packed tarball`, `Site release sync`, `Documentation claims`,
  `MCP Registry entry`, `Identity and sweep preflight`, `Real Docker`,
  `Host install matrix`, `Agent UX evaluation`, `Context cost claims`,
  `Context cost live measurement`, `Server speed and memory`,
  `Server memory load`, `Console chunk budget`, `Console container image` and
  `Official client interoperability`.
- **Check-runs on `40cfbc66`:** 23 total — **20 success, 3 failure**
  (`Node 20`, `Node 22`, `Node 24`). The three Node checks failed in
  `agent-env-mcp-server` at `Build and run the end-to-end suite`:
  `scripts/doctor-config.test.mjs:643` expects `null` but gets
  `.devin/mcp_config.json`, a regression introduced by another chat's R403
  commit `1560b8e9` (reproduced in a clean worktree on `40cfbc66`; R405 does
  not touch `agent-env-mcp-server`).
- **Site deploy checks:** `Deploy production site` and `Page against the
  repository` remain red on `Site version` pushes because the repository has
  no Freebuff Sites deploy credential; the `Site version` workflow is not
  edited. The helper-workflow push uses the Actions token, so GitHub did not
  create a push run for `40cfbc66`; its 23 check-runs are the hand-dispatched
  `ci.yml` run above.

## Files

New: `scripts/check-screenshots.mjs`,
`console/docs/proof/r405-screenshots.md` (added with `git add -f` because
`console/docs/proof/` is ignored).

Changed: `scripts/capture-hero.mjs`, `src/hero.generated.json`,
`src/build-id.ts`, `public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png`,
`package.json`, `console/scripts/verify-generated.mts`,
`console/tests/site-gallery-data.test.ts`,
`console/docs/proof-security/dependency-scan.md` (source line count 191587 ->
191588 after rebasing on the new console sources).

Not touched: deploy workflow, `Site version` workflow, release keys, console
UI source/catalogue, RAG code, auto-update code, budget thresholds or page
budget limit (102,400 B). No version bump, publish, tag or force push.
