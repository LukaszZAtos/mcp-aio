# R151 proof — AI Catalog v0.9 publisher, version, card digest and Trust Manifest

Date: 2026-12-17. Version stays 0.1.72, 385 tools in 52 groups, 88 suites, no
new dependency, no new tool, no ranking change, no site change. No tokens or
private keys appear below.

## What changed

- `console/agent-env-mcp-server/src/lib/server-identity.ts`: added
  `AI_CATALOG_HOST = 'github.com'` and `AI_CATALOG_PUBLISHER` with
  `identifier: 'https://github.com/LukaszZAtos/mcp-aio'` and
  `displayName: 'LukaszZAtos'` (no invented DID).
- `console/src/server/server-card.ts`: `buildAiCatalog` now takes
  `{ baseUrl, version, manifestSignature? }`. It builds the same card object as
  `buildServerCard`, serializes it with `JSON.stringify` and computes
  `digest = 'sha256:' + sha256(cardBytes)`. The catalog entry carries
  `displayName`, `description`, `version`, `publisher` and `digest`. When R138
  signing is enabled it also carries `trustManifests` with `contributor`,
  `subject` (`identifier`, `type`, `version`, `digest`) and the R138 Ed25519
  fields (`manifestFormat`, `toolsDigest`, `signature`, `keyId`, `algorithm`,
  `publicKeyPem`, `publicKeyFingerprint`). With signing off there is no
  `trustManifests` field. No `updatedAt` is added, so ETag/304 stay stable.
- `console/server.ts`: the `/.well-known/ai-catalog.json` route now awaits the
  same cached `signedManifest` promise as `/server-card` when R138 is enabled,
  passes the product version and signature to `buildAiCatalog`, and returns
  `500 {"error":"manifest_signing_failed"}` on signing failure.
- Docs: `console/docs/server-card.md` (catalog example plus AI Catalog v0.9
  levels, digest, publisher and Trust Manifest meaning),
  `console/docs/operator-runbook.md` section 38 and `console/CHANGELOG.md`
  under 0.1.72.
- Tests: extended existing `console/tests/server-card.test.ts` (suite count
  stays 88) with catalog `version`, `displayName`, `description`, `publisher`
  (no `did`), `digest` equal to SHA-256 of the exact `/server-card` bytes,
  catalog ETag/304 and byte stability, no `trustManifests` with R138 off, and
  with R138 on a Trust Manifest whose `subject` matches the card digest and
  whose signature verifies (and rejects a changed signature). The existing
  no-token/no-tool-name checks cover the catalog text.

## Local run

Environment: Node 22, `console/node_modules` installed from `package-lock.json`,
no network used by the test (the app binds a loopback port and uses a temporary
`AGENT_ENV_HOME`).

```text
$ cd console && npx tsx tests/server-card.test.ts
PASS R82 Server Card and AI Catalog: identity, schema, Accept/cache/ETag and no secret/tool leaks
PASS R138 signed manifest: Ed25519 valid/invalid signature, digest change, default off and no private key leaks
exit 0
```

The test fetched `/server-card` and `/.well-known/ai-catalog.json` from the
same running app. It recomputed `sha256(cardText)` from the raw response body
and compared it with `entries[0].digest`. It repeated the catalog GET with
`If-None-Match` and got `304`. With `serverManifestSigning: false` the entry
had no `trustManifests` key. With `serverManifestSigning: true` the entry had
one Trust Manifest; its `subject.digest` matched the signed card bytes and
`verifyServerManifestSignature` accepted the manifest and rejected a changed
signature.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | pass |
| `cd console && npx tsx tests/server-card.test.ts` | pass (R82 + R138 + R151 catalog assertions) |
| `cd console && npm run i18n:gate` | pass, OK (103 UI files + server files, 3 allowlisted paths) |
| `cd console && npm run build` | pass |
| root `npm run check:facts` | pass, 385 tools / 52 groups / 88 suites / 0.1.72 |
| `cd console && npm run security:scan` | pass, high=0 medium=74 files=281 packages=391, fresh `docs/proof-security/dependency-scan.md` |
| `cd agent-env-mcp-server && npm run verify:docs` | pass, 29 files, every link and anchor resolves |
| CI on the pushed commit | reported in the agent message after push |
