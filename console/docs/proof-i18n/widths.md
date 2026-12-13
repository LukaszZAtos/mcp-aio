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

Run of 2026-12-13T17:31:38.630Z: 38 routes x 375/768/1440/2560 px x en in Chromium 141.0.7390.37.

Overflow: **0** of 152 measurements read over 0 px.
Polish in English: **4413** Polish words and **744** letters on 35 routes (3 routes read clean).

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

## Polish text still visible in English

| Trasa | Polskie litery | Polskie słowa |
| --- | ---: | ---: |
| `access` | 0 | 13 |
| `agent-efficiency` | 0 | 23 |
| `agent-setup` | 0 | 8 |
| `agents` | 0 | 0 |
| `approvals` | 0 | 19 |
| `automations` | 0 | 4 |
| `batches` | 0 | 5 |
| `brainstorming` | 0 | 43 |
| `cloudflare` | 0 | 5 |
| `collaboration` | 0 | 0 |
| `coordination-hub` | 0 | 54 |
| `cost-attribution` | 0 | 45 |
| `database` | 0 | 4 |
| `dojo` | 0 | 0 |
| `dojo-scheduler` | 0 | 1 |
| `git` | 76 | 145 |
| `graph` | 3 | 20 |
| `health` | 0 | 8 |
| `heatmap` | 0 | 14 |
| `inference` | 0 | 24 |
| `interaction-log` | 0 | 5 |
| `knowledge-vault` | 0 | 18 |
| `mcp-catalog` | 0 | 12 |
| `mcp-fleet` | 0 | 64 |
| `memory-fusion` | 0 | 20 |
| `optimization-journal` | 0 | 37 |
| `orchestrator` | 8 | 51 |
| `overview` | 2 | 57 |
| `product` | 0 | 1 |
| `prompts` | 0 | 17 |
| `reflections` | 36 | 73 |
| `sandboxes` | 0 | 15 |
| `skill-matrix` | 0 | 60 |
| `skills` | 0 | 34 |
| `timeline` | 61 | 144 |
| `training` | 0 | 30 |
| `workflows` | 0 | 24 |
| `workspace` | 0 | 7 |

Screenshots: `docs/proof-i18n/shots/<trasa>-<lang>-<szerokość>.png`.
