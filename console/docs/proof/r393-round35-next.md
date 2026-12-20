# R393 — next round-35 task (spec watchlist refresh)

**Task number:** **T126** (research row T126 / R373; requested delivery number R393).

- Shipped **T126**, the evidence/docs watchlist refresh before the 2027-01-15 soft freeze. It is the next round-35 task after T125 and is not an owner decision.
- `console/docs/spec-2027-03-30.md`: review date is 2026-12-20 (R393 / T126). Added the dated 2026-12-20 state: released spec 2026-07-28, target 2027-03-30, soft freeze 2027-01-15, SDK beta 2027-02-13, hard freeze 2027-02-28; no open row changed state since 2026-12-19; conformance 0.2.0 (65 server, 48 client, 3 authorization-server scenarios; no 0.2.1); SDK 2.6.0 with 2.6.1 not published; reference servers v2.9.0 and week advisories covered by T118 / R365; next review 2027-01-08.
- Every watchlist row, the conformance PR map and their source-access labels now carry the 2026-12-20 date. All open rows keep their status, affected files, existing test or no-impact reason, and source URL. Added a link to this proof.
- Docs only: no version, tool, group, threshold, federation limit, workflow or dependency change. No new UI string. No research entry was needed because no product behavior changed.
- Gates PASS: `npm test` (88 suites, exit 0), lint, build, i18n:gate, security:scan (`high=0 medium=108 files=370`), verify:generated (9/9), check:facts, verify:docs, memory load (rssAfter100Mb=132.83, growth=4.00%, gc=15.82%), startup gate (coldStartMs=311.17, rssAfterStartMb=103.32, rssAfter100CallsMb=132.63). Other-chat `rag-lexicon.ts` failure absent; file untouched.
- No proposal; T127 and T128 remain later tasks.
- CI run 50629018278 at b7116fae: 22/22 jobs success.
