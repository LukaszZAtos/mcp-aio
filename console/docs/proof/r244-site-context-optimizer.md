# R244 site: R225 context optimizer block

Date: 2026-12-19. Base: `main` at f3b06477 (rebased from 0cb76ec8 after upstream R240/R242/R246 landed during the round). Version stays 0.1.72: 386 tools
in 52 groups, 88 suites, 7 profiles, 20 hosts, 6 languages. R244 adds no tool,
version, threshold, ranking, limit, publish, tag or force-push change.

## What was added

- `src/context-optimizer-data.ts` — one data module for the R244 block, copied
  from the R225 repository docs, proof and source and checked by the new test:
  - Tool `context_optimizer` in the existing `optimization_advice` group, with
    actions `pack`, `feedback` and `history`; existing group, no new group and
    no new tool.
  - Hard token budget: default 900 via `AGENT_ENV_CONTEXT_PACK_BUDGET`, clamped
    to 200-4000 in config, per-call `tokenBudget` 200-4000; items that do not
    fit are shortened or counted in `rejectedBy.budget`, and the final markdown
    package is checked against the limit before return.
  - Ten collected source types with their exact citation examples:
    `prompt_history:ph_...`, `handover:hnd_...`, `handoff_capsule:cap_...`,
    `trace_pattern:<tools>`, `fact:<key>`, `memory:<key>`, `reflection:<id>`,
    `skill:<slug>`, `knowledge:<slug>`, `rag:<doc>#<chunk>`. All input is local
    workspace data under `AGENT_ENV_HOME`; no network call.
  - Prompt history: `$AGENT_ENV_HOME/prompt-history.jsonl`
    (`AGENT_ENV_PROMPT_HISTORY_FILE`), on by default, disabled with
    `AGENT_ENV_PROMPT_HISTORY=0`, size cap `AGENT_ENV_PROMPT_HISTORY_MAX_BYTES`
    default 4 MiB; 200-character redacted snippet, SHA-256 hash, nine whitelisted
    prompt argument keys (prompt, taskPrompt, query, intent, message, goal, task,
    focusTopic, symptom), 13 stored fields plus optional `sessionId` and `agent`,
    up to eight tools used; full prompt text is never stored and the history response
    reports `fullContentStored: false`.
  - Feedback: outcomes `success`, `partial`, `failed`, `unknown`; source-type
    step 0.06 within 0.5-1.8, query-term step 0.03 within 0.75-1.3; learned only
    by source type and query term, never by tool id or name; each feedback
    appends an outcome ledger line with source `context_optimizer`, kind
    `context_pack_feedback` and `workPerformed: false`; state file
    `$AGENT_ENV_HOME/context-optimizer.json` (`AGENT_ENV_CONTEXT_OPTIMIZER_FILE`),
    packs capped at 50 and feedback records at 200.
  - Citations and redaction: every emitted line carries
    `[source: <type>:<ref>; relevance <score>]`; duplicates are removed by
    content fingerprint and citation; titles, excerpts, source references and
    queries pass `redactText` with secret-store values before scoring or output.
  - Continuous Improvement link through category `context` (R225 outcome lines
    with `context` source or kind feed the cycle); no R243 hook details are
    described in this block.
  - Frozen measurement from `console/docs/proof/r225-context-optimizer.md` and
    `console/tests/context-optimizer.test.ts`: 4 frozen tasks (`release`,
    `billing`, `incident`, `onboarding`), 4 matching excerpts plus 10 unrelated
    archive notes, 400-token budget, 2,084 -> 415 tokens, required fact hits
    4/4 -> 4/4; set was not tuned after the first run; token estimate is
    `ceil(chars / 4)`.
- `src/components/charts/ContextPackChart.tsx` — new page-style horizontal bar
  chart for the frozen measurement: before 2,084 tokens and after 415 tokens,
  each row showing required facts 4/4. It uses `role="img"` with an aria-label
  built from the localized labels, `data-context-pack-chart`,
  `data-context-pack-stage`, `data-context-pack-tokens`,
  `data-context-pack-hits`, page palette tokens (`--color-warn` and
  `--color-brand`) and `useDraw`, so bars sit still under
  `prefers-reduced-motion`.
- `src/sections/Improvement.tsx` — added a fourth full-width
  `data-context-optimizer` card (`id="context-optimizer"`) inside the existing
  `#improvement` section below the R226, R223 and R241 cards. It shows the
  chart, fewer-tokens reduction -80.1%, required facts 4/4, hard budget rows
  (default 900, range 200-4000, env `AGENT_ENV_CONTEXT_PACK_BUDGET`), ten
  sources with citation examples, prompt history file and stored field pills
  with the never-stored full prompt value, feedback outcomes and learned weight
  ranges with ledger fields, citation format, the Continuous Improvement link
  and source links to the R225 guide, proof and tool.
- Full translations added as a `contextOptimizer` block inside the existing
  `improvement` copy in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`,
  `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`. Technical names stay unchanged;
  no Polish fragments or Polish-only diacritics outside PL.
- `console/tests/site-context-optimizer-data.test.ts` — new test checking the
  data against `console/docs/context-optimizer.md`,
  `console/docs/proof/r225-context-optimizer.md`,
  `console/docs/operator-runbook.md`,
  `console/tests/context-optimizer.test.ts`,
  `console/agent-env-mcp-server/src/tools/context-optimizer.ts`,
  `console/agent-env-mcp-server/src/lib/context-optimizer.ts`,
  `console/agent-env-mcp-server/src/store/context-optimizer.ts`,
  `console/agent-env-mcp-server/src/store/prompt-history.ts`,
  `console/agent-env-mcp-server/src/config.ts`,
  `console/agent-env-mcp-server/src/tools/env.ts` and
  `console/docs/continuous-improvement.md`; checks the ten source ids against
  the `ContextSourceType` union, budget config clamp, prompt-history whitelist
  and caps, feedback steps/bounds/ledger/state file, citations and redaction,
  frozen measurement numbers and honest scope, section/chart wiring and all six
  language copies.
- `console/tests/site-improvement-data.test.ts` — added
  `data-context-optimizer` and `CONTEXT_OPTIMIZER_FACTS.sources` markers while
  keeping the existing six-language shape check and R226/R223 assertions.
  Appended the new test to the `console/package.json` test chain after
  `site-observability-data.test.ts`.

## Honest measurement note

The 2,084 -> 415 token result is the frozen R225 local measurement on four
tasks with a 400-token budget, using the local deterministic estimate
`ceil(chars / 4)` (fast local estimate, not a tokenizer run). It covers
context-pack selection only. It does not measure end-to-end model answer
quality or live token billing in a host, and the frozen set was not tuned after
the first run. No other numbers are shown on the site: all values come from the
R225 docs, proof, source and test, and the new test checks them against those
files.

## Checks

Local checks on 2026-12-19 before commit:

- console: `npx tsc --noEmit` exit 0; `npx tsx tests/context-optimizer.test.ts`
  exit 0 with `PASS R225 context optimizer: budget=ok dedupe=ok citations=ok
  redaction=ok feedback=ok empty=ok frozenTasks=4 beforeTokens=2084
  afterTokens=415 hitsBefore=4 hitsAfter=4`; site data tests
  `site-learning-data`, `site-improvement-data`, `site-observability-data`,
  `site-context-optimizer-data`, `site-accuracy-data`, `site-start-data`,
  `site-calculator-data`, `site-gallery-data`, `site-structured-data` all
  exit 0; `npx tsx scripts/i18n-hardcoded-gate.mts` exit 0 (108 UI files plus
  server files, 98 allowlisted texts, 4 allowlisted paths).
- root: `npm run typecheck` exit 0; `npm run check:facts` exit 0 (0.1.72, 386
  tools in 52 groups, 88 suites, 7 profiles, github main); `npm run build` exit
  0 and within budget. Main JS 99.4 kB gzip of 100 kB; EN page 111.7 kB gzip of
  120 kB; locale pages DE 125.7, ES 125.4, FR 125.8, UK 128.1, PL 126.1 kB
  gzip of 155 kB; lazy Improvement chunk 7.7 kB gzip; entry asset
  index-XE9NleUN.js; Improvement asset Improvement-CYv94R98.js.
- `console/agent-env-mcp-server`: `npm run verify:docs` exit 0 after this proof
  was added.
- Local browser checks on the rebuilt site in all six languages (en, pl, de,
  es, fr, uk) at 1024, 1440 and 390 px: axe violations 0, horizontal overflow
  0, page errors 0; localized R244 heading, badge and chart aria-label present;
  chart rows data before tokens 2084 hits 4 and after tokens 415 hits 4; ten
  source names and citation examples; technical terms kept in every language;
  four `#improvement` articles (R226, R223, R241, R244); R232 8 iframes and 8
  UI resource URIs; 386 tools present, 381 absent; no Polish fallback or
  Polish-only diacritics outside PL. Visual review of the EN and PL card
  screenshots showed a readable card with no clipped text or broken bars.

## Live deployment

Deployed with Freebuff Sites production on 2026-12-19: site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
`cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`, request
`r244-deploy-20261219-01`, operation `644169fa-2aeb-4ae8-956b-359475677491`,
state succeeded, using the recorded replaceChat
`204f8f8c-62e7-4ace-bce2-5e64da5e0e28` as requested for this live deployment.
Environment inspect: published true, deployed_at 2026-12-19T01:29:25.655Z,
URL https://mcp-aio.freebuff.site.

Live checks after the deployment:

- HTTP 200 for `/` and `?lang=en|pl|de|es|fr|uk`; `/api/health` HTTP 200 with
  `{"ok":true}`; live HTML in all six languages serves entry asset
  index-XE9NleUN.js; Improvement-CYv94R98.js HTTP 200 text/javascript.
- Browser live checks in all six languages at 1024, 1440 and 390 px: axe
  violations 0, horizontal overflow 0, page errors 0; localized R244 heading,
  badge, chart aria-label, chart rows before 2084/4 and after 415/4, ten source
  names and citation examples, technical terms, four `#improvement` articles
  (R226, R223, R230/R241, R225/R244), R232 8 iframes and the same 8 UI resource
  URIs, 386 tools present and 381 absent, no Polish fallback or Polish-only
  diacritics outside PL.
