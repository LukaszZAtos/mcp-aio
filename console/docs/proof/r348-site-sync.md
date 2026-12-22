# R348 — product site sync with 0.1.72 (proof)

Date: 2026-12-20. Base branch `main`; before the final commit the work is
rebased onto `1e02ecd9` (`git pull --rebase origin main`). That includes
`c13d021b` R342, `d52fd7cb`, `eb7c4441`, `73ebd1cc` R346 docs research, and
the upstream commits `06a6b7d7`, `0362d832`, `ebf6233a`, `2c90fef9`,
`5b54cfae` (task conflict checks, shared task lists, measured task-schema and
gateway cost refresh, T106/R345 concurrent Code Mode limits and log loss),
`228721ba` (R349/R350 docs) and `1e02ecd9` (host asset retention). All upstream
work is kept. Product
version stays **0.1.72**; 385 tools in 52 groups, 88 suites, 7 client
profiles. No version bump, no publish, no tag, no force push, no workflow
change, no new dependency and no new component. `Retro terminal` stays the
default console theme. Six languages: EN, DE, ES, FR, UK, PL.

## Claim audit

Every number and promise below was compared with `src/facts.ts`,
`src/content.ts`, the generated data checked by `scripts/check-facts.mjs`,
the code, and the proof or doc named in the Source column. Verdicts:
**correct** (matches the source), **stale** (did not match and is fixed),
**unsourced** (had no current source and is fixed or removed), **history**
(an old release entry kept as it was written).

| Section | Claim on the site | Source | Verdict |
| --- | --- | --- | --- |
| Hero | `v0.1.72`, 385 tools, 52 groups, 88 suites, 7 profiles, 0 seats or keys | `src/facts.ts`, `console/package.json`, `scripts/check-facts.mjs` | correct |
| Hero capture | Console overview from the local console, version 0.1.72, theme Retro terminal | `src/hero.generated.json`, `scripts/capture-hero.mjs` | correct; refreshed after R327 in 6 languages |
| Savings | Profile token costs, context savings, USD figures; 114 USD figures and 59 recomputed values | `src/cost-data.ts` from `console/docs/proof-agent-ux/tools-snapshot.json` and `tasks.json`; `console/docs/proof/r304-t84-context-cost-ci.md` | correct |
| Tools | 382 distinct tools in 52 groups; 385 group entries, where three tools also sit in a second group; 7 profiles | `src/facts.ts`, `console/agent-env-mcp-server/src/tools/env.ts`, `src/chart-data.ts`, `console/tests/self-improvement.test.ts` | correct |
| Tools | 60-query selection: top-1 81.7%, top-3 95.0%, MRR 0.880 | `console/docs/proof-agent-ux/surface.md`, `MEASURED` in `src/facts.ts` | correct |
| Tools | Compact results on eleven tools: 21,707 -> 6,283 tokens, 15,424 saved, 71.1% | `console/docs/proof-agent-ux/results.md` and `results.json`, `RESULTS` in `src/facts.ts` | correct |
| Catalog search | Search over the real 382 tool catalogue, groups and profiles | `src/catalog-data.ts` regenerated from `tools-snapshot.json` and `env.ts`; `scripts/check-facts.mjs` | correct |
| Knowledge | Old bar chart with 97 / 1,010 / 851 ms memory bench numbers had no current doc source | no current source; removed | unsourced -> fixed |
| Knowledge | Memory recall gate: 40 frozen questions, recall@1 0.675 (>= 0.65), recall@5 0.875 (>= 0.85), median 67.38 ms (<= 250 ms), p95 84.188 ms (<= 400 ms), 393 files, 5,367 chunks, 4/4 thresholds | `console/docs/proof/r339-memory-recall-gate.md`, `console/docs/proof/r332-memory-recall.md` | added from source |
| Knowledge | Loop diagram: 385 tools in 52 groups at 0.1.72; ranked lexical + memory, versioned skills, portable folders | `src/facts.ts`; `console/docs/proof/r332-memory-recall.md`; console code | correct |
| AI | Provider matrix (OpenAI, OpenAI-compatible, Anthropic, Gemini, local Ollama) and 5 keyless assist tools | `src/i18n/copy/lazy-en.ts` `ai`; server provider code and `console/docs/operator-runbook.md` | correct |
| Hosting | `app_deploy`, `pages_deploy` and signed `audit_bundle`/`audit_verify` behaviour | console tool code; `console/docs/operator-runbook.md` | correct |
| Security | AES-256-GCM secrets, redaction door, workspace wall, consent gate, hashed tokens, console on loopback | `console/docs/security.md`, `console/docs/operator-runbook.md`, console source | correct |
| Security | Hostile git repository config paths: 17 tested in temporary repos, 7 fixed, 10 already closed; all listed keys | `console/docs/proof/r336-git-hostile-config-paths.md` | missing -> added from source |
| Security | Audit bundle Ed25519 signature; header 30 / error 15 parity cases; login lockout 429 + Retry-After | `console/docs/proof/r303-t83-wire-error-parity.md`, `r304`, `r307`, console code | correct |
| Protections | Heading claimed four checks while six cards exist | `src/sections/Protections.tsx`, `PROTECTIONS` in `src/facts.ts` | stale -> fixed to "Six protections" |
| Protections | Read-only views cannot write: 8 views, one shared guard, no state change | `console/docs/proof/r302-t81-apps-readonly-guard.md`; `PROTECTIONS.views` | correct |
| Protections | Live page must match main: 16-hex build id generated from the site inputs and checked on every push | `scripts/build-id.mjs`, `scripts/check-site-build.mjs`, `src/build-id.ts` | correct |
| Protections | One error shape: 30 header + 15 error cases; 421/403/200/404, codes -32000/-32602 | `console/docs/proof/r303-t83-wire-error-parity.md`, `r304`, `r307`; `PROTECTIONS` | correct |
| Protections | Host and Origin checked before auth: missing/foreign Host 421, foreign/duplicate Origin 403 | `console/docs/proof/r304-t84-context-cost-ci.md`, `r307-t87-sweep-identity-preflight.md` | correct |
| Protections | Registry hosted probe: 14 contract points, 13 verified offline, 1 unverified under D30; 6 s, 1 MiB body, 32 KiB headers, JSON/SSE, MCP-Protocol-Version; retry/transport rows (425 non-retry, https/443, DNS pinning, TLS redaction) | `console/docs/proof/r340-registry-hosted-probe.md`, `console/docs/proof/r343-registry-contract-u2-u3.md` | missing -> added from source |
| Protections | Registry ledger: six canonical fields, SHA-256 chain over previous hash, append/verify/report, input accepts evidenceHash only; rejects evidence, tokens, emails | `console/docs/proof/r342-registry-ledger.md`, `console/docs/registry-ledger.md` | missing -> added from source |
| Protections | Footer: 7 profiles, 114 USD figures, 59 recomputed values; registry preflight 6 disagreements, 16 steps, 401, non-blocking under D29/D30 | `console/docs/proof/r304-t84-context-cost-ci.md`, `r307-t87-sweep-identity-preflight.md`; `PROTECTIONS` | correct |
| Console | "One command on loopback, 50 audited routes"; "13 highlighted routes of 50"; previous subtitle said "thirteen views" without the 50-route audit | `console/docs/proof-i18n/widths.md` (50 routes); `console/docs/proof/r316-site-polish-pass.md` | stale -> fixed |
| Console | Gallery: 8 themes x 3 routes = 24 captures plus 7 new views from the local console; version 0.1.72 | `src/console-gallery.generated.json` (144 theme shots + 42 new views), `scripts/capture-console-gallery.mjs` | correct; captures refreshed after R327 in 6 languages |
| Console | Skills use official SDK 2.6 server extension: `extensions: [skills]`, server/client/core 2.6.0, one `skill://{+path}` template, no `attach()`; 2.6.1 blocked because npm serves 2.6.0 | `console/docs/proof/r341-skills-sdk26.md`, `console/docs/proof/r347-sdk-2-6-1.md` | missing -> added from source |
| Quality | Nine blind sets through control12; blind baseline vs after-fix; combined row | `src/accuracy-data.ts` generated from `console/docs/proof-agent-ux/control*.json`, `eval.md`, `agent-ux.md`; `scripts/check-facts.mjs` | correct |
| Learning | Usage learning simulation 20% -> 90%, next-step hints, failure learning | `src/learning-data.ts` generated from `usage-learning.json`, `next-step.json`, `failure-learning.json`; docs in `console/docs/` | correct |
| Improvement | Continuous improvement cycle and cost alerts with 14-day forecast | `src/improvement-data.ts`; `console/docs/continuous-improvement.md`, `console/docs/proof/r226-continuous-improvement.md`, `r223-operator-alerts.md` | correct |
| Inside | 8 themes with contrast thresholds and 6 languages | `src/content.ts`, `console/docs/themes.md` | correct |
| Inside | "6 030 keys in each catalog" and "38 console routes" were stale | `console/src/lib/locales/*.ts` has 7,827 keys; `console/docs/proof-i18n/widths.md` has 50 routes | stale -> fixed to 7,827 keys and 50 routes |
| Inside | 50 routes audited at 375/768/1024/1440 px in six languages, 0 overflow, 0 Polish in English, 0 layout findings (18 Dec 2026 audit) | `console/docs/proof-i18n/widths.md`; R348 rerun on 20 Dec below | correct (R348 rerun agrees) |
| Proof | 88 suites, 385 tools, 52 groups, 7 profiles; one dot per suite | `src/facts.ts`, `console/tests/self-improvement.test.ts`, `docs/proof/r346-round33-research.md` | correct |
| Proof | Cold start gate 675 ms | `console/docs/timing-gates.md`, `.github/workflows/startup-memory-gate.yml` | missing -> added from source |
| Proof | Limits: RAG rank is lexical with code-aware tokens and bounded trigram rerank; median 67.38 ms, p95 84.188 ms over 393 files and 5,367 chunks | `console/docs/proof/r339-memory-recall-gate.md`, `r332-memory-recall.md` | stale/unsourced -> fixed |
| Proof | MCP conformance audit: old "25 pass / 59 fail / 52 skip" (R253) was stale; current R274 baseline is 75 pass, 9 fail, 52 skip, every required server scenario passes, 9 failures are optional not-scored task-extension scenarios; extensions separately 6 pass, 10 fail, 3 skip | `console/docs/mcp-conformance.md`; `console/tests/site-improvement-data.test.ts` updated to R274 (not weakened) | stale -> fixed |
| Proof | Limits: Docker sandbox uses host rights; git commit tool validation; browser one page per call; Pages tested against a local stand-in; MCP server package not on npm yet | console source; `docs/distribution.md`; `console/docs/proof/*` | correct |
| Agent UX | Eyebrow version `0.1.65` was stale | `src/facts.ts` version 0.1.72 | stale -> fixed to `0.1.72` |
| Agent UX | "364 unique tool names" was stale in 5 languages | `src/facts.ts` 385 tools; `PL` already used the fact | stale -> fixed to 382 |
| Agent UX | Playbooks: 6 titles, 3-8 steps, 238 instructions tokens (was 160 when the catalogue had 364); 20 PL/EN scenarios, 8 error classes, top-1 85.0%, top-3 100%, MRR 0.925, arg accuracy 100%, zeros for permission/destructive/untrusted/refusal/redundant; max 653 tokens / 425 ms | `PLAYBOOK_FACTS` and `EVAL` in `src/facts.ts`; `console/docs/proof-agent-ux/eval.md`, `eval.json`, `console/docs/playbooks.md` | correct |
| MCP Apps | Three MCP Apps tools and eight read-only HTML views; previews are sample data | `src/mcp-apps-data.ts`; `console/docs/proof/r220-mcp-apps.md`; `console/docs/proof/r302-t81-apps-readonly-guard.md` | correct |
| What's new | No entry for current 0.1.72 | change log in this round | missing -> added (short, sourced) |
| What's new | Older entries: 0.1.63 tool count 364, 0.1.62/0.1.33 `38 routes`, 0.1.29 npm `263 files` | historical `console/CHANGELOG.md` entries and earlier proofs | history; kept as written |
| Start | Zero-config commands and host setup blocks; npm package not published | `src/start-data.ts` from `console/docs/hosts/*.md`, `doctor.md`, `self-setup.md`; `docs/distribution.md` | correct |
| Install | npm track said 263 files (old 0.1.29 figure) | `docs/distribution.md`: 303 files, 671.6 kB packed (671,640 bytes), 2.8 MB unpacked; package version 0.2.0 | stale -> fixed |
| Install | Docker track said 169.9 MB | `console/docs/proof/r333-multiarch-image.md`: linux/amd64 76,846,836 bytes (76.85 MB), linux/arm64 76,551,090 bytes (76.55 MB), 11 layers, 85,000,000-byte budget, local manifest list only, CI job 155924371501, commit `ae22630f` | stale -> fixed |
| Install | Root server image 65.7 MiB, health `{status: ok}`, MCP probe answered, pushed on main with SHA and latest tags | `docs/distribution.md`, CI container job | correct |
| Connect | 20 host snippets copied from `console/docs/hosts/*.md`; host commit `0b20e09` | `src/connect-hosts-*.ts`, `src/connect-content.ts`, `console/docs/hosts/` | correct |
| Connect | Docker refs on old commit; image shown as single-platform old size | `console/docs/proof/r333-multiarch-image.md` commit `ae22630f`; bytes above | stale -> fixed (`dockerRefs` and body/facts) |
| Profiles | 7 profiles with tool counts and measured tokens: gateway 5/2,533; minimal 21/11,476; coding 40/20,601; orchestrator 57/32,535; research 180/89,258; ops 227/113,439; full 382/190,601 | `tools-snapshot.json` and `tasks.json`; `MEASURED` in `src/facts.ts`; `scripts/check-facts.mjs` | correct |
| Pricing | No per-seat fee; 0 seats or keys to start; price basis from measured token cost | `src/facts.ts`, `src/cost-data.ts`, `console/docs/proof/r304-t84-context-cost-ci.md` | correct |
| Calculator | Profile token/cost estimator, call volume, savings percentage, clamps | `src/calculator-data.ts`, `src/calculator-evidence.generated.ts`; `scripts/check-facts.mjs` | correct |
| FAQ | Old answer claimed "10,000 notes" and exact-word only; no current source | removed; replaced with `console/docs/proof/r339-memory-recall-gate.md`, `r332-memory-recall.md` | unsourced -> fixed |
| FAQ | Memory answer: RAG lexical + cached + bounded trigram rank; median 67.38 ms, p95 84.188 ms over 393 files / 5,367 chunks; recall gate 4/4 | `console/docs/proof/r339-memory-recall-gate.md`, `r332-memory-recall.md` | fixed from source |
| FAQ | Console local on loopback, 8 themes, 6 languages, 7,827 keys, 385 tools, 50 audited routes | `src/facts.ts`, `src/content.ts`, `console/docs/proof-i18n/widths.md` | correct (keys/routes updated above) |
| Structured data | JSON-LD repeated the old unsourced memory answer | regenerated with `console/node_modules/.bin/tsx scripts/generate-structured-data.ts`; old phrase has 0 matches | unsourced -> fixed |
| CTA / footer / nav | Repository, console docs, issues links; MIT licence; six language links | `src/content.ts`, `console/docs/site-deploy.md`, `LICENSE` | correct |

## Changes

### New features shown on the site

- **Memory recall gate** in `#knowledge` and the proof limits/FAQ: recall@1 0.675,
  recall@5 0.875, median 67.38 ms, p95 84.188 ms, thresholds 0.65 / 0.85 /
  250 ms / 400 ms, 393 files, 5,367 chunks, 4/4 thresholds met (R339/R332).
- **Registry hosted-probe contract** card in `#protections`: 13 of 14 points
  verified offline, one unverified under D30; 6 s, 1 MiB body, 32 KiB headers,
  JSON/SSE, MCP-Protocol-Version; R343 retry/transport rows (R340/R343).
- **Closed hostile git paths**: a security line with 17 tested paths, 7 fixed,
  10 already closed, and all config keys (R336).
- **Registry ledger**: a card with six canonical fields, SHA-256 chain, append /
  verify / report, and `evidenceHash`-only input (R342).
- **Skills SDK 2.6** line under the console command: `extensions: [skills]`,
  server/client/core 2.6.0, one `skill://{+path}` template, no deprecated
  `attach` call, 2.6.1 blocked because npm serves 2.6.0 (R341/R347).
- **675 ms cold start gate** row in the proof table (`startup-memory-gate.yml`,
  `console/docs/timing-gates.md`).
- **Container image** updated to the R333 multi-arch image: amd64 76.85 MB and
  arm64 76.55 MB, 11 layers, 85,000,000-byte budget, job 155924371501, commit
  `ae22630f`; npm tarball updated to 303 files / 671.6 kB / 2.8 MB.
- Short **0.1.72** release entry added above 0.1.65 in all 6 languages.

### Copy and layout edits

- `src/sections/Knowledge.tsx`: bar chart replaced with 4 recall-gate rows
  (actual vs threshold), note and source link; no new component.
- `src/sections/Protections.tsx`: six cards, order old four + new probe and
  ledger cards; source line added with `RichText`-style links; heading sub now
  "Six protections". Palette, type and animations from R323 stay.
- `src/sections/Console.tsx`: SDK 2.6 paragraph with source link; comment now
  says 13 highlighted routes of 50.
- `src/sections/layouts.ts`: console tells string updated (not in the initial
  bundle).
- `src/content.ts`: `LANGUAGE_KEYS = 7827`; display `7 827` (ES `7.827`).
- `src/connect-content.ts`: `dockerRefs: 'ae22630f'`, comment with R333 sizes.
- `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`: all new and fixed below-fold
  strings in 6 languages (recall gate, SDK, git paths, 675 ms row, limits,
  npm/Docker text, six protections, eyebrow/tool count). `lazy-en.ts` keeps
  the type shape.
- `src/i18n/{en,pl,de,es,fr,uk}.ts`: key count 7,827, 50-route audit note and
  `widths.md` source, FAQ memory answer, 0.1.72 release entry. No Polish text
  in English.
- `src/i18n/structured-data.generated.ts`: regenerated for 6 languages.
- `console/tests/site-improvement-data.test.ts`: conformance assertion aligned
  with current `console/docs/mcp-conformance.md` (R274: 75 pass, 9 fail,
  52 skip, extensions 6/10/3); assertion still checks all values.
- `src/product.ts`: `checked` date moved to 19 Dec 2026 by
  `scripts/product-version.mjs` during build.
- `src/build-id.ts`: refreshed with `node scripts/build-id.mjs --write` after
  all site sources and captures; the transfer workflow recomputes it on the
  final base.
- `console/docs/proof-security/dependency-scan.md`: refreshed with
  `cd console && npm run security:scan` (current tree: high=0, medium=96,
  files=341, packages=391; surface pin and manifest match).
- No new component and no new dependency.

### Screenshots refreshed after R327 (6 languages, same widths as R323)

- Hero: `scripts/capture-hero.mjs` recaptured the real console overview at
  1440x900 at 2x (2880x1800) in EN, PL, DE, ES, FR, UK at console 0.1.72,
  385 tools / 52 groups. Files `public/images/hero/console-overview-<lang>.png`
  and `src/hero.generated.json`; 6 PNGs changed.
- Gallery: `scripts/capture-console-gallery.mjs` recaptured 8 themes x 3 routes
  x 6 languages = 144 theme shots plus 7 new views x 6 languages = 42 captures
  (186 captures, 372 WebP files, 9,793 kB) at 1440x900 at 2x in the six
  languages. Files under `public/images/gallery/`, `src/console-gallery.generated.json`
  and `src/console-gallery-data/gallery-<lang>.json`.
- No other site screenshot was changed. The raw captured console frames are
  not stored in the repo.

## Method and captures

Proof captures: a local production build of the pre-work base tree
(`eb7c4441`) and the final tree (rebased on `1e02ecd9`; captures were built
on `5b54cfae`, before the later docs and host-script commits), served over
loopback.
Playwright captured each section at 1440 and 768 px, English and Polish (12
sections, 48 before + 48 after PNGs, palette-optimized), with the sticky
header hidden as in R323. The base tree was built in a detached worktree
with the same scripts. `before` = base build, `after` = final build. The
upstream commits between the two bases change docs, task server code and a
few measured token totals; they do not change the changed sections shown
here.

Layout audit on the final tree (all 6 languages at 1440 and 768, 12 pages):
0 horizontal page overflow, 0 changed-section overflow/clipped elements, 0
offenders; EN page has 0 Polish diacritic characters. Raw audit result:
[`r348-layout-audit-after.json`](r348-layout-audit-after.json) (and
`r348-layout-audit-before.json`).

| Section | Language | Before 1440 | After 1440 | Before 768 | After 768 |
| --- | --- | --- | --- | --- | --- |
| Hero | EN | [`r348-before-hero-en-1440.png`](r348-before-hero-en-1440.png) | [`r348-after-hero-en-1440.png`](r348-after-hero-en-1440.png) | [`r348-before-hero-en-768.png`](r348-before-hero-en-768.png) | [`r348-after-hero-en-768.png`](r348-after-hero-en-768.png) |
| Hero | PL | [`r348-before-hero-pl-1440.png`](r348-before-hero-pl-1440.png) | [`r348-after-hero-pl-1440.png`](r348-after-hero-pl-1440.png) | [`r348-before-hero-pl-768.png`](r348-before-hero-pl-768.png) | [`r348-after-hero-pl-768.png`](r348-after-hero-pl-768.png) |
| Protections | EN | [`r348-before-protections-en-1440.png`](r348-before-protections-en-1440.png) | [`r348-after-protections-en-1440.png`](r348-after-protections-en-1440.png) | [`r348-before-protections-en-768.png`](r348-before-protections-en-768.png) | [`r348-after-protections-en-768.png`](r348-after-protections-en-768.png) |
| Protections | PL | [`r348-before-protections-pl-1440.png`](r348-before-protections-pl-1440.png) | [`r348-after-protections-pl-1440.png`](r348-after-protections-pl-1440.png) | [`r348-before-protections-pl-768.png`](r348-before-protections-pl-768.png) | [`r348-after-protections-pl-768.png`](r348-after-protections-pl-768.png) |
| Security | EN | [`r348-before-security-en-1440.png`](r348-before-security-en-1440.png) | [`r348-after-security-en-1440.png`](r348-after-security-en-1440.png) | [`r348-before-security-en-768.png`](r348-before-security-en-768.png) | [`r348-after-security-en-768.png`](r348-after-security-en-768.png) |
| Security | PL | [`r348-before-security-pl-1440.png`](r348-before-security-pl-1440.png) | [`r348-after-security-pl-1440.png`](r348-after-security-pl-1440.png) | [`r348-before-security-pl-768.png`](r348-before-security-pl-768.png) | [`r348-after-security-pl-768.png`](r348-after-security-pl-768.png) |
| Knowledge | EN | [`r348-before-knowledge-en-1440.png`](r348-before-knowledge-en-1440.png) | [`r348-after-knowledge-en-1440.png`](r348-after-knowledge-en-1440.png) | [`r348-before-knowledge-en-768.png`](r348-before-knowledge-en-768.png) | [`r348-after-knowledge-en-768.png`](r348-after-knowledge-en-768.png) |
| Knowledge | PL | [`r348-before-knowledge-pl-1440.png`](r348-before-knowledge-pl-1440.png) | [`r348-after-knowledge-pl-1440.png`](r348-after-knowledge-pl-1440.png) | [`r348-before-knowledge-pl-768.png`](r348-before-knowledge-pl-768.png) | [`r348-after-knowledge-pl-768.png`](r348-after-knowledge-pl-768.png) |
| Console | EN | [`r348-before-console-en-1440.png`](r348-before-console-en-1440.png) | [`r348-after-console-en-1440.png`](r348-after-console-en-1440.png) | [`r348-before-console-en-768.png`](r348-before-console-en-768.png) | [`r348-after-console-en-768.png`](r348-after-console-en-768.png) |
| Console | PL | [`r348-before-console-pl-1440.png`](r348-before-console-pl-1440.png) | [`r348-after-console-pl-1440.png`](r348-after-console-pl-1440.png) | [`r348-before-console-pl-768.png`](r348-before-console-pl-768.png) | [`r348-after-console-pl-768.png`](r348-after-console-pl-768.png) |
| Proof | EN | [`r348-before-proof-en-1440.png`](r348-before-proof-en-1440.png) | [`r348-after-proof-en-1440.png`](r348-after-proof-en-1440.png) | [`r348-before-proof-en-768.png`](r348-before-proof-en-768.png) | [`r348-after-proof-en-768.png`](r348-after-proof-en-768.png) |
| Proof | PL | [`r348-before-proof-pl-1440.png`](r348-before-proof-pl-1440.png) | [`r348-after-proof-pl-1440.png`](r348-after-proof-pl-1440.png) | [`r348-before-proof-pl-768.png`](r348-before-proof-pl-768.png) | [`r348-after-proof-pl-768.png`](r348-after-proof-pl-768.png) |
| Agent UX | EN | [`r348-before-agent-ux-en-1440.png`](r348-before-agent-ux-en-1440.png) | [`r348-after-agent-ux-en-1440.png`](r348-after-agent-ux-en-1440.png) | [`r348-before-agent-ux-en-768.png`](r348-before-agent-ux-en-768.png) | [`r348-after-agent-ux-en-768.png`](r348-after-agent-ux-en-768.png) |
| Agent UX | PL | [`r348-before-agent-ux-pl-1440.png`](r348-before-agent-ux-pl-1440.png) | [`r348-after-agent-ux-pl-1440.png`](r348-after-agent-ux-pl-1440.png) | [`r348-before-agent-ux-pl-768.png`](r348-before-agent-ux-pl-768.png) | [`r348-after-agent-ux-pl-768.png`](r348-after-agent-ux-pl-768.png) |
| What's new | EN | [`r348-before-whats-new-en-1440.png`](r348-before-whats-new-en-1440.png) | [`r348-after-whats-new-en-1440.png`](r348-after-whats-new-en-1440.png) | [`r348-before-whats-new-en-768.png`](r348-before-whats-new-en-768.png) | [`r348-after-whats-new-en-768.png`](r348-after-whats-new-en-768.png) |
| What's new | PL | [`r348-before-whats-new-pl-1440.png`](r348-before-whats-new-pl-1440.png) | [`r348-after-whats-new-pl-1440.png`](r348-after-whats-new-pl-1440.png) | [`r348-before-whats-new-pl-768.png`](r348-before-whats-new-pl-768.png) | [`r348-after-whats-new-pl-768.png`](r348-after-whats-new-pl-768.png) |
| Install | EN | [`r348-before-install-en-1440.png`](r348-before-install-en-1440.png) | [`r348-after-install-en-1440.png`](r348-after-install-en-1440.png) | [`r348-before-install-en-768.png`](r348-before-install-en-768.png) | [`r348-after-install-en-768.png`](r348-after-install-en-768.png) |
| Install | PL | [`r348-before-install-pl-1440.png`](r348-before-install-pl-1440.png) | [`r348-after-install-pl-1440.png`](r348-after-install-pl-1440.png) | [`r348-before-install-pl-768.png`](r348-before-install-pl-768.png) | [`r348-after-install-pl-768.png`](r348-after-install-pl-768.png) |
| Connect | EN | [`r348-before-connect-en-1440.png`](r348-before-connect-en-1440.png) | [`r348-after-connect-en-1440.png`](r348-after-connect-en-1440.png) | [`r348-before-connect-en-768.png`](r348-before-connect-en-768.png) | [`r348-after-connect-en-768.png`](r348-after-connect-en-768.png) |
| Connect | PL | [`r348-before-connect-pl-1440.png`](r348-before-connect-pl-1440.png) | [`r348-after-connect-pl-1440.png`](r348-after-connect-pl-1440.png) | [`r348-before-connect-pl-768.png`](r348-before-connect-pl-768.png) | [`r348-after-connect-pl-768.png`](r348-after-connect-pl-768.png) |
| FAQ | EN | [`r348-before-faq-en-1440.png`](r348-before-faq-en-1440.png) | [`r348-after-faq-en-1440.png`](r348-after-faq-en-1440.png) | [`r348-before-faq-en-768.png`](r348-before-faq-en-768.png) | [`r348-after-faq-en-768.png`](r348-after-faq-en-768.png) |
| FAQ | PL | [`r348-before-faq-pl-1440.png`](r348-before-faq-pl-1440.png) | [`r348-after-faq-pl-1440.png`](r348-after-faq-pl-1440.png) | [`r348-before-faq-pl-768.png`](r348-before-faq-pl-768.png) | [`r348-after-faq-pl-768.png`](r348-after-faq-pl-768.png) |
| Inside | EN | [`r348-before-inside-en-1440.png`](r348-before-inside-en-1440.png) | [`r348-after-inside-en-1440.png`](r348-after-inside-en-1440.png) | [`r348-before-inside-en-768.png`](r348-before-inside-en-768.png) | [`r348-after-inside-en-768.png`](r348-after-inside-en-768.png) |
| Inside | PL | [`r348-before-inside-pl-1440.png`](r348-before-inside-pl-1440.png) | [`r348-after-inside-pl-1440.png`](r348-after-inside-pl-1440.png) | [`r348-before-inside-pl-768.png`](r348-before-inside-pl-768.png) | [`r348-after-inside-pl-768.png`](r348-after-inside-pl-768.png) |

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Root typecheck | `npm run typecheck` | pass (exit 0) |
| Console lint | `cd console && npm run lint` | pass (exit 0, `tsc --noEmit`) |
| Root build | `npm run build` | pass (exit 0; `check-budget`: main JS 100 kB gzip of 100 kB; all page, image and gallery budgets within limits) |
| Console build | `cd console && npm run build` | pass (exit 0; client and server bundles written) |
| Facts | `npm run check:facts` | pass: 0.1.72, 385 tools, 52 groups, 88 suites, 7 profiles |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | pass (exit 0; 29 files, links and claims OK) |
| i18n gate | `cd console && npm run i18n:gate` | pass: 109 UI files + server files, 101 allowlisted texts, 4 allowlisted paths |
| Generated artifacts | `cd console && npm run verify:generated` | pass: 6/6 artifacts fresh (4.2s) |
| Security scan | `cd console && npm run security:scan` | pass: high=0, medium=96, files=341, packages=391, poisoningTools=382, poisoningSkills=6, surface pin/manifest match |
| Console tests | `cd console && npm test` | pass (exit 0; 88 suites and evals on base `2c90fef9`, including upstream `task-conflict` and `task-handoff`). After rebasing onto `5b54cfae`, the new upstream `gateway-observability.test.ts` also passed (exit 0). |
| i18n widths | `cd console && npx tsx scripts/i18n-widths.mts` | pass (exit 0): 50 routes x 4 widths x 6 languages = 1,200 screenshots; no overflow, no new Polish in English, no layout QA findings. The regenerated `console/docs/proof-i18n` shots and `widths.md` were restored to the committed 18 Dec audit to keep this round's diff to the site screenshots. |
| Axe (site) | local build, EN at 1440 and 768, axe-core | 0 violations at both widths (single site palette) |
| Axe (console, two themes) | 9 main views x Phosphor/Paper x 1440/768, axe-core | 0 violations in 36 scans |
| Axe run note | site and console axe scans ran on the synced layout; one later copy-only wording change (`attach` phrasing) was not visually re-scanned by axe, but the full width gate reran on the final copy with no overflow | recorded |
| git diff check | `git diff --check` | clean |

`i18n-widths.mts` checked 50 routes x 375/768/1024/1440 px x 6 languages in
Chromium and printed "Width proof passed: no overflow, no new Polish in
English, no layout QA findings." The site layout audit above is separate and
covers the changed page sections.

The full console test run first exposed one real guard failure:
`tests/skills-extension.test.ts` forbids the literal `attach(` in any site or
server `src/` tree, and the new SDK sentence used `attach()` in six languages.
The sentence was reworded to "no deprecated `attach` call" (and the
equivalent in each language) and structured data was regenerated; the guard
then passed. No test was weakened or skipped.

## Check-runs on main

Re-read before work on current `main` `73ebd1cc`: `Root site`, `Operator
console`, `Dependency and surface scan`, `Container image`, `Console
container image`, `Agent UX evaluation`, `Node 24` and the other code jobs are
green. Only two checks are red: `Deploy production site` and `Page against
the repository`, both because no Freebuff Sites production credential exists
(R337). Earlier base `c13d021b` had the same two red checks. This refresh fixes
the stale generated artifacts in the site path (`src/build-id.ts` and
`console/docs/proof-security/dependency-scan.md`) with the repository
commands; no test was weakened. The final pushed tree includes the R348
sync commit on upstream `1e02ecd9`; the temporary transfer workflow is
removed, and the two deploy checks are expected to stay red there until the
Freebuff Sites production token exists.

## Deploy

`Deploy production site` and `Page against the repository` stay red until the
Freebuff Sites production credential (token) exists (R337). Workflows were
not touched. The deploy waits for the token; when it exists, run the manual
steps from `console/docs/site-deploy.md` after the push:

```bash
git pull --rebase origin main
git rev-parse HEAD
bun install --frozen-lockfile
bun run typecheck
bun run build
```

Then in the chat workspace root (not inside `.work`):

```bash
cp .work/lh/dist/retro_terminal/index.js r300-upload/index.js
cp -r .work/lh/dist/client r300-upload/client
cat > r300-deploy.json <<'JSON'
{
  "entrypoint": "index.js",
  "compatibilityDate": "2026-09-29",
  "modules": [{ "name": "index.js", "type": "esm", "path": "./r300-upload/index.js" }],
  "assetsDirectory": "./r300-upload/client",
  "spa": true
}
JSON
```

Deploy with the Sites tool: `action: "deploy"`, siteId
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment `production`, a new
requestId `r348-production-20261220-01`, manifestPath `r300-deploy.json`.
Confirm with `node scripts/check-site-build.mjs` and
`curl -fsS https://mcp-aio.freebuff.site/api/health`. The missing permission is
Freebuff Sites production deploy permission for that site and environment;
`GITHUB_TOKEN` cannot call Freebuff Sites and the repository has no Freebuff
Sites credential.
