# Suite catalogue

`npm test` in `console/` runs one file, `tests/self-improvement.test.ts`, and
prints `ALL 80 …`. Suites 1–59 cover the stores and the REST/MCP surface; their
names and blocks are in that file. The table below lists every suite from 60 up,
which is where a new suite is added, so a new block has one row here.

| Suite | What it proves |
| --- | --- |
| 60 | Test runner tools: detection, a pass, a failure, a rerun, a timeout, one parser per runner family. |
| 61 | Outcome ledger: append, filters, trend, a torn line, a live console record. |
| 62 | Grounded reflections: a real ledger and a trace log decide whether a lesson stands. |
| 63 | Skill promotion gate: the arithmetic, real runs and real eval records. |
| 64 | Trajectory mining: a mined path from real tool traces, a candidate file. |
| 65 | Golden evaluation: a task file, a real command, a nightly run, the verdict. |
| 66 | Routing: the price list, the cost, the choice, the fallback, receipts per model. |
| 67 | Budget envelopes: the spend, the states, the forecast and the stop. |
| 68 | Optimization advice: each “do not optimize” is a number, not an opinion. |
| 69 | Security review: a finding without a status is refused. |
| 70 | Store migration: adopt, refuse a newer release, a crash between writes, a live home. |
| 71 | Irreversible registry: registry, consent lifetime, read profile, live refusal and grant. |
| 72 | Hardened sandbox: container backend, closed egress, limits, per-run secrets. |
| 73 | Audit bundle: a byte-for-byte verify, torn lines, a rebuild after restart. |
| 74 | Product metrics: the five SLOs, the shape of the report, demo seeding. |
| 75 | Console layout guards: the page, the widths, the texts. |
| 76 | Blocker suite: error shape, demo seeding, English messages, repository sweep, store record quarantine, documentation contract. |
| 77 | Agent registry store: migration, ids, lifecycle, swarms, activity, token link. |
| 78 | Agent Control Center through a real MCP client: create, inbox, result, swarm, stats. |
| 79 | Agent Control Center REST: consent gate, scopes, routes. |
| 80 | Agent Control Center view: layout, aria, English texts, version, documentation. |
| 81 | Console themes: eight token sets, WCAG contrast for every pair, saved before first paint. |
| 82 | Theme colour guard: no `dark:` variant, palette shade, arbitrary class, hex or functional colour in `src/`; file and line reported; three bad fixtures rejected. |
| 83 | Console i18n guard: both catalogs carry the same keys and `{slots}`, no English value holds Polish letters, no dead key, no unknown key, plurals by `Intl.PluralRules`, `Intl` number separators, boot script before paint, and the Polish backlog in `docs/i18n-backlog.json` may only shrink. |

The suite catalogue is checked by `npm run verify:docs`: a new `// <n>.` block in
either test file with `n` from 60 up fails the check until it has a row here.
