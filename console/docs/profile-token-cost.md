# Profile token cost from real `tools/list`

Generated 2026-12-23T00:52:52.339Z by `cd console && npx tsx scripts/profile-token-cost.mts --write` (the full `npx tsx scripts/agent-ux-bench.mts` run also refreshes this report). Real `/mcp` on a local ephemeral port, protocol 2026-07-28. Site data: `src/profile-token-cost.generated.json`.

Token estimate = `ceil(jsonChars / 4)`. JSON chars = UTF-16 length of `JSON.stringify(tools)` across all pages of the `tools/list` result. Description chars = sum of `tool.description.length` for the profile.

**Every tool the host lists is paid for before the first question.** The host loads the whole `tools/list` into the model context before the conversation starts, whether or not any tool is called.

## Which profile to connect

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or hosts that use routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 22 | 1 | 43688 | 10922 | 4216 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 73743 | 18436 | 7544 |
| `orchestrator` | Multi-step work across tasks and agents | 62 | 1 | 136413 | 34104 | 12454 |
| `research` | Research: search, RAG, web and sources | 181 | 1 | 312521 | 78131 | 37710 |
| `ops` | Operations, hosting and governance | 229 | 1 | 395465 | 98867 | 46740 |
| `full` | Only when a host really needs everything | 392 | 1 | 689824 | 172456 | 79412 |

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool.

## Reproduce

```sh
cd console
npx tsx scripts/profile-token-cost.mts --write                    # all 7 profiles; writes JSON + report
npx tsx scripts/profile-token-cost.mts --check                    # freshness check used by verify:generated
npx tsx scripts/profile-token-cost.mts --profile gateway          # print one profile
npx tsx scripts/agent-ux-bench.mts                                # full benchmark also refreshes this report
```

Select one profile with `--profile <id>` (or, against a server, `?profile=<id>` / `X-MCP-Profile: <id>`). Measured values for 7 profiles: `gateway` 5 entries / 2270 est. tokens, `minimal` 22 entries / 10922 est. tokens, `coding` 40 entries / 18436 est. tokens, `orchestrator` 62 entries / 34104 est. tokens, `research` 181 entries / 78131 est. tokens, `ops` 229 entries / 98867 est. tokens, `full` 392 entries / 172456 est. tokens.
