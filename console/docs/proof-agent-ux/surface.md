# Tool surface (R2): before and after

Generated from the real `tools/list` on `/mcp?profile=full` (382 tools) by
`scripts/agent-ux-bench.mts`; the R0 snapshot is `baseline.json` / `baseline.md`,
the R1 gateway report is archived in `gateway.json` history, and the current
run is `gateway.json` / `gateway.md`.

## Before / after

| Metric | R0 | R1 | R2 |
| --- | ---: | ---: | ---: |
| Tools in `full` | 364 | 364 | 364 |
| Tools with description | 364 | 364 | 364 |
| Descriptions shorter than 120 chars | 111 | 111 | **0** |
| Descriptions with no use/return cue | 228 | 228 | **0** |
| Descriptions longer than 350 chars | 33 | 33 | **0** |
| Description chars (sum / average) | 67,570 / 185.6 | 68,283 / 187.6 | **54,289 / 149.1** |
| Tools with more than 8 top-level parameters | 32 | 32 | **0** |
| Maximum top-level parameters | 15 | 15 | **8** |
| Tools with `outputSchema` | 20 | 20 | **40** |
| Potential duplicate pairs | 27 | 27 | **27** (all documented as distinct) |
| Tools missing `title` / `description` / annotation hints | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

The 27 duplicate pairs are all distinct operations. No pair was merged, so no
deprecated alias is registered and no old tool name is removed.

## Descriptions

Every tool description now follows one English pattern, generated at
registration time by `agent-env-mcp-server/src/lib/tool-surface.ts`:

1. what the tool does (the tool-specific core);
2. `When to use:` the action class and an alternative tool, with `not other
   tasks` or `related tasks ... not this tool` for the sibling pairs;
3. `Returns:` the result shape or `outputSchema`;
4. `Side effects:` `read-only`, `write; changes state`, `write or external
   call` or `destructive write`.

All descriptions are within the 120-350 character range enforced by the test
guard (average 149.1), 4 sentences, with no marketing language. Total
description text fell by 13,994 characters against R1, so the `full` profile
token count also fell even though 20 new output schemas were added.

### Example of a good description

`memory_get`:

```text
Retrieve the full value. When to use: read data; not other tasks (use memory_set). Returns: outputSchema. Side effects: read-only.
```

## Parameter folding

All 32 entries that had more than eight top-level parameters now keep at most
eight top-level fields. Required fields stay at the top when they fit; optional
fields (and required fields beyond the seventh) move into an `options` object.
The handler normalizes `options` back to the flat shape before the original
zod schema validates, so old flat calls and new `options` calls both work.

Example (`outcome_record`): `{ outcome: "success", options: { source: "manual",
kind: "deploy" } }` and the legacy `{ outcome: "success", source: "manual",
kind: "deploy" }` both store the same record. The new test calls both forms on
a live `/mcp` endpoint.

## Output schemas

The original 20 structured tools stay in `agent-env-mcp-server/src/lib/output-schemas.ts`. R2 adds 20
concise schemas for the most-used tools that did not have one (selected from
the test, bench and query usage count):

`tool_search`, `fs_read`, `fs_grep`, `env_overview`, `pr_create`,
`test_detect`, `test_run`, `test_failures`, `http_request`, `outcome_record`,
`outcome_query`, `route_receipt`, `model_route`, `db_execute`, `deploy_plan`,
`deploy_run`, `audit_verify`, `audit_bundle`, `product_metrics`, `skill_promote`.

They list only the result's key fields and never repeat `inputSchema`.
`tool_dispatch`, `code_mode_exec` and `sandbox_exec` stay text-first: they have
custom result envelopes (`input_required` confirmation, code-mode payload or
refusal) that do not always carry a JSON object result.

## Merged pairs and rationale

**Merged: 0 pairs.** Each of the 27 name-similar pairs is a different
operation (single execution vs run history, record vs report, read vs write,
create vs delete, analyze vs apply). Merging any of them would change what an
existing caller expects. Instead both descriptions name the sibling and the
difference.

## Differences: X vs Y

| X | Y | Difference |
| --- | --- | --- |
| `workflow_run` | `workflow_runs` | Executes one saved workflow vs lists past executions. |
| `cost_attribution_record` | `cost_attribution_report` | Logs one usage entry vs aggregates all entries. |
| `agent_state` | `agent_stats` | Explains state names vs returns fleet metrics and timelines. |
| `memory_get` | `memory_set` | Reads one note vs writes or appends one. |
| `ai_provider_list` | `ai_provider_test` | Lists configured providers vs sends a live ping to one. |
| `auto_compliance_auditor_scan` | `auto_compliance_auditor_status` | Runs a new scan vs returns the current report and daemon state. |
| `ephemeral_memory_sweeper_scan` | `ephemeral_memory_sweeper_sweep` | Scores archive candidates only vs archives them. |
| `dojo_skill_suggestion_analyze` | `dojo_skill_suggestion_apply` | Suggests skills and tools vs pulls and installs them. |
| `mcp_universal_registry_query` | `mcp_universal_registry_verify` | Searches and ranks entries vs audits or promotes one. |
| `mcp_universal_registry_pull` | `mcp_universal_registry_query` | Imports entries with dependencies vs only searches and ranks. |
| `knowledge_vault_get` | `knowledge_vault_list` | Reads one entry vs returns summaries of all entries. |
| `agent_health_guardian_logs` | `agent_health_guardian_scan` | Returns stored logs vs runs a fresh health check. |
| `agent_brainstorming_list_boards` | `agent_brainstorming_upsert_board` | Lists boards vs writes one board. |
| `reflection_grounded_list` | `reflection_grounded_save` | Reads reflections vs stores one. |
| `skill_delete` | `skill_demote` | Removes the skill and snapshots vs lowers its status but keeps it. |
| `mcp_plugin_scaffold_generate` | `mcp_plugin_scaffold_templates` | Creates files vs lists available templates. |
| `agent_blackboard_query` | `agent_blackboard_upsert` | Reads entries vs writes one entry. |
| `dojo_drift_detector_reanchor` | `dojo_drift_detector_report` | Changes the anchor vs only reports drift. |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_inject` | Stores an artifact vs compiles stored artifacts into a prompt. |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_list` | Stores an artifact vs returns stored grounders. |
| `dojo_intake_grounder_inject` | `dojo_intake_grounder_list` | Compiles a prompt block vs lists artifacts and pin state. |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_scan` | Brings one node back vs only scores candidates. |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_sweep` | Restores one node vs archives nodes. |
| `browser_session_close` | `browser_sessions_list` | Terminates one session vs lists open sessions. |
| `mcp_universal_registry_register` | `mcp_universal_registry_verify` | Publishes a new entry vs audits or promotes an existing one. |
| `dojo_schedule_create` | `dojo_schedule_delete` | Adds a background schedule vs removes one. |
| `mcp_bridge_add` | `mcp_bridge_call` | Registers an external server vs invokes a tool on a registered server. |

## Token cost per profile

Token estimate is `ceil(chars / 4)` from the whole `tools/list` JSON, the same
method as R0.

| Profile | R0 | R1 | R2 | R2 vs R1 |
| --- | ---: | ---: | ---: | ---: |
| `gateway` | 1,097 | 1,336 | **1,108** | -228 |
| `minimal` | 7,380 | 7,502 | 7,838 | +336 |
| `coding` | 14,983 | 14,983 | 15,367 | +384 |
| `orchestrator` | 20,996 | 20,996 | 21,601 | +605 |
| `research` | 59,206 | 59,329 | 59,648 | +319 |
| `ops` | 76,324 | 76,324 | 75,209 | -1,115 |
| `full` | 124,302 | 124,541 | **123,745** | **-796** |

`full` and `ops` fell because long descriptions were compressed and all
descriptions stay within 350 chars. Smaller profiles rose because their
previously short descriptions now carry the required sections; `gateway` and
`full` are below R1.

## `tool_search` regression check

The benchmark query set is unchanged (60 commands, 30 PL and 30 EN).

| Set | Top-1 R1 | Top-1 R2 | Top-3 R1 | Top-3 R2 | MRR R1 | MRR R2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 78.3% | **81.7%** | 95.0% | **95.0%** | 0.864 | **0.880** |
| PL | 83.3% | **86.7%** | 96.7% | **96.7%** | 0.894 | **0.910** |
| EN | 73.3% | **76.7%** | 93.3% | **93.3%** | 0.833 | **0.850** |

Zero-result queries remain 0. Gates pass: top-3 >= 90% and MRR >= 0.8.

## Test guard

`tests/tool-surface.test.ts` reads the live full `tools/list` and fails with
tool names when any rule regresses: description length 120-350 and required
sections, top-level parameters <= 8, all 27 pairs documented with sibling names
in both descriptions, deprecated aliases marked, complete annotations, titles,
at least 40 `outputSchema` tools, and both nested `options` and legacy flat
calls on a folded tool. It is part of `npm test`. Thresholds are fixed at the
R2 values and must not be lowered.
