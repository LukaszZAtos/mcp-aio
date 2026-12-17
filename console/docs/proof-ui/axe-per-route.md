# axe per route, console 0.1.46

Two runs of the same script on the same demo data and the same 42 routes:
0.1.45 at `1e5ff81` and this one. `AXE_THEME=all` reads every palette, no
rule is filtered and no route is skipped.

Start point: [`density-after.md`](density-after.md) of 0.1.45, the audit that
first listed these nodes. The 0.1.45 nodes per palette, route and rule are in
[`axe-baseline-0.1.45.json`](axe-baseline-0.1.45.json); 0.1.46 nodes are in
[`axe.json`](axe.json) and `axe-<theme>.json`.

## Per rule, eight palettes

| Rule | 0.1.45 nodes | 0.1.46 nodes |
| --- | ---: | ---: |
| `color-contrast` | 249 | 0 |
| `label` | 140 | 0 |
| `select-name` | 78 | 0 |
| `label-content-name-mismatch` | 73 | 0 |
| `landmark-unique` | 64 | 0 |
| `scrollable-region-focusable` | 40 | 0 |
| `nested-interactive` | 15 | 0 |
| `heading-order` | 8 | 0 |
| **Total** | **667** | **0** |

## Per palette, 42 routes

| Theme | 0.1.45 nodes | 0.1.46 nodes |
| --- | ---: | ---: |
| `contrast` | 70 | 0 |
| `graphite` | 70 | 0 |
| `nord` | 134 | 0 |
| `paper` | 75 | 0 |
| `pastel` | 80 | 0 |
| `phosphor` | 53 | 0 |
| `sand` | 86 | 0 |
| `solarized` | 99 | 0 |

## Per route, 42 routes


`default` is the phosphor palette, the one a new operator sees first.
`all eight` sums the nodes in every palette.

| Route | 0.1.45 default | 0.1.45 all eight | Rules that failed in 0.1.45 | 0.1.46 all eight |
| --- | ---: | ---: | --- | ---: |
| `overview` | 0 | 0 | — | 0 |
| `product` | 0 | 5 | `color-contrast` | 0 |
| `agent-efficiency` | 6 | 48 | `color-contrast`, `label` | 0 |
| `agent-setup` | 0 | 63 | `color-contrast`, `label`, `select-name` | 0 |
| `agents` | 0 | 0 | — | 0 |
| `inference` | 0 | 0 | — | 0 |
| `workflows` | 1 | 69 | `color-contrast`, `label-content-name-mismatch`, `landmark-unique`, `nested-interactive` | 0 |
| `prompts` | 2 | 16 | `landmark-unique`, `scrollable-region-focusable` | 0 |
| `mcp-catalog` | 0 | 0 | — | 0 |
| `mcp-fleet` | 1 | 34 | `color-contrast`, `scrollable-region-focusable` | 0 |
| `dojo` | 1 | 22 | `color-contrast` | 0 |
| `brainstorming` | 1 | 10 | `color-contrast` | 0 |
| `coordination-hub` | 0 | 18 | `color-contrast` | 0 |
| `orchestrator` | 6 | 48 | `color-contrast` | 0 |
| `collaboration` | 1 | 8 | `color-contrast` | 0 |
| `interaction-log` | 0 | 0 | — | 0 |
| `dojo-scheduler` | 0 | 0 | — | 0 |
| `timeline` | 0 | 0 | — | 0 |
| `batches` | 2 | 16 | `color-contrast`, `landmark-unique` | 0 |
| `approvals` | 1 | 8 | `color-contrast` | 0 |
| `sandboxes` | 2 | 16 | `label`, `select-name` | 0 |
| `git` | 0 | 8 | `color-contrast` | 0 |
| `database` | 0 | 0 | — | 0 |
| `automations` | 0 | 0 | — | 0 |
| `skills-evals` | 0 | 0 | — | 0 |
| `skill-matrix` | 1 | 8 | `scrollable-region-focusable` | 0 |
| `training` | 0 | 5 | `color-contrast` | 0 |
| `agent-ux-eval` | 0 | 0 | — | 0 |
| `quality` | 0 | 0 | — | 0 |
| `learning` | 0 | 0 | — | 0 |
| `search` | 0 | 0 | — | 0 |
| `feedback` | 0 | 0 | — | 0 |
| `consents` | 0 | 0 | — | 0 |
| `discovery` | 0 | 0 | — | 0 |
| `deliveries` | 0 | 0 | — | 0 |
| `call-health` | 0 | 0 | — | 0 |
| `costs` | 0 | 0 | — | 0 |
| `skills` | 2 | 16 | `landmark-unique`, `scrollable-region-focusable` | 0 |
| `audit` | 0 | 0 | — | 0 |
| `heatmap` | 3 | 24 | `label-content-name-mismatch`, `landmark-unique` | 0 |
| `health` | 0 | 0 | — | 0 |
| `reflections` | 1 | 8 | `landmark-unique` | 0 |
| `graph` | 1 | 15 | `label-content-name-mismatch` | 0 |
| `memory-fusion` | 2 | 17 | `color-contrast`, `landmark-unique`, `nested-interactive` | 0 |
| `workspace` | 2 | 16 | `select-name`, `heading-order` | 0 |
| `cloudflare` | 1 | 8 | `landmark-unique` | 0 |
| `access` | 1 | 12 | `color-contrast`, `select-name` | 0 |
| `optimization-journal` | 0 | 0 | — | 0 |
| `cost-attribution` | 14 | 141 | `color-contrast`, `label`, `select-name`, `scrollable-region-focusable` | 0 |
| `knowledge-vault` | 1 | 8 | `select-name` | 0 |

