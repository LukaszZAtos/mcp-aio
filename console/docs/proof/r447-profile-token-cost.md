# R447: profile token cost from real `tools/list` — proof

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (not bumped). No publish, tag or force push. No change to `tools/list`
bytes, tool descriptions, the tools surface snapshot, the seven prefix hashes,
ranking, version `0.1.75`, `382` tools in `52` groups, `20` hosts, `7` profiles
or `88` suites.

## 1. Why and what changed

`console/docs/proof-agent-ux/gateway.md` was generated on 2026-12-15 and showed
a `full` list of 364 entries and 497,597 JSON chars (124,400 estimated tokens).
That snapshot predates later tool additions and is not the current real
`tools/list`; the current real list is **382 entries**, 654,053 chars and
163,514 estimated tokens (`ceil(chars / 4)`).

- **Generator**: `console/scripts/profile-token-cost.mts` starts the real
  console app on a local ephemeral port with a temporary home (the same
  in-process pattern as the existing benchmark/context-cost scripts), reads
  every page of `tools/list` for all 7 profiles (`gateway`, `minimal`, `coding`,
  `orchestrator`, `research`, `ops`, `full`), and measures tools, pages, JSON
  chars (UTF-16 length of `JSON.stringify(tools)`), estimated tokens
  (`ceil(chars / 4)`) and description chars (sum of `tool.description.length`).
  The shared code is `console/scripts/lib/profile-token-cost.mts`. It uses only
  a loopback port and a temporary home: offline, no external network.
- **Existing benchmark path**: running the existing
  `npx tsx scripts/agent-ux-bench.mts` now also writes the same two artifacts
  from its real per-profile `tools/list` measurement, so the report is
  refreshed by the benchmark path rather than by hand.
- **Artifacts**:
  - `src/profile-token-cost.generated.json` — site-readable JSON artifact at
    the repository root (profiles array with id, tools, pages, jsonChars,
    estimatedTokens, descriptionChars; generation date, protocol, script and
    token-estimate rule).
  - `console/docs/profile-token-cost.md` — the generated Markdown report with
    the full table, the "which profile to connect" guidance, the "every tool
    the host lists is paid for before the first question" statement, the
    `gateway` extra-round-trip note and the reproduction commands.
  - `verify:generated` runs `npx tsx scripts/profile-token-cost.mts --check`,
    which re-measures the real `tools/list`, validates all 7 rows and compares
    both the JSON numbers and the exact rendered Markdown with the committed
    files.
- **Guidance**: the profile recommendation table (with dated token numbers,
  the paid-before-first-question sentence, the `gateway` downside, and the
  script + `--profile` reproduction command) was added to
  `console/docs/self-setup.md`, `console/docs/hosts/README.md`,
  `docs/distribution.md`, `README.md`, `console/README.md`,
  `agent-env-mcp-server/README.md` and the docs index; `doctor.md` documents
  the new line.
- **Doctor**: when the connected URL selects `full` or `ops`, `doctor` prints
  one warn-only `profile:` line recommending `gateway`, `minimal` or `coding`
  for a lower `tools/list` token cost. It is a printed recommendation only: no
  exit-code change, no new check failure.
- **Docs contract**: the package README uses a plain path (not a relative link
  outside the package); docs avoid numeric "N tools" claims outside the
  allowed 88/382 counts.

## 2. Real table (measured from real `/mcp` `tools/list`, 2026-12-21)

Generated at `2026-12-21T17:06:54.315Z` by `cd console && npx tsx scripts/profile-token-cost.mts --write`
(also refreshed by `npx tsx scripts/agent-ux-bench.mts`). Token estimate =
`ceil(jsonChars / 4)`.

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or hosts that use routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 21 | 1 | 41155 | 10289 | 4003 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 71953 | 17989 | 7440 |
| `orchestrator` | Multi-step work across tasks and agents | 57 | 1 | 115885 | 28972 | 11206 |
| `research` | Research: search, RAG, web and sources | 180 | 1 | 307954 | 76989 | 37407 |
| `ops` | Operations, hosting and governance | 227 | 1 | 389522 | 97381 | 46105 |
| `full` | Only when a host really needs everything | 382 | 1 | 654053 | 163514 | 76629 |

**Every tool the host lists is paid for before the first question.** The host
loads the whole `tools/list` into the model context before the conversation
starts, whether or not any tool is called.

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one
extra round trip per unfamiliar tool.

## 3. Reproduce

```sh
cd console
npx tsx scripts/profile-token-cost.mts --write            # all 7 profiles; writes JSON + report
npx tsx scripts/profile-token-cost.mts --check            # freshness check used by verify:generated
npx tsx scripts/profile-token-cost.mts --profile gateway  # print one profile
npx tsx scripts/agent-ux-bench.mts                        # existing full benchmark also refreshes this report
```

`--profile <gateway|minimal|coding|orchestrator|research|ops|full>` selects one
profile for a read-only measurement; against a server the same selection uses
`?profile=<id>` or `X-MCP-Profile: <id>` (or `--profile <id>` in local stdio
config). The JSON and Markdown files are written only by the script, not by
hand.

## 4. Tests and gates

Offline test in existing `console/tests/context-ci-hook.test.ts` (88 suites
stay 88):

- reads `src/profile-token-cost.generated.json` and
  `console/docs/profile-token-cost.md`, requires all 7 profiles with positive
  tools/pages/jsonChars/estimatedTokens/descriptionChars and the required
  recommendation sentences;
- fails a copy with a missing profile (`ops`), a profile with zero tools
  (`gateway`), a row with `estimatedTokens` dropped from the JSON artifact, a
  row with `jsonChars` dropped, and an `estimatedTokens` value that differs
  from `ceil(jsonChars / 4)`;
- checks the doctor helper returns a `warn` cheaper-profile recommendation
  for `full`/`ops` URLs and `null` for the other profiles;
- runs offline with no network and no external service.

| Check | Command | Result |
| --- | --- | --- |
| Profile report freshness | `cd console && npx tsx scripts/profile-token-cost.mts --check` | exit 0; 7 profiles fresh |
| Offline artifact/doctor test | `cd console && npx tsx tests/context-ci-hook.test.ts` | exit 0 |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 88/88 documented tools, 388 tools in 52 groups |
| Facts | `MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 388 tools in 52 groups, 20 hosts, 88 suites, 7 profiles |
| Security scan | `cd console && npm run security:scan` | exit 0; `high=0 medium=114 files=391 packages=391`, surface pin and manifest match |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; `16/16 artifacts fresh` including `profile-token-cost` |
| Full test chain | `cd console && npm test` | exit 0 (`NPMTEST_RC:0`); all suites pass, 88 suites unchanged |
| Whitespace | `git diff --check` | exit 0 |

## 5. CI

Push `9ebf8e73` triggered CI automatically:

- CI run `50856251990`: **success**, 23/23 jobs passed.
- Server startup and memory gate run `50856252076`: **success**.
- Distribution run `50856252201`: **success**.
- Site images run `50856251945`: **success**.
- Lighthouse run `50856252103`: **success**.
- Site version run `50856252019`: failure in the two known site jobs
  (`Deploy production site` / `Deploy with Freebuff Sites` and `Page against
  the repository` / `Live site build matches main (blocking)`) because the
  deploy token is missing; that is known and unrelated to R447.

## 6. Owner

Nothing is needed from the owner for R447. Version, tool count, hosts,
profiles, suites, thresholds, frozen sets and prefix hashes are unchanged. The
existing two `Site version` site jobs stay red for the missing deploy token;
that is unrelated to this task.
