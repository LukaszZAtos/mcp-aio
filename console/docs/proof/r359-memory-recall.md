# R359 — Memory recall ranking

Date: 2026-12-20. Version stays `0.1.73` on the rebased tree (no version bump,
publish, tag or force push in this change). No gate threshold, frozen question
set, tool name/count (386 tools in 52 groups), `memory_search` response shape
or workflow was changed.

Frozen question set SHA-256 stays
`c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`.
Baseline and after runs used the same frozen set and the same eval corpus
scope on this tree: origin/main `8dd0453c` before (439 corpus files, 5881
chunks, 0.700/0.875) and the rebased R359 tree after (439 files, 5944 chunks,
0.725/0.925). Section-boundary trimming and R359 docs add the 63 chunks.

Like `r332-memory-recall.md`, the R359 proof file is skipped by the eval corpus
collection (`console/scripts/memory-recall-eval.mts`) because it quotes the
frozen questions. Without that skip the proof itself ranks first for most
questions and recall drops below the baseline. The existing r373 screenshot
skip is unchanged. The frozen set, its hash and the thresholds are unchanged.

## What changed (general, offline, deterministic)

- **BM25F-style fields and length normalisation**: body text, title path
  (`RAG_TITLE_WEIGHT = 1.5`) and markdown section headings
  (`RAG_HEADING_WEIGHT = 0.3`) are scored as separate fields with one weighted
  length normalisation (`k1 = 1.5`, `b = 0.75`). Trigram weight stays `3.0`.
- **Same-file repeat penalty** (`RAG_SAME_FILE_PENALTY = 0.72`): each repeated
  chunk from one file gets a fixed multiplicative penalty, so one long file
  or proof cannot fill the top list.
- **Short-quoted keyword-list penalty** (`RAG_LIST_PENALTY = 0.65`, density
  floor `0.4`, range `0.5`): chunks where most word tokens sit inside short
  quoted literals (synonym tables, alias lists) get a bounded score factor.
  General metric, no id, path, tool name or query text in the rule.
- **Section-boundary chunk trimming**: when an overflowing chunk is at least
  60% full (`SECTION_MIN_RATIO = 0.6`), it ends before the last inner markdown
  heading and the next chunk starts at that heading. Overlap never crosses a
  heading. Leading and trailing blank lines keep main's trimmed line bounds.
- **Query-only Polish to English map and synonym expansion**
  (`console/agent-env-mcp-server/src/store/rag-lexicon.ts`): Polish base
  words map to English on the query side only; general synonym groups
  `latest/recent/newest` and `const/constant/define/defined/definition`
  expand the query only. Indexed text keeps the legacy alias + plural
  normalisation, so a synonym list in a file cannot inflate scores for the
  whole group. No network and no model in the query path. The map is wrapped
  in the existing `// i18n-data:` region so the agent-text language sweep
  stays clean.
- **Light stemming backoff without a new dependency**: `ragStem` strips common
  English suffixes. If no indexed chunk contains the exact query term (document
  frequency 0), its light stem is added as an extra query term; the exact term
  stays first and indexed terms are unchanged.
- **Deterministic ordering and minimum score**: sort by score, then path/title,
  chunk index and document id. A hit must clear `RAG_MIN_SCORE = 0.12`
  (`score > 0.12`; exact threshold and below drop, just above stays).

## Metric table (threshold unchanged)

Command from `console/`:
`npx tsx scripts/memory-recall-eval.mts --label <before|after> --write /tmp/r359-<before|after>.json --no-json`

| Metric | Before (origin/main `8dd0453c`) | After | Threshold | Result |
| --- | --- | --- | --- | --- |
| RAG recall@1 | 0.700 (28/40) | **0.725 (29/40)** | >= 0.65 | PASS |
| RAG recall@5 | 0.875 (35/40) | **0.925 (37/40)** | >= 0.85 | PASS |
| RAG median latency | 42.564 ms | **34.234 ms** | <= 250 ms | PASS |
| RAG p95 latency | 55.153 ms | **41.020 ms** | <= 400 ms | PASS |
| `tool_search` recall@1 / recall@5 | 0.9 / 0.9 | 0.9 / 0.9 | not in gate | unchanged |
| Frozen set SHA-256 | `c625de1d…5758c` | `c625de1d…5758c` | unchanged | PASS |
| Tool name count | 382 in 52 groups | 382 in 52 groups | unchanged | PASS |

Gate command: `npx tsx scripts/memory-recall-eval.mts --gate --no-json` -> exit
0, all four thresholds PASS (actual 0.725 / 0.925 / 36.653 ms / 46.434 ms).

## Recall@1 misses: top 3 before and after

Top 3 show the last two path segments; `miss` means the expected file is not
in the top 5. Reasons use the four required classes: chunk missing, wrong
chunk, bad ranking, too broad a match. No case had a missing chunk: every
expected file and chunk exists in the corpus.

| Question (query) | Expected | Before rank | Before top 3 | After rank | After top 3 | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| tool-01 `How do I save a persistent note that survives a restart?` | `console/agent-env-mcp-server/src/tools/memory.ts` | 2 | tool-search.ts, memory.ts, agent-ux.md | **1** | memory.ts, agent-ux.md, tool-search.ts | bad ranking (keyword-list alias chunk of tool-search.ts outranked the target); fixed by list penalty |
| tool-02 `Find notes I stored earlier about a topic` | `console/agent-env-mcp-server/src/tools/memory.ts` | miss | memory.md, r344-memory-dedupe-conflict.md, memory.md | miss | memory.md, r344-memory-dedupe-conflict.md, tool-search.ts | too broad a match (generic words notes/stored/topic match docs and proof; memory.ts code chunk stays outside top 5) |
| tool-06 `Show the latest commits in this git repository` | `console/agent-env-mcp-server/src/tools/git.ts` | miss | tool-search.ts, tool-search.ts, r294-ci-concurrency.md | 5 | r294-ci-concurrency.md, verification.ts, skills.md | bad ranking / too broad (generic commit terms match proof and docs); same-file penalty and `latest→recent` remove duplicate tool-search hits, git.ts reaches rank 5 |
| doc-02 `Which request body encodings are supported and what are the decompressed size limits?` | `docs/transport-conformance.md` | 3 | r321-t92-compressed-bodies.md, r321-t92-compressed-bodies.md, transport-conformance.md | 2 | r321-t92-compressed-bodies.md, transport-conformance.md, r321-t92-compressed-bodies.md | wrong chunk / bad ranking (two chunks of one proof file ahead; same-file penalty leaves one ahead, target moves to rank 2) |
| doc-03 `How do OAuth protected resource and authorization server metadata work?` | `docs/oauth-conformance.md` | miss | discovery-readiness.md, self-setup.md, r144-mcp-setup-json.md | miss | discovery-readiness.md, self-setup.md, r140-oauth-one-screen.md | too broad a match (generic oauth/metadata terms match other setup and proof docs; target stays outside top 5) |
| doc-05 `How does the poisoning scanner classify prompt injection in untrusted content?` | `docs/poisoning-scanner.md` | 3 | untrusted-content.md, incident-response.md, poisoning-scanner.md | 3 | untrusted-content.md, incident-response.md, poisoning-scanner.md | bad ranking (untrusted-content.md and incident-response.md chunks stay ahead; no rank change) |
| doc-07 `How are corrupt state files moved to quarantine?` | `docs/state.md` | miss | json-store.ts, json-store.ts, operator-runbook.md | 3 | json-store.ts, r155-state-quarantine-agent-limits.md, state.md | wrong chunk / bad ranking (duplicate json-store.ts chunks; same-file penalty and corrupt/damaged synonyms bring state.md to rank 3) |
| doc-08 `How does usage learning rank tools and show next likely tool hints?` | `docs/usage-learning.md` | 2 | tracing.ts, usage-learning.md, tracing.ts | 2 | tracing.ts, usage-learning.md, learning-a11y.md | wrong chunk (tracing.ts code chunk matches the title and generic words; target stays rank 2) |
| doc-09 `How does the context optimizer pack and score context candidates?` | `docs/context-optimizer.md` | 2 | context-optimizer.ts, context-optimizer.md, context-optimizer.ts | 2 | context-optimizer.ts, context-optimizer.md, context-optimizer.ts | wrong chunk (code chunk of the same feature outranks the doc chunk by a small margin; target stays rank 2) |
| doc-10 `How do host setup smoke checks cover every host configuration?` | `docs/host-smoke.md` | miss | r149-hosts-setup-doctor.md, README.md, r362-kiro-red-checks.md | miss | r149-hosts-setup-doctor.md, contributing.md, README.md | too broad a match (generic host/setup/checks words match many docs; target stays outside top 5) |
| constant-01 `Where is the default maximum size for reading JSON state files defined?` | `console/agent-env-mcp-server/src/lib/json-store.ts` | 3 | bounded-read.ts, state.md, json-store.ts | 5 | bounded-read.ts, memory-recall.md, optimization-journal.ts | bad ranking (bounded-read.ts code chunk first; keyword-list chunk and R359 docs chunk sit above the target; target moves 3→5 but stays in top 5) |
| constant-07 `Where is the tokenizer encoding constant defined?` | `console/agent-env-mcp-server/src/lib/token-count.ts` | 3 | schema-tokens.generated.ts, schema-tokens.generated.ts, token-count.ts | **1** | token-count.ts, schema-tokens.generated.ts, telemetry.ts | wrong chunk (two chunks of one generated file ahead); fixed by same-file penalty and `constant` synonym expansion |
| constant-08 `Where is the list response page size constant defined?` | `console/agent-env-mcp-server/src/lib/list-order.ts` | 1 | list-order.ts, list-order.ts, skills-extension.ts | 3 | memory-recall.md, optimization-journal.ts, list-order.ts | wrong chunk / regression note: target was rank 1 before; the keyword-list chunk in optimization-journal.ts and the R359 docs chunk lead, so target is rank 3 |

Summary of the 12 baseline misses: 2 moved to rank 1 (tool-01, constant-07);
2 entered the top 5 without rank 1 (tool-06 at rank 5, doc-07 at rank 3);
doc-02 moved 3→2; doc-05, doc-08, doc-09 stay at rank 2/3 and constant-01
stays inside the top 5; 3 stay outside the top 5 (tool-02, doc-03, doc-10).
One baseline rank-1 question dropped: constant-08 went 1→3. New recall@1:
29/40 (0.725); new recall@5: 37/40 (0.925). The 11 remaining recall@1 misses
are tool-02, tool-06, doc-02, doc-03, doc-05, doc-07, doc-08, doc-09, doc-10,
constant-01 and constant-08, all listed above with top 3 and reason.

## Tests added to existing suite (88 suites stay 88)

`console/tests/rag-index-integrity.test.ts` (new assertions in the existing
RAG suite, focused run PASS):

- stable ranking: same query twice and after a cache rebuild gives identical
  `[sourcePath, chunkIndex, score]` order;
- section-boundary trimming: a markdown chunk ends before the next heading and
  the next chunk starts exactly at that heading line (`startLine = 5`);
- PL/EN matching: Polish query `zapisz notatkę o repozytorium commitów` ranks
  the English "Save a memory note about repository commits…" document first;
- synonyms: `latest commits` matches "Recent commits", `page limit constant`
  matches `export const PAGE_LIMIT`;
- minimum score boundary: `isRagScoreAccepted(RAG_MIN_SCORE)` and
  `RAG_MIN_SCORE - 0.0001` are false, `RAG_MIN_SCORE + 0.0001` is true.

## Gates (final rebased tree, local)

| Gate | Result |
| --- | --- |
| `cd console && npm test` (88 suites) | PASS (88 suites, exit 0) |
| `cd console && npm run lint` | PASS (exit 0) |
| `cd console && npm run build` | PASS (exit 0) |
| `cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json` | PASS 4/4 (exit 0) |
| `verify:docs` | PASS (exit 0) |
| `npm run check:facts` | PASS (exit 0, local checkout) |
| `cd console && npm run verify:generated` | PASS 6/6 fresh (exit 0) |
| `cd console && npm run security:scan` | PASS high=0 (exit 0) |

Docs: `console/docs/memory-recall.md` (R359 section). Changelog:
`console/CHANGELOG.md` under `## 0.1.72`. Task row: R359 (T129) in
`console/docs/continuous-improvement-tasks.json`. Proof: this file.
