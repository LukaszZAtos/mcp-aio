# Signed release manifest (`release-manifest.json`) and release trust

Design of the signed release manifest for `mcp-aio` (G7 in
`console/docs/roadmap-2026-12-next.md`, the part that does not need decision
D3), plus the release SBOM and digest-pin additions from R228 (T12 and T14).
**R382 added verification to auto-update when a manifest is present**: the
signature, key, commit, version and file digests are checked before npm and
before the `current` switch, with a one-line refusal on any error. `upgrade`
still works as before, and the key registry is empty until D3 adds a
production key, so a manifest on `main` is refused with `MANIFEST_KEY_UNKNOWN`
until then. Fixture test: `console/tests/release-manifest.test.ts`; auto-update
cases: `console/tests/restart-continuity.test.ts`.

## Goal

Today auto-update downloads the tarball of `main` and trusts what GitHub
returns, and `upgrade` compares the version with the npm registry. A signed
manifest gives a verifiable supply chain:

- a list of release files with SHA-256 and size,
- version, date, commit and tag,
- an Ed25519 signature over the canonical manifest bytes,
- the key id that signed it and a registry of trusted public keys.

The private key never goes into the repository or an image. It lives only in
CI secrets (for example `RELEASE_SIGNING_KEY_PEM` in GitHub Actions), and the
workflow publishes the manifest and signature with the release.

## Release files

A release (tag `v<version>`, for example `v0.1.72`) publishes three artifacts:

| File | Form | Meaning |
| --- | --- | --- |
| `release-manifest.json` | canonical JSON (no BOM, no trailing `\n`) | file list, version, date, algorithm, `keyId`, surface digests |
| `release-manifest.json.sig` | base64url, 64 bytes | Ed25519 signature over the bytes of `release-manifest.json` |
| `release-public-keys.json` | canonical JSON | registry of trusted public keys (active and transitional) |

The signature is **detached** from the manifest. The manifest does not contain
a field signed by itself, and every byte of the manifest is what was signed, as
in the existing audit bundle
(`console/agent-env-mcp-server/src/store/audit-bundle.ts`) and snapshots
(`console/agent-env-mcp-server/src/store/snapshots.ts`).

## Format of `release-manifest.json`

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `schemaVersion` | integer | yes | `1` for this format version. Any other value is rejected. |
| `product` | string | yes | Always `mcp-aio`. |
| `version` | string | yes | Release version (semver, matches `package.json` and `console/package.json`), for example `0.1.72`. |
| `tag` | string | yes | `v` + version, for example `v0.1.72`. |
| `commit` | string | yes | Full 40-character SHA-1 of the commit the release was built from. |
| `createdAt` | string | yes | Creation time, UTC, RFC 3339 (`2026-12-18T12:00:00Z`). |
| `algorithm` | string | yes | Always `Ed25519`. |
| `hashAlgorithm` | string | yes | Always `SHA-256`. |
| `keyId` | string | yes | `ed25519:` plus the first 24 hex characters of SHA-256 over the public key's DER SPKI. |
| `treeDigest` | string | yes | SHA-256 of `canonicalJson(files)`. |
| `files` | array | yes | Sorted list of `{path, sha256, size}` entries; at least one entry; safe relative paths only. |
| `surface` | object | optional | Published surface digests from `console/surface-pin.json` (R228/T14): `toolDescriptionsDigest`, `skillsDigest`, `toolCount`, `skillCount`. Missing or different values produce warnings, never a block. |

### Canonical JSON

Canonical bytes follow `canonicalJson` in
`console/agent-env-mcp-server/src/lib/canonical.ts`: object keys sorted by
UTF-16 code units, no spaces, `undefined` is omitted while `null` stays, arrays
keep their order (so `files` is explicitly sorted), integers without
exponents, strings with standard `JSON.stringify` escaping. Verification
compares `canonicalJson(JSON.parse(raw))` with `raw` byte for byte. A
pretty-printed document or a different key order is rejected with
`MANIFEST_NOT_CANONICAL`, even when the signature matches those bytes. That
closes parser differences such as duplicate keys and field order.

## Ed25519 signature

1. The signer takes the exact bytes of `release-manifest.json`.
2. It signs them with `Ed25519` (`crypto.sign(null, bytes, privateKey)`) and
   writes the base64url result (no `=`) to `release-manifest.json.sig`.
3. The verifier checks canonical bytes first, then the signature with the
   public key named by `keyId` (`crypto.verify(null, bytes, publicKey, sig)`).

`keyId` is bound to the key: `ed25519:` plus the first 24 hex characters of
SHA-256 over the public key's DER SPKI. A key id that does not match the key or
a key missing from the trusted registry is `MANIFEST_KEY_UNKNOWN`.

## Public key and trust

- **Trust anchor:** `release-public-keys.json` ships in the repository root
  and is copied to `/app/release-public-keys.json` in the console image. R382
  ships it with `"keys": []`: creating the production key pair and adding the
  public key to the registry is still part of decision D3, and until then an
  available manifest is refused with `MANIFEST_KEY_UNKNOWN`.
  Verification reads the **installed** copy from the package or image, not the
  copy from a downloaded tarball; otherwise a compromised branch could replace
  the key together with the code.
- Auto-update may also compare the key with a copy fetched over HTTPS from
  `raw.githubusercontent.com` to detect drift, but the installed copy decides;
  a mismatch ends the cycle as `verification_failed` with
  `MANIFEST_KEY_MISMATCH`.
- Registry format:

```json
{"keys":[{"keyId":"ed25519:0123456789abcdef01234567","publicKeyPem":"-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA...\n-----END PUBLIC KEY-----\n","status":"active","notBefore":"2026-12-18T00:00:00Z","notAfter":null}],"schemaVersion":1}
```

- `status` is `active` (new signatures), `previous` (still accepted for older
  releases) or `retired` (rejected). The publisher always signs with one
  `active` key.
- The private key (PKCS8 PEM, Ed25519) exists only as a CI secret. The local
  test generates its own key pair in memory and never uses a production key.

## Key rotation

1. Generate a new Ed25519 pair offline; store the private key as a new CI
   secret and add the public key to `release-public-keys.json` as `active`.
2. Change the previous `active` key to `previous` (it stays valid with
   `notAfter` at the end of the transition period, for example 12 months). A
   release signed with that key still verifies.
3. From that release on, the workflow signs with the new key (`keyId` in the
   manifest names the new key); old releases are not re-signed.
4. The new registry ships in the next release. Installations with the old
   registry reject the new manifest with `MANIFEST_KEY_UNKNOWN` until they get
   the registry with the new key, so announce the rotation in the CHANGELOG and
   perform it at least one release in advance.
5. After the transition period, change `previous` to `retired` and remove the
   private key from CI secrets. A `retired` key cannot return as `active` (the
   manifest version and `keyId` never change).

## Example manifest

A shortened example (the real file lists every release file and is one line
without spaces):

```json
{"algorithm":"Ed25519","commit":"0123456789abcdef0123456789abcdef01234567","createdAt":"2026-12-18T12:00:00Z","files":[{"path":"console/package.json","sha256":"2f5a6f1c0e6b0d6a6f8f1c1e9a3b7d4c5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b","size":2148},{"path":"package.json","sha256":"9b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c","size":1320}],"hashAlgorithm":"SHA-256","keyId":"ed25519:0123456789abcdef01234567","product":"mcp-aio","schemaVersion":1,"surface":{"skillCount":6,"skillsDigest":"6fc6952a3e1937624988fed4ed477973ca8b7ca0e5751ebc81656d35e03f55b8","toolCount":382,"toolDescriptionsDigest":"5036a36ff4f3a52565ca1ff7ac55fb3888fb76c13ef9847010eec59c84caa2e0"},"tag":"v0.1.72","treeDigest":"7c1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e","version":"0.1.72"}
```

The signature file `release-manifest.json.sig` contains for example `5Hq3...`
(64 bytes base64url, no newline).

## Verification codes

| Code | Condition |
| --- | --- |
| `OK` | Canonical manifest, valid signature, known trusted key, matching version, all files present with the right size and SHA-256, no unlisted files. |
| `MANIFEST_PARSE` | File missing, not UTF-8, invalid JSON or wrong field shape. |
| `MANIFEST_NOT_CANONICAL` | File bytes differ from `canonicalJson` of the parsed document. |
| `MANIFEST_SIGNATURE_INVALID` | Ed25519 signature does not verify with the public key. |
| `MANIFEST_KEY_UNKNOWN` | `keyId` is not in the registry, key is `retired`, key id does not match the key fingerprint, or signature file is missing. |
| `MANIFEST_VERSION_MISMATCH` | `version`/`tag` differs from the expected release version (or `tag` is not `v` + `version`). |
| `MANIFEST_FILE_MISSING` | A listed file is absent from the archive. |
| `MANIFEST_FILE_SIZE_MISMATCH` | File size differs from `size`. |
| `MANIFEST_FILE_DIGEST_MISMATCH` | File SHA-256 differs from `sha256`. |
| `MANIFEST_FILE_UNLISTED` | The archive contains a file outside the list (except manifest and signature) or a dangerous path (`..`, absolute). |
| `MANIFEST_TREE_DIGEST_MISMATCH` | `treeDigest` differs from SHA-256 of `canonicalJson(files)`. |

Check order is fixed: parse and shape, canonical bytes, `treeDigest`,
`keyId`/signature, version, files (missing first, then size and SHA-256,
finally unlisted files). The first error ends verification; the message gives
the code and a short reason without secrets.

## What the fixture test covers

`console/tests/release-manifest.test.ts` is a standalone verifier fixture
(using `canonicalJson` and `node:crypto`, no new packages). It:

1. generates an Ed25519 key pair (`generateKeyPairSync('ed25519')`) and builds
   a release directory with two files, the manifest and the signature;
2. checks that the good manifest passes (`OK`) and that the signature matches
   `canonicalJson`;
3. rejects: a tampered file (`MANIFEST_FILE_DIGEST_MISMATCH`), wrong version
   (`MANIFEST_VERSION_MISMATCH`), missing file (`MANIFEST_FILE_MISSING`), bad
   signature (`MANIFEST_SIGNATURE_INVALID`), unknown key
   (`MANIFEST_KEY_UNKNOWN`), an unlisted file (`MANIFEST_FILE_UNLISTED`) and a
   non-canonical manifest (`MANIFEST_NOT_CANONICAL`).
4. checks the R228/T12 CycloneDX SBOM generator and validator, the release
   artifact presence check, and the workflow markers (see below);
5. checks the R240 release manifest generator (canonical bytes, key id, file
   list, tree digest, surface fields, self-verification, missing-key failure),
   `publish:registry --dry-run` without an installed `mcp-publisher`, and the
   release workflow order (sign before the presence check).

This fixture test does not touch `console/src/server/auto-update.ts` or
`agent-env-mcp-server/src/upgrade.ts`; the auto-update verifier is covered in
`console/tests/restart-continuity.test.ts` and `console/src/server/release-manifest.ts`.

## CycloneDX SBOM and attestation (R228 / T12)

`agent-env-mcp-server/scripts/sbom.mjs` generates a CycloneDX 1.5 JSON BOM
from the committed `package.json` and `package-lock.json` (no new dependency).
It contains `bomFormat: "CycloneDX"`, `specVersion: "1.5"`, `serialNumber`,
`version`, `metadata.component` with the package name and version, and one
`library` component per lockfile package with `purl`, integrity hash and
scope. `node scripts/sbom.mjs --validate <file>` validates the fields before
use.

`.github/workflows/release.yml` now packages the release tarball first
(`npm pack --pack-destination release`), records its SHA-256, generates and
validates `sbom.cdx.json` in the `release` directory, and signs a GitHub SBOM attestation with
`actions/attest-sbom@v2` where `subject-path` is the packed tarball and
`sbom-path` is the SBOM. The attestation is therefore bound to the tarball's
digest, and both publish commands publish that same tarball path. The job has
`attestations: write` and uploads `sbom.cdx.json`, `sbom.cdx.json.sha256`,
`npm-tarball.sha256` and the manifest files as the `release-sbom` artifact.
`distribution.yml` generates and attests the same SBOM for every packed
tarball and uploads it as the `sbom` artifact.

Before any registry query or publish, the release job creates the manifest
with `node scripts/release-manifest.mjs` and signs it with the
`RELEASE_SIGNING_KEY_PEM` repository secret (PKCS8 PEM Ed25519). The generator
lists every file in the release directory (tarball, SBOM, checksum files),
computes `treeDigest`, copies the four surface fields from
`console/surface-pin.json`, verifies its own signature and writes the canonical
manifest and detached signature. It then runs
`node scripts/require-release-artifacts.mjs release`. That is a **presence
check only**: it does not verify the signature and does not enable enforcement
in auto-update or `upgrade` (T11 waits for D3). A tag run without the secret
stops at the generator step with a clear message before publishing; the files
stay in `agent-env-mcp-server/release/` for the workflow artifact.

Details of the release path and manual checks are in
[`agent-env-mcp-server/docs/releasing.md`](../../agent-env-mcp-server/docs/releasing.md).

## Surface digest pin in the release manifest (R219 / R228 T14)

`console/surface-pin.json` stores the SHA-256 digests of the published tool
descriptions and published skill texts (`toolDescriptionsDigest`,
`skillsDigest`) plus `toolCount` and `skillCount`; generate it from `console/`
with `npm run surface:pin`. The signed server manifest in
`console/src/server/server-manifest.ts` carries the same pair as its optional
`surface` object, and the release manifest format has the same optional
`surface` metadata (example above). The release step can include
`surface-pin.json` in the manifest `files` list so its bytes are bound by
`release-manifest.json` and copy the two digest fields into `surface`.

Comparison is **warn-only**: a matching digest is fine, a different digest
produces a `digest_mismatch` warning, and a missing manifest entry or missing
observed digest produces a `digest_missing` warning. Nothing is blocked or
throws. The shared helper lives in
`console/agent-env-mcp-server/src/lib/surface-manifest.ts` and is re-exported
from `console/src/server/server-manifest.ts`. The optional manifest surface
entry may also carry `bridgeDescriptionsDigest`; bridge observations are
reported only when bridge tools are present, and a missing bridge entry warns
without blocking. A signed Server Card from an older release without `surface`
still verifies.

`doctor` prints a `manifest digests` line beside its existing `surface pin` and
`bridge pin` lines, comparing the client `tools/list`, the local skills cache
and any bridge-pinned descriptions with the surface entry. `npm run
security:scan` runs the same comparison over the current registered surface,
the playbook/promoted skills and any bridge-pinned descriptions and writes the
result to `console/docs/proof-security/dependency-scan.md`; its `high=0` gate
is unchanged. R219's poisoning scanner keeps its seven classes and warn-only
behavior unchanged. Tests in `console/tests/poisoning-scanner.test.ts` cover a
matching digest, a mismatching digest warning (no exception or block), a
missing manifest entry warning and the optional bridge digest;
`console/tests/server-card.test.ts` checks the signed card/well-known/Trust
Manifest surface fields, tamper rejection and backward verification of an old
signature without `surface`. This does not enforce the manifest signature and
does not change auto-update or `upgrade`; those steps still wait for D3.
Details: [poisoning-scanner.md](poisoning-scanner.md).

## Implementation plan after decision D3

The following work is **outside R211** and is not done yet.

1. **Shared verifier** — a new `release-manifest.ts` module in
   `console/agent-env-mcp-server/src/lib/` (and a console equivalent or package
   export) with `canonicalManifestBytes`, `verifyReleaseManifest`,
   `loadTrustedKeys` and the error codes above; unit tests move the fixture
   cases.
2. **Release publication** — the workflow in `.github/workflows/` (on tag `v*`)
   builds the release tarball, hashes files and sizes, creates the canonical
   manifest, signs it with a key from CI secret (`RELEASE_SIGNING_KEY_PEM`,
   CI secrets only, never in the repository), and uploads the manifest,
   signature and checksums as workflow artifacts. R240 added the manifest
   generator `agent-env-mcp-server/scripts/release-manifest.mjs`; publishing the
   manifest and public-key registry in a GitHub Release, and adding the trust
   anchor to the package, still remain after D3.
3. **Auto-update before build** — in `console/src/server/auto-update.ts`, after
   downloading the tarball and before `npm ci`/`npm run build`, fetch the
   manifest and signature for the SHA, verify the signature, `keyId` and
   version, check files and unlisted files. An error ends the cycle as
   `verification_failed`, does not change `current`, does not build or restart;
   `state.json` and the status endpoint get `verificationCode` without secrets.
4. **Auto-update before switching `current`** — after building and the health
   check, and before swapping the `current` symlink, check again that files in
   `versions/<sha>/` match the manifest (the build must not replace code). Only
   then swap `current` atomically and restart with code `75`.
5. **`upgrade`** — in `agent-env-mcp-server/src/upgrade.ts`, before
   `npm install -g`, fetch the release manifest for the `latest` version from
   the GitHub Release, verify the signature and version; after installation
   check the installed package files against the manifest before running
   `doctor`. Missing manifest, unknown key or mismatch exits with code `1` (or
   `2` with rollback after installation), without state changes.
6. **Disable only in tests** — the explicit variable
   `AGENT_ENV_RELEASE_VERIFY=off` (exactly that value) skips verification only
   in tests and offline work; every such run logs the warning `release
   verification disabled by AGENT_ENV_RELEASE_VERIFY=off`. Every other value
   (including absent) requires verification. After D3 verification is on by
   default.
7. **Tests and documentation** — auto-update tests with a mocked GitHub (good
   manifest passes, tampered file, bad signature and unknown key rejected
   before build and before switching `current`), `upgrade` tests with a local
   stub, a `console/CHANGELOG.md` entry, updates to
   `console/docs/auto-update.md` and `console/docs/upgrade.md` with the new
   variable and error codes, and a proof from the implementation round.

## Out of scope for R211

- no enforcement of verification in auto-update or `upgrade`,
- no publication of a production manifest and key,
- no version, tool, group, suite or gate changes.
