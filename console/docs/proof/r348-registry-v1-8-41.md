# R348 / T108 — website-reference review

2026-12-20, based on the [round 33 snapshot](../research/round33-2026-12.md).
The [discovery ledger](../discovery-readiness.md) records v1.8.40 and
v1.8.41 separately. No registry request, publishing or enforcement change.

From console, run `node --import tsx tests/server-card.test.ts`.
The R348 line passed alongside the ten R324 cases and the R340 hosted
contract including the R343 checks. U1 remains unverified. D30 and D33
stay open.

Synthetic literal references match by ecosystem and exact package name
against active malware records. Tests cover a pinned match, an unpinned
match with multiple candidate releases and no inferred version, missing
or different version evidence, withdrawn records, a different ecosystem
and a similar name. Both positive matches enter the existing individual
review approval gate with otherwise fresh approval data. Both are refused.
This checks the offline model only. It does not test a website parser or
make a claim about a live listing.
