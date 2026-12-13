# Console widths, measured in Chromium

Every navigation section of the operator console, at four widths and in two
languages, rendered in real Chromium. The run boots the built console on a free
port with an `AGENT_ENV_HOME` outside the repository and signs in with the UI
token. It repeats with:

```
npx tsx scripts/i18n-widths.mts
```

`overflow` is `document.documentElement.scrollWidth - window.innerWidth`, rounded.
`winowajca` (the culprit) is the widest element that crosses the right edge and
that no scroll container clips.

Run of 2026-12-13T16:11:01.610Z: 38 routes x 375/768/1440/2560 px x en/pl in Chromium 141.0.7390.37.

Overflow: **0** of 304 measurements read over 0 px.
Polish in English: **5852** letters on 31 routes (8 routes read clean).

| Trasa | Szerokość | Język | Overflow px | Winowajca |
| --- | ---: | --- | ---: | --- |
| `overview` | 375 | en | 0 | — |
| `overview` | 768 | en | 0 | — |
| `overview` | 1440 | en | 0 | — |
| `overview` | 2560 | en | 0 | — |
| `product` | 375 | en | 0 | — |
| `product` | 768 | en | 0 | — |
| `product` | 1440 | en | 0 | — |
| `product` | 2560 | en | 0 | — |
| `agent-efficiency` | 375 | en | 0 | — |
| `agent-efficiency` | 768 | en | 0 | — |
| `agent-efficiency` | 1440 | en | 0 | — |
| `agent-efficiency` | 2560 | en | 0 | — |
| `agent-setup` | 375 | en | 0 | — |
| `agent-setup` | 768 | en | 0 | — |
| `agent-setup` | 1440 | en | 0 | — |
| `agent-setup` | 2560 | en | 0 | — |
| `agents` | 375 | en | 0 | — |
| `agents` | 768 | en | 0 | — |
| `agents` | 1440 | en | 0 | — |
| `agents` | 2560 | en | 0 | — |
| `inference` | 375 | en | 0 | — |
| `inference` | 768 | en | 0 | — |
| `inference` | 1440 | en | 0 | — |
| `inference` | 2560 | en | 0 | — |
| `workflows` | 375 | en | 0 | — |
| `workflows` | 768 | en | 0 | — |
| `workflows` | 1440 | en | 0 | — |
| `workflows` | 2560 | en | 0 | — |
| `prompts` | 375 | en | 0 | — |
| `prompts` | 768 | en | 0 | — |
| `prompts` | 1440 | en | 0 | — |
| `prompts` | 2560 | en | 0 | — |
| `mcp-catalog` | 375 | en | 0 | — |
| `mcp-catalog` | 768 | en | 0 | — |
| `mcp-catalog` | 1440 | en | 0 | — |
| `mcp-catalog` | 2560 | en | 0 | — |
| `mcp-fleet` | 375 | en | 0 | — |
| `mcp-fleet` | 768 | en | 0 | — |
| `mcp-fleet` | 1440 | en | 0 | — |
| `mcp-fleet` | 2560 | en | 0 | — |
| `dojo` | 375 | en | 0 | — |
| `dojo` | 768 | en | 0 | — |
| `dojo` | 1440 | en | 0 | — |
| `dojo` | 2560 | en | 0 | — |
| `brainstorming` | 375 | en | 0 | — |
| `brainstorming` | 768 | en | 0 | — |
| `brainstorming` | 1440 | en | 0 | — |
| `brainstorming` | 2560 | en | 0 | — |
| `coordination-hub` | 375 | en | 0 | — |
| `coordination-hub` | 768 | en | 0 | — |
| `coordination-hub` | 1440 | en | 0 | — |
| `coordination-hub` | 2560 | en | 0 | — |
| `orchestrator` | 375 | en | 0 | — |
| `orchestrator` | 768 | en | 0 | — |
| `orchestrator` | 1440 | en | 0 | — |
| `orchestrator` | 2560 | en | 0 | — |
| `collaboration` | 375 | en | 0 | — |
| `collaboration` | 768 | en | 0 | — |
| `collaboration` | 1440 | en | 0 | — |
| `collaboration` | 2560 | en | 0 | — |
| `interaction-log` | 375 | en | 0 | — |
| `interaction-log` | 768 | en | 0 | — |
| `interaction-log` | 1440 | en | 0 | — |
| `interaction-log` | 2560 | en | 0 | — |
| `dojo-scheduler` | 375 | en | 0 | — |
| `dojo-scheduler` | 768 | en | 0 | — |
| `dojo-scheduler` | 1440 | en | 0 | — |
| `dojo-scheduler` | 2560 | en | 0 | — |
| `timeline` | 375 | en | 0 | — |
| `timeline` | 768 | en | 0 | — |
| `timeline` | 1440 | en | 0 | — |
| `timeline` | 2560 | en | 0 | — |
| `batches` | 375 | en | 0 | — |
| `batches` | 768 | en | 0 | — |
| `batches` | 1440 | en | 0 | — |
| `batches` | 2560 | en | 0 | — |
| `approvals` | 375 | en | 0 | — |
| `approvals` | 768 | en | 0 | — |
| `approvals` | 1440 | en | 0 | — |
| `approvals` | 2560 | en | 0 | — |
| `sandboxes` | 375 | en | 0 | — |
| `sandboxes` | 768 | en | 0 | — |
| `sandboxes` | 1440 | en | 0 | — |
| `sandboxes` | 2560 | en | 0 | — |
| `git` | 375 | en | 0 | — |
| `git` | 768 | en | 0 | — |
| `git` | 1440 | en | 0 | — |
| `git` | 2560 | en | 0 | — |
| `database` | 375 | en | 0 | — |
| `database` | 768 | en | 0 | — |
| `database` | 1440 | en | 0 | — |
| `database` | 2560 | en | 0 | — |
| `automations` | 375 | en | 0 | — |
| `automations` | 768 | en | 0 | — |
| `automations` | 1440 | en | 0 | — |
| `automations` | 2560 | en | 0 | — |
| `skills` | 375 | en | 0 | — |
| `skills` | 768 | en | 0 | — |
| `skills` | 1440 | en | 0 | — |
| `skills` | 2560 | en | 0 | — |
| `skill-matrix` | 375 | en | 0 | — |
| `skill-matrix` | 768 | en | 0 | — |
| `skill-matrix` | 1440 | en | 0 | — |
| `skill-matrix` | 2560 | en | 0 | — |
| `training` | 375 | en | 0 | — |
| `training` | 768 | en | 0 | — |
| `training` | 1440 | en | 0 | — |
| `training` | 2560 | en | 0 | — |
| `heatmap` | 375 | en | 0 | — |
| `heatmap` | 768 | en | 0 | — |
| `heatmap` | 1440 | en | 0 | — |
| `heatmap` | 2560 | en | 0 | — |
| `health` | 375 | en | 0 | — |
| `health` | 768 | en | 0 | — |
| `health` | 1440 | en | 0 | — |
| `health` | 2560 | en | 0 | — |
| `reflections` | 375 | en | 0 | — |
| `reflections` | 768 | en | 0 | — |
| `reflections` | 1440 | en | 0 | — |
| `reflections` | 2560 | en | 0 | — |
| `graph` | 375 | en | 0 | — |
| `graph` | 768 | en | 0 | — |
| `graph` | 1440 | en | 0 | — |
| `graph` | 2560 | en | 0 | — |
| `memory-fusion` | 375 | en | 0 | — |
| `memory-fusion` | 768 | en | 0 | — |
| `memory-fusion` | 1440 | en | 0 | — |
| `memory-fusion` | 2560 | en | 0 | — |
| `workspace` | 375 | en | 0 | — |
| `workspace` | 768 | en | 0 | — |
| `workspace` | 1440 | en | 0 | — |
| `workspace` | 2560 | en | 0 | — |
| `cloudflare` | 375 | en | 0 | — |
| `cloudflare` | 768 | en | 0 | — |
| `cloudflare` | 1440 | en | 0 | — |
| `cloudflare` | 2560 | en | 0 | — |
| `access` | 375 | en | 0 | — |
| `access` | 768 | en | 0 | — |
| `access` | 1440 | en | 0 | — |
| `access` | 2560 | en | 0 | — |
| `optimization-journal` | 375 | en | 0 | — |
| `optimization-journal` | 768 | en | 0 | — |
| `optimization-journal` | 1440 | en | 0 | — |
| `optimization-journal` | 2560 | en | 0 | — |
| `cost-attribution` | 375 | en | 0 | — |
| `cost-attribution` | 768 | en | 0 | — |
| `cost-attribution` | 1440 | en | 0 | — |
| `cost-attribution` | 2560 | en | 0 | — |
| `knowledge-vault` | 375 | en | 0 | — |
| `knowledge-vault` | 768 | en | 0 | — |
| `knowledge-vault` | 1440 | en | 0 | — |
| `knowledge-vault` | 2560 | en | 0 | — |
| `overview` | 375 | pl | 0 | — |
| `overview` | 768 | pl | 0 | — |
| `overview` | 1440 | pl | 0 | — |
| `overview` | 2560 | pl | 0 | — |
| `product` | 375 | pl | 0 | — |
| `product` | 768 | pl | 0 | — |
| `product` | 1440 | pl | 0 | — |
| `product` | 2560 | pl | 0 | — |
| `agent-efficiency` | 375 | pl | 0 | — |
| `agent-efficiency` | 768 | pl | 0 | — |
| `agent-efficiency` | 1440 | pl | 0 | — |
| `agent-efficiency` | 2560 | pl | 0 | — |
| `agent-setup` | 375 | pl | 0 | — |
| `agent-setup` | 768 | pl | 0 | — |
| `agent-setup` | 1440 | pl | 0 | — |
| `agent-setup` | 2560 | pl | 0 | — |
| `agents` | 375 | pl | 0 | — |
| `agents` | 768 | pl | 0 | — |
| `agents` | 1440 | pl | 0 | — |
| `agents` | 2560 | pl | 0 | — |
| `inference` | 375 | pl | 0 | — |
| `inference` | 768 | pl | 0 | — |
| `inference` | 1440 | pl | 0 | — |
| `inference` | 2560 | pl | 0 | — |
| `workflows` | 375 | pl | 0 | — |
| `workflows` | 768 | pl | 0 | — |
| `workflows` | 1440 | pl | 0 | — |
| `workflows` | 2560 | pl | 0 | — |
| `prompts` | 375 | pl | 0 | — |
| `prompts` | 768 | pl | 0 | — |
| `prompts` | 1440 | pl | 0 | — |
| `prompts` | 2560 | pl | 0 | — |
| `mcp-catalog` | 375 | pl | 0 | — |
| `mcp-catalog` | 768 | pl | 0 | — |
| `mcp-catalog` | 1440 | pl | 0 | — |
| `mcp-catalog` | 2560 | pl | 0 | — |
| `mcp-fleet` | 375 | pl | 0 | — |
| `mcp-fleet` | 768 | pl | 0 | — |
| `mcp-fleet` | 1440 | pl | 0 | — |
| `mcp-fleet` | 2560 | pl | 0 | — |
| `dojo` | 375 | pl | 0 | — |
| `dojo` | 768 | pl | 0 | — |
| `dojo` | 1440 | pl | 0 | — |
| `dojo` | 2560 | pl | 0 | — |
| `brainstorming` | 375 | pl | 0 | — |
| `brainstorming` | 768 | pl | 0 | — |
| `brainstorming` | 1440 | pl | 0 | — |
| `brainstorming` | 2560 | pl | 0 | — |
| `coordination-hub` | 375 | pl | 0 | — |
| `coordination-hub` | 768 | pl | 0 | — |
| `coordination-hub` | 1440 | pl | 0 | — |
| `coordination-hub` | 2560 | pl | 0 | — |
| `orchestrator` | 375 | pl | 0 | — |
| `orchestrator` | 768 | pl | 0 | — |
| `orchestrator` | 1440 | pl | 0 | — |
| `orchestrator` | 2560 | pl | 0 | — |
| `collaboration` | 375 | pl | 0 | — |
| `collaboration` | 768 | pl | 0 | — |
| `collaboration` | 1440 | pl | 0 | — |
| `collaboration` | 2560 | pl | 0 | — |
| `interaction-log` | 375 | pl | 0 | — |
| `interaction-log` | 768 | pl | 0 | — |
| `interaction-log` | 1440 | pl | 0 | — |
| `interaction-log` | 2560 | pl | 0 | — |
| `dojo-scheduler` | 375 | pl | 0 | — |
| `dojo-scheduler` | 768 | pl | 0 | — |
| `dojo-scheduler` | 1440 | pl | 0 | — |
| `dojo-scheduler` | 2560 | pl | 0 | — |
| `timeline` | 375 | pl | 0 | — |
| `timeline` | 768 | pl | 0 | — |
| `timeline` | 1440 | pl | 0 | — |
| `timeline` | 2560 | pl | 0 | — |
| `batches` | 375 | pl | 0 | — |
| `batches` | 768 | pl | 0 | — |
| `batches` | 1440 | pl | 0 | — |
| `batches` | 2560 | pl | 0 | — |
| `approvals` | 375 | pl | 0 | — |
| `approvals` | 768 | pl | 0 | — |
| `approvals` | 1440 | pl | 0 | — |
| `approvals` | 2560 | pl | 0 | — |
| `sandboxes` | 375 | pl | 0 | — |
| `sandboxes` | 768 | pl | 0 | — |
| `sandboxes` | 1440 | pl | 0 | — |
| `sandboxes` | 2560 | pl | 0 | — |
| `git` | 375 | pl | 0 | — |
| `git` | 768 | pl | 0 | — |
| `git` | 1440 | pl | 0 | — |
| `git` | 2560 | pl | 0 | — |
| `database` | 375 | pl | 0 | — |
| `database` | 768 | pl | 0 | — |
| `database` | 1440 | pl | 0 | — |
| `database` | 2560 | pl | 0 | — |
| `automations` | 375 | pl | 0 | — |
| `automations` | 768 | pl | 0 | — |
| `automations` | 1440 | pl | 0 | — |
| `automations` | 2560 | pl | 0 | — |
| `skills` | 375 | pl | 0 | — |
| `skills` | 768 | pl | 0 | — |
| `skills` | 1440 | pl | 0 | — |
| `skills` | 2560 | pl | 0 | — |
| `skill-matrix` | 375 | pl | 0 | — |
| `skill-matrix` | 768 | pl | 0 | — |
| `skill-matrix` | 1440 | pl | 0 | — |
| `skill-matrix` | 2560 | pl | 0 | — |
| `training` | 375 | pl | 0 | — |
| `training` | 768 | pl | 0 | — |
| `training` | 1440 | pl | 0 | — |
| `training` | 2560 | pl | 0 | — |
| `heatmap` | 375 | pl | 0 | — |
| `heatmap` | 768 | pl | 0 | — |
| `heatmap` | 1440 | pl | 0 | — |
| `heatmap` | 2560 | pl | 0 | — |
| `health` | 375 | pl | 0 | — |
| `health` | 768 | pl | 0 | — |
| `health` | 1440 | pl | 0 | — |
| `health` | 2560 | pl | 0 | — |
| `reflections` | 375 | pl | 0 | — |
| `reflections` | 768 | pl | 0 | — |
| `reflections` | 1440 | pl | 0 | — |
| `reflections` | 2560 | pl | 0 | — |
| `graph` | 375 | pl | 0 | — |
| `graph` | 768 | pl | 0 | — |
| `graph` | 1440 | pl | 0 | — |
| `graph` | 2560 | pl | 0 | — |
| `memory-fusion` | 375 | pl | 0 | — |
| `memory-fusion` | 768 | pl | 0 | — |
| `memory-fusion` | 1440 | pl | 0 | — |
| `memory-fusion` | 2560 | pl | 0 | — |
| `workspace` | 375 | pl | 0 | — |
| `workspace` | 768 | pl | 0 | — |
| `workspace` | 1440 | pl | 0 | — |
| `workspace` | 2560 | pl | 0 | — |
| `cloudflare` | 375 | pl | 0 | — |
| `cloudflare` | 768 | pl | 0 | — |
| `cloudflare` | 1440 | pl | 0 | — |
| `cloudflare` | 2560 | pl | 0 | — |
| `access` | 375 | pl | 0 | — |
| `access` | 768 | pl | 0 | — |
| `access` | 1440 | pl | 0 | — |
| `access` | 2560 | pl | 0 | — |
| `optimization-journal` | 375 | pl | 0 | — |
| `optimization-journal` | 768 | pl | 0 | — |
| `optimization-journal` | 1440 | pl | 0 | — |
| `optimization-journal` | 2560 | pl | 0 | — |
| `cost-attribution` | 375 | pl | 0 | — |
| `cost-attribution` | 768 | pl | 0 | — |
| `cost-attribution` | 1440 | pl | 0 | — |
| `cost-attribution` | 2560 | pl | 0 | — |
| `knowledge-vault` | 375 | pl | 0 | — |
| `knowledge-vault` | 768 | pl | 0 | — |
| `knowledge-vault` | 1440 | pl | 0 | — |
| `knowledge-vault` | 2560 | pl | 0 | — |

## Polish text still visible in English

| Trasa | Polskie litery | Polskie słowa |
| --- | ---: | ---: |
| `access` | 54 | 2 |
| `agent-efficiency` | 99 | 2 |
| `agent-setup` | 61 | 2 |
| `agents` | 0 | 0 |
| `approvals` | 0 | 2 |
| `automations` | 12 | 2 |
| `batches` | 0 | 2 |
| `brainstorming` | 104 | 2 |
| `cloudflare` | 0 | 0 |
| `collaboration` | 42 | 2 |
| `coordination-hub` | 0 | 2 |
| `cost-attribution` | 0 | 2 |
| `database` | 0 | 0 |
| `dojo` | 4 | 2 |
| `dojo-scheduler` | 0 | 0 |
| `git` | 6 | 2 |
| `graph` | 19 | 2 |
| `health` | 83 | 2 |
| `heatmap` | 143 | 2 |
| `inference` | 48 | 2 |
| `interaction-log` | 56 | 2 |
| `knowledge-vault` | 1 | 2 |
| `mcp-catalog` | 0 | 0 |
| `mcp-fleet` | 0 | 2 |
| `memory-fusion` | 87 | 2 |
| `optimization-journal` | 44 | 2 |
| `orchestrator` | 9 | 2 |
| `overview` | 133 | 2 |
| `product` | 0 | 0 |
| `prompts` | 0 | 2 |
| `reflections` | 72 | 2 |
| `sandboxes` | 42 | 2 |
| `skill-matrix` | 61 | 2 |
| `skills` | 59 | 2 |
| `timeline` | 101 | 2 |
| `training` | 81 | 2 |
| `workflows` | 55 | 2 |
| `workspace` | 0 | 0 |

Screenshots: `docs/proof-i18n/shots/<trasa>-<lang>-<szerokość>.png`.
