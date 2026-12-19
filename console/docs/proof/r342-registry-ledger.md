# R342 — Registry ledger (offline audit trail)

Date: 2026-12-19. Started from `main` at `0cf58edf`; rebased onto upstream `b8e5b9ce` before commit. Version stays
0.1.72; 382 tools in 52 groups, 88 suites and 7 profiles are unchanged. No tool
name, count, threshold, workflow, dependency, npm publish, tag or force push
was added or changed.

## What was added

- `console/scripts/registry-ledger.mts`: append-only JSONL ledger tool with
  `append`, `verify` and `report`.
- `console/docs/registry-ledger.jsonl`: the committed ledger file, empty until
  the first real registry touch is recorded. The sample entries below are
  synthetic local fixtures in `/tmp`, not live registry touches.
- `console/docs/registry-ledger.md`: reading the ledger, evidence hashes and
  what to do when the chain breaks. Linked from `console/docs/README.md`.
- Four ledger tests appended to the existing
  `console/tests/release-manifest.test.ts` suite, so the suite count stays 88.
- CHANGELOG entry under `## 0.1.72`.

Each entry has the required fields in this order: `ts`, `kind`, `server`,
`version`, `state`, `evidenceHash`, `prevHash`, `hash`. The first entry has
`prevHash: null`; each next entry copies the previous entry's `hash`. `hash` is
SHA-256 of the canonical six data fields, keys sorted alphabetically, no spaces,
without `prevHash` and `hash`:

```text
sha256('{"evidenceHash":"…","kind":"…","server":"…","state":"…","ts":"…","version":"…"}')
```

## Tests first

The tests were added before the script. The red run failed because
`scripts/registry-ledger.mts` did not exist:

```text
$ cd console && npx tsx tests/release-manifest.test.ts
FAIL R211 release manifest fixture: R342 append failed:
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '…/console/scripts/registry-ledger.mts'
exit 1
```

After adding the script, the same command exits 0 and prints:

```text
PASS R211 release manifest fixture
PASS R228 T12 CycloneDX SBOM, validation and release artifact presence check
PASS R240 release manifest generation, registry dry-run and workflow order
PASS R342 registry ledger: append then verify green (report 3 entries, 2 verified, 1 unverified)
PASS R342 registry ledger: evidenceHash-only entry and strict allowlist reject content and secrets
PASS R342 registry ledger: editing one entry breaks the chain (verify exit 1)
PASS R342 registry ledger: deleting a middle entry breaks the chain (verify exit 1)
PASS R342 registry ledger: two identical runs give the same hash
```

The four required results:

| Test | Result |
| --- | --- |
| (a) append then `verify` green | PASS; 3 entries verified, report shows 2 verified / 1 unverified, first `prevHash` is `null` and each next `prevHash` equals the previous `hash` |
| (b) edit one entry | PASS; editing entry 2's `state` makes `verify` exit 1 with a hash mismatch |
| (c) delete a middle entry | PASS; deleting entry 2 makes `verify` exit 1 because entry 3's `prevHash` no longer matches entry 1's `hash` |
| (d) two identical runs | PASS; two fresh ledgers receive the same inputs with fixed `ts` and produce identical bytes and hashes |

`verify` on the fixture ledger:

```text
$ npx tsx scripts/registry-ledger.mts verify --ledger /tmp/r342-sample/ledger.jsonl
OK 3 entries, chain valid, head 8796ff416cbe58adf31e571466ce4363f8c4be527738f3edc267d2a6020da9ef
```

## Sample report

Fixture entries: probe (unverified) and publish (verified) for
`io.github.LukaszZAtos/agent-env` 0.2.0, then probe (verified) for
`io.github.example/other` 1.0.0. Actual `report` output:

```json
{
  "ok": true,
  "entries": 3,
  "verified": 2,
  "unverified": 1,
  "byState": {
    "unverified": 1,
    "verified": 2
  },
  "byKind": {
    "probe": 2,
    "publish": 1
  },
  "servers": {
    "io.github.example/other": {
      "entries": 1,
      "verified": 1,
      "unverified": 0,
      "last": {
        "ts": "2026-12-19T12:10:00.000Z",
        "kind": "probe",
        "server": "io.github.example/other",
        "version": "1.0.0",
        "state": "verified",
        "evidenceHash": "ea753168e465a91f62299cd6eccf9acab4f89ce70c56f633bf7a10369f92b46f",
        "prevHash": "8995bc27aa22eac5ec5d35ae0030d311075379424e71425747ef86af28cdcc14",
        "hash": "8796ff416cbe58adf31e571466ce4363f8c4be527738f3edc267d2a6020da9ef"
      }
    },
    "io.github.LukaszZAtos/agent-env": {
      "entries": 2,
      "verified": 1,
      "unverified": 1,
      "last": {
        "ts": "2026-12-19T12:05:00.000Z",
        "kind": "publish",
        "server": "io.github.LukaszZAtos/agent-env",
        "version": "0.2.0",
        "state": "verified",
        "evidenceHash": "3b8c1d59160719cc25af31dcdcc52e9c0742e611552615d779d611a8072921ab",
        "prevHash": "b4b932ecb61a71da8878d6e2805e1316d34590bca64dce0df4daf9a917de693b",
        "hash": "8995bc27aa22eac5ec5d35ae0030d311075379424e71425747ef86af28cdcc14"
      }
    }
  },
  "headHash": "8796ff416cbe58adf31e571466ce4363f8c4be527738f3edc267d2a6020da9ef"
}
```

## `evidenceHash` instead of evidence content

The synthetic evidence file `evidence-1.txt` contains:

```text
R342 sample registry evidence: local fixture only
```

Its SHA-256 is `ea753168e465a91f62299cd6eccf9acab4f89ce70c56f633bf7a10369f92b46f`;
the fixture ledger entry and report carry that value in `evidenceHash` and no
evidence content. The test also checks that the raw ledger text does not
contain the synthetic evidence string. To audit an entry offline, hash the
external evidence file again and compare the digest with `evidenceHash`; the
ledger does not need the file contents.

An input with extra fields `evidence`, `token` and `email` is rejected before
the ledger changes:

```text
$ npx tsx scripts/registry-ledger.mts append --input /tmp/r342-sample/input-reject.json --ledger /tmp/r342-sample/ledger.jsonl
FAIL registry ledger: input has unknown field(s): email, evidence; allowed fields: ts, kind, server, version, state, evidenceHash (no evidence content, tokens or emails)
exit 1
```

The ledger bytes stay identical and the error does not echo the rejected token
or email values. Input validation also accepts only a registry-style `server`
(no `@`), a version token, a lowercase `kind`, one of the four states, and a
64-character lowercase hex `evidenceHash`; the error messages name the field,
not its value.

## Chain limit and anchor

`verify` catches edits, insertions, reorders and middle deletions because the
stored hash or the next `prevHash` stops matching. A full rewrite that
recomputes every hash, or deletion of the last entry, is only detectable
against an external anchor. `report` prints `headHash` for this purpose; compare
it with the value recorded in a commit, PR or release note. The docs state this
limit and the recovery steps. `verify` exits 1 when the ledger file is missing,
so deleting the whole file does not pass as an empty ledger.

## Gates

All run on the final tree:

- `cd console && npx tsx tests/release-manifest.test.ts` — PASS (red before the
  script; green after; all four R342 tests plus the allowlist check).
- `cd console && npm test` — PASS.
- `cd console && npm run lint` — PASS.
- `cd agent-env-mcp-server && npm run verify:docs` — PASS.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — PASS (0.1.72, 382 tools in 52
  groups, 88 suites, 7 profiles).
- `cd console && npm run security:scan` — PASS, then `npm run verify:generated`
  — PASS (6/6 artifacts fresh).
