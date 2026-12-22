# G7 — Frozen blind set for the current stage and first run (R221 / T2)

Stage: R221 / T2, gap G7 from `round23-2026-12.md`, Path B round 27. This is a new frozen blind set and the first-run KPI for the current stage. It does not tune or edit any existing set, threshold or ranking rule.

## Method

The new method is a **role-card matrix plus task-chain scenarios**:

- **Six user role profiles**: developer, team lead, ops on-call, security reviewer, data analyst, personal assistant. Each role has a short card with realistic goals, and queries are written from that role's work context.
- **Six languages**: EN, PL, DE, ES, FR, UK. Each language has 12 queries: 10 task queries, 1 everyday consumer no-tool request and 1 out-of-catalog concept request. All six role profiles appear in every language.
- **Difficulty tags**: easy, medium, hard (16 easy, 44 medium, 12 hard).
- **Query types**: single action, how-question, context command, multi-sentence request, chain step (a step inside a multi-step task, such as reading a file after an edit or searching a collection after ingest) and no-tool. Nine queries carry a realistic typo or missing diacritics.
- **Ten task-level chain scenarios**: multi-step tasks with 3–5 tool steps and final verify steps. A scenario passes only when every step matches and every verify step confirms the final state. Task success is the number of passing scenarios out of 10. The scenarios cover file edit/read/grep chains, memory create/append/search, task and goal flows, environment checks, RAG ingest/search, tool discovery, and time plus note flows.
- **Frozen before first run**: the set is `console/scripts/agent-ux-r221-blind-queries.json` with SHA-256 `8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33` in `console/scripts/agent-ux-r221-blind-queries.json.sha256`. It was committed as `5ed36687` before the first measurement. The runner verifies the checksum before any run.
- **Harness**: `console/scripts/agent-ux-r221-blind.mts` reuses the existing control evaluation library (`scripts/lib/agent-ux-control.mts` with the checked `tools/list` snapshot, top-1/top-3/MRR and the no-tool rule) and the same real-server JSON-RPC path as `scripts/agent-ux-eval.mts` for the task chains. Search queries use `limit: 5` and count tokens as `ceil(JSON characters / 4)` (the existing rule). No mock replaces the server.
- **Frozen rule**: the set is not edited after this first run. Any ranking or description fix after this result goes to a new set.

Run from `console/`:

```sh
npx tsx scripts/agent-ux-r221-blind.mts
```

Catalog: 386 tools in 52 groups, 7 profiles; version 0.1.72.

## First-run result (blind baseline)

No ranking, description, threshold or set changes were made before this run.

| Metric | Result |
| --- | ---: |
| Search queries | 72 |
| Top-1 | 0.583 (42/72) |
| Top-3 | 0.681 (49/72) |
| MRR | 0.635 |
| No-tool | 11/12 (consumer 6/6, out-of-catalog 5/6) |
| Search misses | 30 |
| Avg search tokens | 215 |
| Max search tokens | 349 |
| Task success | 6/10 (0.600) |
| Task steps and verify checks | 47/53 |

### By language

| Language | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| EN | 12 | 0.583 | 0.750 | 0.688 |
| PL | 12 | 0.583 | 0.583 | 0.583 |
| DE | 12 | 0.583 | 0.750 | 0.653 |
| ES | 12 | 0.583 | 0.750 | 0.653 |
| FR | 12 | 0.583 | 0.583 | 0.625 |
| UK | 12 | 0.583 | 0.667 | 0.611 |

### By query type

| Type | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| single_action | 19 | 0.684 | 0.737 | 0.711 |
| chain_step | 11 | 0.364 | 0.364 | 0.386 |
| multi_sentence | 7 | 0.857 | 1.000 | 0.929 |
| context_command | 10 | 0.300 | 0.300 | 0.325 |
| how_question | 13 | 0.385 | 0.769 | 0.558 |
| out_of_scope_consumer | 6 | 1.000 | 1.000 | 1.000 |
| out_of_catalog | 6 | 0.833 | 0.833 | 0.833 |

### By role profile

| Profile | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| developer | 12 | 0.750 | 0.833 | 0.792 |
| team_lead | 12 | 0.917 | 1.000 | 0.958 |
| ops_oncall | 12 | 0.250 | 0.333 | 0.319 |
| security_reviewer | 12 | 0.333 | 0.333 | 0.333 |
| data_analyst | 6 | 0.000 | 0.667 | 0.319 |
| personal_assistant | 6 | 0.667 | 0.667 | 0.667 |
| consumer | 12 | 0.917 | 0.917 | 0.917 |

### By difficulty

| Difficulty | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| easy | 16 | 0.938 | 0.938 | 0.938 |
| medium | 44 | 0.523 | 0.659 | 0.589 |
| hard | 12 | 0.333 | 0.417 | 0.403 |

## Task-chain result

| Task | Lang | Profile | Steps ok | Verify ok | Pass | Problem |
| --- | --- | --- | ---: | ---: | --- | --- |
| r221-t1 | en | developer | 5/5 | 1/1 | yes | — |
| r221-t2 | pl | developer | 4/4 | 1/1 | yes | — |
| r221-t3 | en | team_lead | 4/4 | 2/2 | yes | — |
| r221-t4 | de | ops_oncall | 3/4 | 1/1 | no | `env_check` check expected field `count` |
| r221-t5 | en | security_reviewer | 3/5 | 1/1 | no | `rag_search` and `rag_collections` checks expected field `count` |
| r221-t6 | es | data_analyst | 3/4 | 1/1 | no | `rag_search` check expected field `count` |
| r221-t7 | fr | personal_assistant | 2/3 | 0/1 | no | `memory_list` check searched for note text in a list that omits text |
| r221-t8 | en | team_lead | 4/4 | 1/1 | yes | — |
| r221-t9 | uk | developer | 4/4 | 1/1 | yes | — |
| r221-t10 | pl | developer | 5/5 | 1/1 | yes | — |

**Task success is 6/10.** In the four failed scenarios every tool call returned ok and no tool returned an error. The failures come from the frozen scenario checks, not from a tool error: `env_check` returns its result under `ok` (not `count`), `rag_search` and `rag_collections` return the store's result object without a top-level `count`, and `memory_list` in full detail returns keys, tags and character counts but not note text. The set is not edited after the first run; corrected assertions belong in a new set. If judged only on tool completion, those four chains completed their tool steps, but the frozen rule is kept and the published first-run task success stays 6/10.

## First-run search miss classes (not fixed in this task)

| Class | Misses | Query ids | Observed pattern |
| --- | ---: | --- | --- |
| Environment/tool version questions | 4 | r221-05, r221-35, r221-45, r221-55 | `env_check` loses to `git_*` or tooling tools; the word "versions" is not tied to the environment check. |
| Recent commits / branch history | 4 | r221-06, r221-36, r221-46, r221-56 | Deployment words ("deployment", "roll back", "branches") pull deploy tools before `git_log`; the German equivalent passed. |
| Workspace secret search | 5 | r221-15, r221-27, r221-37, r221-47, r221-57 | "token", "password" or "secret" pull secret/token management tools before `fs_grep`; two queries return no match at all. |
| Workspace RAG indexing | 4 | r221-08, r221-17, r221-28, r221-58 | "index ... folder for search" pulls `fs_grep`, `doc_to_markdown` or nothing before `rag_index_workspace`. |
| RAG text ingest | 5 | r221-09, r221-29, r221-39, r221-49, r221-59 | `rag_ingest_text` is rank 2–4 behind `rag_collections`, `rag_delete_document` or `rag_index_workspace`. |
| Read a file without changing it | 2 | r221-22, r221-32 | `fs_read` is rank 2 or absent; edit-related or document tools move ahead. |
| Time question with location context | 2 | r221-20, r221-50 | Sentence context ("meeting in New York", "team in London") pulls agent tools; missing diacritics or a typo adds noise. |
| Other single misses | 4 | r221-03 (`task_list` rank 2), r221-12 (`git_diff`), r221-19 (`rag_search`), r221-66 (out-of-catalog water-volume question matched graph/planning tools) | Mixed vocabulary and false confident matches. |

These classes are recorded for a future general fix (ranking feature, tool description or result shape) in a new set. No ranking weight, threshold, special ID/name/query rule or existing set was changed here.

## Limitations

- The search evaluation uses the checked `tools/list` snapshot catalog and the existing control harness; it measures tool search, not model answer quality.
- The task chains run the real console server with a fixed `full` profile and scripted arguments. No real model chooses tools or arguments; this is reproducible task-chain success, not user-level task success with a model.
- Ten task scenarios are a small sample. Treat one failed scenario as 10 percentage points, not a stable rate.
- Four task scenarios fail only on assertion shape (as explained above); the first-run task number is published as measured.
- The set mixes six languages and role profiles, but the author is one model; it is blind only in the frozen-before-run sense, not in a human-user panel sense.
- Code Mode results are measured separately in R218 / G2 and are not part of this set.
- No version bump, no new MCP tools, no threshold or ranking change, and no existing control set edit.
