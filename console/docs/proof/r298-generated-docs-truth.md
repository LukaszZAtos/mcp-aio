# R298 — generated docs follow the measured snapshot (proof)

Date: 2026-12-19. Version stays 0.1.72; 385 tools in 52 groups, 88 test suites, 7 client profiles, 20 hosts, 6 languages. No threshold, query set, frozen probe file, `eval.json` hand edit, `runtime.ts`, git tool, console route, workflow, `context-cost-check.mts` or conformance baseline change. `console/p3/` was not touched.

## Cause

`markdownToolDiscoveryReport` in `console/scripts/lib/tool-discovery-eval.mts` wrote the control paragraphs as static strings. The `control9` paragraph said the after-fix result was `1.000`, while the fresh measured snapshot (`console/docs/proof-agent-ux/eval.json`, R295) recorded `top1 0.9833` (59/60), `top3 1`, `mrr 0.9917`, `noTool 6/6`, one miss. The same generated text goes to `console/docs/tool-discovery.md` and to `console/docs/proof-agent-ux/eval.md` through `markdownToolDiscoveryReport`.

## Change 1: prose reads the measured result object

`markdownToolDiscoveryReport(report, tasks, controls, thresholds)` now accepts the measured control reports and the configured thresholds from `console/scripts/agent-ux-eval.mts`. Both call sites (eval.md and tool-discovery.md writers) pass the same `controlReports` and `thresholds`.

Now read from the measured result:

- Query totals for `control1`–`control12` (from `metrics.total`).
- After-fix lines for `control4`–`control12`, including `top-1`, the hit fraction (`total - misses.length`/`total`), `top-3`, `MRR`, no-tool and the miss count (singular/plural).
- The compact `control11` / `control12` after-fix line in the "How to read the table" paragraph.
- The Accuracy table threshold column (`>= 0.90`, `>= 0.95`, `>= 0.93`, `>= 0.85`) from `thresholds.hardTop1Min`, `hardTop3Min`, `hardMrrMin`, `hardNoToolMin`.
- Task count in "End-to-end task cost (R15)" from `tasks.tasks.length`.
- In `console/scripts/agent-ux-eval.mts` eval.md assembly: the scenario count in the Console "Ocena" paragraph from `scenarioCount`; the literal `elicitation 6/6` was replaced by "the elicitation results".

## Change 2: sweep of literal numbers

| Generator / doc | Literal | Action |
| --- | --- | --- |
| `tool-discovery-eval.mts` control paragraphs | after-fix scores, query totals | bound to measured control metrics |
| `tool-discovery-eval.mts` accuracy table | hard thresholds | bound to configured thresholds |
| `tool-discovery-eval.mts` task section | "Five" tasks, "three" profiles | count bound to `tasks.tasks.length`; profile count replaced by profile names (a numeric profile count tripped `verify:docs` against the 7-profile fact) |
| `agent-ux-eval.mts` eval.md "Ocena" paragraph | `6/6`, `20` | `20` bound to `scenarioCount`; `6/6` replaced by "the elicitation results" |
| `tool-discovery-eval.mts` narrative | round names, first-run scores, probe scores (`r68`/`r80`), historical 376-tool count, step range 6-12, product limits | left static; covered by a new note: "Static historical text (round names, first-run and probe scores, the historical 376-tool count, task step ranges and product limits) was last reviewed 2026-12-19." |
| `markdownScaleReport`, `markdownHardReport`, `markdownControlReport` | measured values | already computed from the report objects; only static rule/formula prose remains |
| `generate-tool-search-quality.mts`, `generate-capability-map.mts`, `generate-usage-learning.mts`, `generate-tool-catalog.mts` | measured values | already built from report/facts files; no typed measured literals found |
| `scripts/check-facts.mjs` calculator evidence | discovery numbers | already generated from `eval.json` / `tasks.json` in R295 |

## Regeneration result

`cd console && npm run eval:agent-ux` exit 0:

```
EVAL control9 [measurement]: queries=60 top1=0.983 top3=1.000 mrr=0.992 noTool=6/6 misses=1
EVAL discovery: gateway top1=0.917 top3=1.000 mrr=0.951 invocations=38/42 avgTokens=2611 fullAvgTokens=137121 ratio=52.51x
PASS agent UX evaluation: 20 scenarios, all thresholds met
```

Both generated docs now contain:

```
control9 was rerun unchanged as an after-fix measurement: top-1 0.983 (59/60), top-3 1.000, MRR 0.992, no-tool 6/6, 1 miss.
```

`eval.json` changed only by regeneration from the same frozen sets (new `generatedAt`, trace scenario durations and trace store p50/p95/token counters; `control9` metrics unchanged: `0.9833`, `total 60`, `misses 1`, `mrr 0.9917`; all control, hard, discovery and accuracy numbers unchanged). No file matching `queries.json`, `.sha256`, config, threshold or yaml was changed.

## Change 3: guard in check:facts

`scripts/check-facts.mjs` now derives the expected control9 line from `eval.json` `controls[control9].report.metrics` and checks that both `console/docs/tool-discovery.md` and `console/docs/proof-agent-ux/eval.md` contain it, printing `ok control9 doc matches eval.json (0.983; 59/60)` or failing.

Hand edit shown once: changed the `tool-discovery.md` control9 line to `top-1 1.000 (60/60), ... 0 misses` and ran `MCP_AIO_DIR=. node scripts/check-facts.mjs`:

```
FAIL control9 doc tool-discovery.md control9 line does not match eval.json: expected "top-1 0.983 (59/60), top-3 1.000, MRR 0.992, no-tool 6/6, 1 miss"
```

exit 1. Restored the file; the same command printed `ok control9 doc matches eval.json (0.983; 59/60)` and exit 0.

## Gates

- `cd console && npm run eval:agent-ux`: exit 0 (output above).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0, guard passes; hand edit fails as shown.
- `cd console && npm run lint`: exit 0.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (first run caught the numeric profile count against the 7-profile fact; fixed to profile names, then passed). After the R296/R297 merge the only failure was `console/docs/site-captures.md` from R296; it passed again after the upstream `docs(ci): cite only committed capture files` fix.
- `cd console && npm run security:scan`: exit 0, `high=0`; refreshed `console/docs/proof-security/dependency-scan.md` for the scanned source lines added by R298.
- `cd console && npm test`: exit 0 on the final tree (88 suites, exit code recorded from the background run; the first foreground run hit the 5-minute command limit). An earlier background run failed in `tests/state.test.ts` at the lock-heartbeat JSON parse under full-suite load; the same suite passed alone (`state.test.ts: all checks passed`) and the full run passed on retry. No test code was changed.
