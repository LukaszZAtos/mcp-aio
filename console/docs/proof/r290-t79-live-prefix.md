# R290 / T79 — live schema-prefix stability and per-profile token check (proof)

Date: 2026-12-19. Version stays 0.1.72; 390 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts, 6 languages. No version bump, no new MCP
tool, no route, git tool, route guard, timing gate, threshold, ranking, frozen
set or T55/T56/T65 number changed. `--check` still recomputes the 114 USD
figures in `console/docs/context-cost-model.md`.

## Changes

- `console/scripts/context-cost-check.mts`: new `--live` mode (internal script,
  not an MCP tool). It starts the console app in-process with `createMcpAioApp`
  on a local random port and a temporary home, claims auth and mints a local
  token, then reads `tools/list` twice per profile in one instance and once
  after a fresh instance with a new temporary home. All 7 profiles
  (`gateway`, `minimal`, `coding`, `orchestrator`, `research`, `ops`, `full`)
  must return byte-identical responses on the repeat call and after restart.
- Prefix tokens: `measureTokens(JSON.stringify({tools}))` with the same
  `gpt-tokenizer` r50k_base 4.1.2 path the server trace uses. This is the
  exact published measurement basis: the stored `tasks.json` schema values
  equal `JSON.stringify({tools})` counts (the live HTTP result now also
  carries `resultType`, `ttlMs`, `cacheScope` and `_meta`, a constant +324
  tokens not part of the cached tool prefix).
- Comparison: live r50k tokens against the README profile table with
  tolerance plus or minus 1 token (entry counts exact); the snapshot-style
  `ceil(chars/4)` estimate (normalized to the `tools-snapshot.json` shape,
  name-sorted) against `console/docs/tool-discovery.md` (gateway and full)
  with tolerance plus or minus 10%. Exit code is 1 on any mismatch above the
  stated tolerance.
- Prefix stability: SHA-256 of the ordered `JSON.stringify(tools)` per
  profile. Expected hashes, tools, tokens and bytes are stored in
  `console/scripts/context-cost-prefix-hashes.json`. `--live` fails when a
  hash or prefix size changes while the version in `console/package.json`
  stays the same. After a real release: bump the version first, then run
  `npx tsx scripts/context-cost-check.mts --live --write-hashes`.
- Output also prints the T74 cache formula for gateway vs full (N = 10 calls,
  write once, 100% / 50% / 0% hit and linear, per 1,000 sessions).
- `console/docs/context-cost-model.md`: new section 5 "Live prefix check
  (R290 / T79)" with the date, profile table and tolerances (old sections
  5-7 renumbered to 6-8); Reproduce links this proof.
- `console/tests/context-optimizer.test.ts`: helper check for the hash file
  version, profile tokens vs the README table, and the hash-change rule
  (same version fails, changed version is a note). The suite count stays 88.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.

## Live run (2026-12-19, in-process server, temporary home)

```
live prefix check on console 0.1.72 (in-process local server, temporary home)
  gateway      tools=  5 bytes=   9030 tokens=  2533 table=  2533 estimate=  1861 hash=405cf328b4faf311 order=ok restart=ok
  minimal      tools= 21 bytes=  40458 tokens= 11485 table= 11485 estimate=  8425 hash=79d39769844f613c order=ok restart=ok
  coding       tools= 40 bytes=  72201 tokens= 20601 table= 20601 estimate= 14855 hash=357ccfe989dbf7dd order=ok restart=ok
  orchestrator tools= 57 bytes= 115479 tokens= 32544 table= 32544 estimate= 24311 hash=aded917e6d6df408 order=ok restart=ok
  research     tools=180 bytes= 315053 tokens= 89267 table= 89267 estimate= 64553 hash=7b2726e73c20d58b order=ok restart=ok
  ops          tools=227 bytes= 399562 tokens=113448 table=113448 estimate= 81873 hash=6c81bc205ebe62f5 order=ok restart=ok
  full         tools=382 bytes= 669625 tokens=190610 table=190610 estimate=137109 hash=d75fae293f7ec99b order=ok restart=ok
tolerances: profile table tokens +/-1 token; tool-discovery.md snapshot estimate +/-10%; tools exact; prefix bytes must be identical across repeat calls and restart
T74 cache formula, N = 10 calls, per 1,000 sessions (assumed $2.00/M input; not a bill):
  gateway  tokens=2533 write once=$6.332 linear=$50.660 hit100=$10.892 hit50=$37.108 hit0=$63.325
  full     tokens=190610 write once=$476.525 linear=$3812.200 hit100=$819.623 hit50=$2792.436 hit0=$4765.250
PASS live prefix check: 7 profiles byte-identical across repeat and restart, tokens match the profile table within 1 token, hashes match console/scripts/context-cost-prefix-hashes.json
```

Exit 0. All measured tokens match the README profile table
(`gateway 2,533; minimal 11,485; coding 20,601; orchestrator 32,544; research
89,267; ops 113,448; full 190,610`). The T74 cache formula values round to the
existing doc figures: full write once `$476.525 -> $476.53`, cached N = 10
`$819.623 -> $819.62`, no hit `$4,765.25`; gateway write once `$6.33`, cached
`$10.89`, no hit `$63.33`; linear gateway `$50.66`, full `$3,812.20`.

## Prefix hashes (`console/scripts/context-cost-prefix-hashes.json`)

Algorithm: `sha256(JSON.stringify(tools))` in server order, version 0.1.72.

| Profile | Tools | Bytes | Tokens | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| gateway | 5 | 9,030 | 2,533 | `405cf328b4faf311b01a393ee79f267a60c82097dc5f71907ca1e1e058cbf54f` |
| minimal | 21 | 40,458 | 11,485 | `79d39769844f613cfc7639cb10c1c68c05f50711f913c52d92ed3c0805201de2` |
| coding | 40 | 72,201 | 20,601 | `357ccfe989dbf7dd2711a0f0bbcd2da45b62f43abf2db9e3948ef009f74aa63f` |
| orchestrator | 57 | 115,479 | 32,544 | `aded917e6d6df40855f1170b9cd0a32a1f090313eee2ac29885929a3f503e0e7` |
| research | 180 | 315,053 | 89,267 | `7b2726e73c20d58b0c7eaea3f1734e8683c20ddeebbc21d51dc205b96b010822` |
| ops | 227 | 399,562 | 113,448 | `6c81bc205ebe62f570fec7384521908494f3a586418e01cc3c92c7b2f44ab160` |
| full | 382 | 669,625 | 190,610 | `d75fae293f7ec99b6bbab8400dd675abb87cb9141062a138f053c4ef4b388213` |

## Finding: tool-discovery.md cost table is from an earlier snapshot

The generated `console/docs/tool-discovery.md` cost table still lists gateway
1,744 and full 133,135 schema tokens (`ceil(chars/4)` over the normalized
snapshot list). The current live list normalized the same way gives 1,861
(+117, +6.71%) and 137,109 (+3,974, +2.98%) — matching the committed
`console/docs/proof-agent-ux/tools-snapshot.json` (`agent-ux-snapshot.mts`
passes with unchanged hashes). Both diffs are inside the stated plus or minus
10% tolerance for that estimator, so `--live` exits 0 and reports them as
informational diffs. The generated file and `eval.json` were not edited
(`console/tests/site-calculator-data.test.ts` pins 1,744 / 133,135). Follow-up
if wanted: regenerate `eval:agent-ux` in a docs-only task and refresh the
pinned test values together.

## Checks

- `cd console && npx tsx scripts/context-cost-check.mts --check` -> exit 0,
  114 USD figures match 59 recomputed values within $0.01.
- `cd console && npx tsx scripts/context-cost-check.mts --live` -> exit 0
  (`PASS live prefix check ...`).
- `cd console && npx tsx tests/context-optimizer.test.ts` -> exit 0.
- `cd console && npm test` -> ran all 60 chained test entries to the final
  `context-ci-hook.test.ts: ok (...)` line with no `FAIL`, `not ok` or
  `AssertionError` in the log (the run took about 9 minutes; suite count stays
  88 and `context-optimizer.test.ts` passed inside it).
- `cd console && npm run lint` -> exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0.
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0.
- No `runtime.ts`, git tool, console route guard or timing gate changed;
  `console/p3/` untouched; T55/T56/T65 docs and proofs unchanged.

## CI after push

Pushed to `main` as `a8287159f351429323c27dc16ab0330f6a28fcc3` after a rebase
onto `a5b16d69` (CHANGELOG conflict with R289 / R291 / R285 / R288 / R287
resolved by keeping all entries and putting R290 / T79 first). Check-runs
snapshot 25 s after the push: 23 runs, 5 `success`, 18 `in_progress`, 0
failures at check time (`Documentation claims`, `MCP Registry entry`, `npm
tarball`, `Page against the repository` and `Server memory load` were already
green; the remaining jobs, including the timing gates, were still running).
This proof-only follow-up records that snapshot and changes no code or
test.
