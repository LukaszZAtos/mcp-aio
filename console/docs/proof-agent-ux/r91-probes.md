# R91 collision probes outside control1-control12

Source: scripts/agent-ux-r91-probes.json (SHA-256 a521d8424cdedfff43fa869d302575d7f643cb4d453c7dfa1aa18a4e8f3ed89c). These 24 probes are on intent collisions around large results/artifacts and agent feedback, are not part of control1-control12 and are not listed in controlSets. Informational measurement only.

## First probe run (blind baseline)

Queries: 24 | top-1: 0.667 | top-3: 0.667 | MRR: 0.667 | no-tool: 0/2 | misses: 8

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 4 | 0.750 | 0.750 | 0.750 |
| lang pl | 4 | 1.000 | 1.000 | 1.000 |
| lang de | 4 | 0.750 | 0.750 | 0.750 |
| lang es | 4 | 0.250 | 0.250 | 0.250 |
| lang fr | 4 | 0.500 | 0.500 | 0.500 |
| lang uk | 4 | 0.750 | 0.750 | 0.750 |

Status: informational probe run; top-1 0.667 (16/24), 8 misses. No tuning before this run.

### First-run misses

| ID | Lang | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | ---: | --- |
| r91-04 | en | show recent agent feedback reports in the console |  | — | submit_feedback, agent_efficiency_audit_report, agent_list |
| r91-10 | de | hol die komplette antwort der http-anfrage ohne kürzung | http_request | — |  |
| r91-13 | es | lee el artefacto de salida y dame las líneas 100 a 200 | artifact_read | — |  |
| r91-15 | es | envía una opinión sobre el resultado del agente | submit_feedback | — | agent_create, agent_command_send, agent_inbox |
| r91-16 | es | muestra los informes de feedback de los agentes en la consola |  | — | submit_feedback, agent_efficiency_audit_report, dojo_task_prioritizer_record_rl_feedback |
| r91-17 | fr | cherche le mot erreur dans l'artefact de sortie | artifact_grep | — |  |
| r91-19 | fr | envoie un retour sur ce résultat à l'équipe | submit_feedback | — | agent_create, agent_command_send, agent_inbox |
| r91-21 | uk | покажи список артефактів великого виводу | artifact_list | — |  |

## After-fix probe rerun

Queries: 24 | top-1: 1.000 | top-3: 1.000 | MRR: 1.000 | no-tool: 2/2 | misses: 0

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 4 | 1.000 | 1.000 | 1.000 |
| lang pl | 4 | 1.000 | 1.000 | 1.000 |
| lang de | 4 | 1.000 | 1.000 | 1.000 |
| lang es | 4 | 1.000 | 1.000 | 1.000 |
| lang fr | 4 | 1.000 | 1.000 | 1.000 |
| lang uk | 4 | 1.000 | 1.000 | 1.000 |

Status: informational probe rerun; top-1 1.000 (24/24), top-3 1.000, MRR 1.000, 0 misses.

### After-fix misses

| ID | Lang | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | ---: | --- |
| — | — | no misses | — | — | — |
