# Registry ledger (R342)

The registry ledger is an offline, append-only audit trail of registry touches
and their evidence. It lives at `console/docs/registry-ledger.jsonl` and starts
empty; each line is one JSON object. The tool is
`console/scripts/registry-ledger.mts` and needs no server, network or new
dependency.

## Entry fields

| Field | Meaning |
| --- | --- |
| `ts` | UTC timestamp in ISO-8601 form, for example `2026-12-19T12:00:00.000Z`. Input may omit it; `append` then uses the current UTC time. |
| `kind` | Lowercase touch kind, for example `probe`, `query`, `verify` or `publish`. |
| `server` | Registry server name, for example `io.github.LukaszZAtos/agent-env`. |
| `version` | Version token the touch applies to, for example `0.2.0`. |
| `state` | `verified`, `unverified`, `pending` or `failed`. |
| `evidenceHash` | Lowercase SHA-256 hex digest of the external evidence file. |
| `prevHash` | Previous entry's `hash`; `null` for the first entry. |
| `hash` | SHA-256 of the canonical entry data fields, without `prevHash` and `hash`. |

The canonical data string has keys sorted alphabetically, no spaces and no
`prevHash`/`hash` fields:

```text
{"evidenceHash":"…","kind":"…","server":"…","state":"…","ts":"…","version":"…"}
```

`append` computes `prevHash` from the last entry and `hash` from that canonical
string. Any edit to a data field changes its `hash`; any deletion, insertion or
reorder in the middle leaves a later `prevHash` pointing at a different hash.
`verify` checks both. A complete rewrite that recomputes every hash needs an
external anchor: compare `headHash` from `report` with the value recorded in a
commit, PR or release note. Deleting the last entry is also only detectable
against that anchor.

## Commands

Run from `console/`:

```bash
npx tsx scripts/registry-ledger.mts append --input /tmp/entry.json
npx tsx scripts/registry-ledger.mts verify
npx tsx scripts/registry-ledger.mts report
```

`--ledger <path>` selects another JSONL file. `append` prints the new entry as
JSON, `verify` prints `OK … entries, chain valid, head …` (or exits 1 with the
broken line), and `report` prints JSON. `append` refuses to extend a ledger
that fails verification.

Example input:

```json
{
  "ts": "2026-12-19T12:05:00.000Z",
  "kind": "publish",
  "server": "io.github.LukaszZAtos/agent-env",
  "version": "0.2.0",
  "state": "verified",
  "evidenceHash": "3b8c1d59160719cc25af31dcdcc52e9c0742e611552615d779d611a8072921ab"
}
```

`report` has top-level `entries`, `verified`, `unverified`, `byState`,
`byKind`, `servers` and `headHash`. Each `servers[server]` has `entries`,
`verified`, `unverified` and `last` (the full last entry for that server).

## Evidence and secrets

The ledger stores only `evidenceHash`, never evidence content. Keep the
evidence file outside the ledger and compute its digest with
`sha256sum evidence.json` (or `createHash('sha256')`). To audit an entry, hash
the evidence file again and compare the digest with `evidenceHash`.

The input allowlist accepts only the six fields shown above. Any extra field,
including `evidence`, `token` or `email`, is rejected before the ledger is
touched, and the error does not echo the rejected values. Server, version,
kind and state are restricted tokens; `evidenceHash` must be 64 lowercase hex
characters. Do not put tokens, emails or secrets in evidence files.

## When the chain breaks

`verify` exits 1 and names the first broken line. Treat that file as evidence,
not as something to edit until it passes:

1. Stop appends. `append` also refuses a broken ledger.
2. Save a copy of the broken ledger file.
3. Restore the ledger from the last verified commit or backup, then run
   `verify` again.
4. Check the restored `headHash` against the externally recorded value (commit,
   PR or release note). A mismatch means the restored copy is also not trusted.
5. Record the broken lines and hashes in an incident note; use `evidenceHash`
   to find the matching external evidence files.
6. Append new entries only after `verify` prints `OK`.

`verify` also exits 1 when the ledger file is missing, so deleting the whole
file does not look like an empty history. Proof: `console/docs/proof/r342-registry-ledger.md`.
