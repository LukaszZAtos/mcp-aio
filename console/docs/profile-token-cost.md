# Profile token cost from real `tools/list`

Generated 2026-12-31T16:58:28.962Z by `cd console && npx tsx scripts/profile-token-cost.mts --write` (the full `npx tsx scripts/agent-ux-bench.mts` run also refreshes this report). Real `/mcp` on a local ephemeral port, protocol 2026-07-28. Site data: `src/profile-token-cost.generated.json`.

Token estimate = `ceil(jsonChars / 4)`. JSON chars = UTF-16 length of `JSON.stringify(tools)` across all pages of the `tools/list` result. Description chars = sum of `tool.description.length` for the profile.

**Every tool the host lists is paid for before the first question.** The host loads the whole `tools/list` into the model context before the conversation starts, whether or not any tool is called.

## Which profile to connect

| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `gateway` | Hosts with a small context budget, or hosts that use routed discovery | 5 | 1 | 9080 | 2270 | 1538 |
| `minimal` | Daily coding work with the smallest useful core set | 22 | 1 | 45836 | 11459 | 5090 |
| `coding` | Daily coding work: files, tests and sandboxes | 40 | 1 | 77677 | 19420 | 10345 |
| `orchestrator` | Multi-step work across tasks and agents | 62 | 1 | 140746 | 35187 | 16482 |
| `research` | Research: search, RAG, web and sources | 181 | 1 | 330673 | 82669 | 53760 |
| `ops` | Operations, hosting and governance | 231 | 1 | 425642 | 106411 | 68783 |
| `full` | Only when a host really needs everything | 399 | 1 | 741979 | 185495 | 115182 |

**Downside of `gateway`:** it needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool.

## Reproduce

```sh
cd console
npx tsx scripts/profile-token-cost.mts --write                    # all 7 profiles; writes JSON + report
npx tsx scripts/profile-token-cost.mts --check                    # freshness check used by verify:generated
npx tsx scripts/profile-token-cost.mts --profile gateway          # print one profile
npx tsx scripts/agent-ux-bench.mts                                # full benchmark also refreshes this report
```

Select one profile with `--profile <id>` (or, against a server, `?profile=<id>` / `X-MCP-Profile: <id>`). Measured values for 7 profiles: `gateway` 5 entries / 2270 est. tokens, `minimal` 22 entries / 11459 est. tokens, `coding` 40 entries / 19420 est. tokens, `orchestrator` 62 entries / 35187 est. tokens, `research` 181 entries / 82669 est. tokens, `ops` 231 entries / 106411 est. tokens, `full` 399 entries / 185495 est. tokens.
