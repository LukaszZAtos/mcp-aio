# Benchmark and pin edge cases — proof

Date: 2026-12-27. Repository: `mcp-aio`, branch `main`.
Console version unchanged (`0.1.75`); this fix adds no tools (399 tools in 53
groups on current main).

## 1. Problems

- `SkillProvenanceStore.pinSkill`
  (`console/agent-env-mcp-server/src/lib/skill-provenance.ts`) wrote
  `state.pins[slug] = pin` on a plain object. For the allowed slug `__proto__`
  this invoked the prototype setter: the pin was returned to the caller but
  never appeared in `listPins`/`checkInstalledDrift` (and the JSON store lost
  it), so a signed skill could be installed without a durable pin.
- `renderLeaderboardMarkdown`
  (`console/agent-env-mcp-server/src/lib/model-benchmark.ts`) interpolated
  `modelId`, `provider` and scope values into Markdown table rows unfiltered.
  A `|` or newline broke the row and the document structure.

## 2. Fix

- `pinSkill` stores pins with `Object.defineProperty(state.pins, slug, {...})`,
  so reserved object keys behave like any other pin slug.
- `renderLeaderboardMarkdown` applies `markdownCell()` to model id, provider
  and scope values (`|` → `\|`, CR/LF → spaces).

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/skill-provenance.test.ts
PASS skill-provenance tests (Ed25519 sign/verify, unsigned/tamper/untrusted/revoked reject, private-key guard, install+pin, drift detection)
(exit 0)
$ cd console && npx tsx tests/model-benchmark.test.ts
PASS model-benchmark tests (Wilson 95% ranking, cost tie-break, weighted latency, normalized qualityPerDollar, validation rejects, monthly filter, Markdown export)
(exit 0)
```

The skill regression pins slug `__proto__` and asserts it appears in
`listPins`; the benchmark regression renders a report with a pipe in
`modelId`/scope and a newline in `provider` and asserts a single escaped table
row.

## 4. Limits

Existing stored pins are read unchanged; no migration is needed. Markdown
export only neutralizes table structure, not arbitrary Markdown/HTML renderers
downstream. No thresholds, tool counts, profiles, suites or version changed.
