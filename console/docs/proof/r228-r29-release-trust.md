# R228 / R29 — release trust: SBOM, RFC 8707 checks, surface digest pin (T12, T13, T14)

## Summary

This round implements the three release-trust items from
`console/docs/roadmap-2026-12-next.md` (research `console/docs/research/round24-2026-12.md`)
that do not depend on decision D3. T11 (enforced release-manifest signature) is
not started and still waits for D3. No new MCP tool was registered, the version
stays 0.1.72, and the counts stay 381 tools / 52 groups / 88 suites / 7 profiles.
Ranking, tool rules by ID or name, gate thresholds and auto-update/`upgrade`
behavior are unchanged.

## T12 — CycloneDX SBOM and release artefact presence check

- `agent-env-mcp-server/scripts/sbom.mjs`: dependency-free CycloneDX 1.5
  generator over the committed `package.json` and `package-lock.json`, with a
  built-in `--validate` check (schemaVersion, bomFormat, root component
  `name`/`version`, component list, dependency references). No existing SBOM
  generator was present in the repository; the existing dependency scan in
  `console/scripts/dependency-scan.mts` only reports dependency findings and is
  not a CycloneDX producer.
- `agent-env-mcp-server/scripts/require-release-artifacts.mjs`: presence-only
  check for `release-manifest.json` and `release-manifest.json.sig` in a release
  directory; exits 1 when either is missing or empty. It does not enable signed
  manifest enforcement (that is T11/D3).
- `.github/workflows/release.yml`: the tag workflow packs the tarball first,
  records its SHA-256, generates and validates the SBOM file `sbom.cdx.json`
  in the `release` directory, attaches
  a GitHub SBOM attestation with `actions/attest-sbom@v2` bound to the tarball
  digest, publishes the exact packed tarball, uploads the SBOM/manifest
  artifacts, and runs the presence check before the registry publish step.
  `distribution.yml` generates, attests and uploads the same SBOM for its
  tarball artefacts.
- Documentation: `agent-env-mcp-server/docs/releasing.md` (SBOM and attestation
  section), `console/docs/release-manifest.md` (now in English, with T12 and T14
  sections), `console/CHANGELOG.md`.
- Tests in `console/tests/release-manifest.test.ts`: R211 fixture test plus R228
  T12 tests that run the generator/validator, check schemaVersion, name/version
  and components, check the presence helper exit code 1 without artefacts, and
  check the workflow markers.
- Local SBOM check: `node scripts/sbom.mjs --root agent-env-mcp-server ...`
  produced CycloneDX 1.5 with 47 components, root `agent-env-mcp-server`
  version `0.2.0`, and the validator accepted it. The presence helper exited 1
  when the release directory had no manifest or signature. The GitHub Actions
  workflow itself was not executed in this environment; tests check its markers
  only.

## T13 — RFC 8707 resource and audience validation

- Audited every OAuth token path in `console/src/server/oauth.ts`:
  `/authorize`, authorization code exchange, refresh-token rotation,
  `client_credentials` and ID-JAG exchange all bind tokens to this server's
  `<base>/mcp` resource and expected audience.
- Fixed one gap: refresh-token exchange ignored an empty or non-string
  `resource` parameter. It now rejects it with `invalid_target`. Valid tokens
  and the happy path are unchanged.
- Extended `console/tests/oauth-discovery.test.ts` with negative cases: foreign
  or empty `resource` on authorization code exchange (plus a valid-resource
  positive case), empty `resource` on refresh, foreign `resource`/`aud` claims
  and request resource on ID-JAG, an ID-JAG assertion presented as a bearer
  token, an unparsable assertion, and empty `resource` on `client_credentials`.
  The existing foreign-resource/foreign-`aud` cases remain.
- `console/docs/operator-runbook.md` section 38 documents the checks and the
  limits: opaque tokens have no JWT `aud`, one `AGENT_ENV_HOME` serves one
  resource, and the validation is limited to what the server and clients
  present (no change for valid tokens).

## T14 — Surface digest pin in the release manifest (warn-only)

- New shared helper `console/agent-env-mcp-server/src/lib/surface-manifest.ts`
  (`surfaceDigestEntry`, `extractManifestSurface`, `compareSurfaceDigests`).
  `console/src/server/server-manifest.ts` carries the optional `surface` object
  with `toolDescriptionsDigest`, `skillsDigest`, `toolCount`, `skillCount` from
  `console/surface-pin.json` (R219); the Server Card, well-known manifest and
  Trust Manifest include it. Old signatures without `surface` still verify, and
  a changed surface digest is rejected.
- `console/server.ts` reads the surface pin when signing the manifest.
- `compareSurfaceDigests` returns warnings only:
  - matching digests: no warnings, `ok: true`;
  - different digest: `digest_mismatch` warning with source and short digests;
  - missing manifest entry or missing observed digest: `digest_missing`
    warning;
  - optional `bridgeDescriptionsDigest` in the manifest is compared when
    bridge-pinned tools are present; absent bridge entry warns, never blocks.
- `console/agent-env-mcp-server/src/doctor.ts` adds a `manifest digests` line
  comparing client `tools/list`, the local skills cache and bridge-pinned
  descriptions; the existing `surface pin`, `bridge pin` and `poisoning *`
  lines stay. `console/scripts/dependency-scan.mts` runs the same comparison
  and writes the result to `console/docs/proof-security/dependency-scan.md`;
  the R219 seven poisoning classes, warn-only scanner and `high=0` gate are
  unchanged.
- Tests: `console/tests/poisoning-scanner.test.ts` covers matching digest,
  mismatching digest warning (no throw/block), missing manifest entry warning,
  missing skills entry and optional bridge digest. `console/tests/server-card.test.ts`
  covers surface fields in card/well-known/Trust Manifest, tamper rejection and
  backward verification of an older signature without `surface`.
- Documentation: `console/docs/release-manifest.md` (T14 section),
  `console/CHANGELOG.md`. Nothing is blocked; signed-manifest enforcement stays
  off until D3.

## Commits

- T12: `c3fa0d48` — `feat(release): add CycloneDX SBOM and release artifact check (R228/T12)`
  (the two workflow files are in the adjacent commit `ec03363e`, because the
  temporary GitHub Actions push token cannot modify workflow files; the
  integration API applied the same T12 workflow diff)
- T13: `18815d38` — `fix(oauth): enforce RFC 8707 resource and audience on all token paths (R228/T13)`
- T14: `863b2455` — `feat(release): pin surface digests in the release manifest (R228/T14)`

While this round was in progress, other rounds landed on `origin/main` (R222,
R223 and test-isolation fixes). The three commits were rebased on top without
changing their scope. The only conflict was
`console/docs/proof-security/dependency-scan.md`; it was resolved by taking the
upstream report and regenerating it with `npm run security:scan` on the merged
tree (`high=0 medium=78 files=305 packages=391 surfacePin=match
surfaceManifest=match`). The temporary workflow file and its debug file were
removed from the tree as part of the push; `_unused-keys.mjs` and `console/p3/`
were left untracked and not committed.

Before each commit `git pull --rebase --autostash origin main` was run. The
first pull brought in R222 (`8fb457e1`); its `console/CHANGELOG.md` conflicted
with our entries. Both sides were kept (R222 site-copy entry and our R228
entries); no fragment was dropped. A later rebase merged the R223 and
R222/R227 follow-ups and resolved the dependency-scan report conflict by
regenerating the report on the merged tree. No fragment of this round was
deferred.

## Gates

| Gate | Result |
| --- | --- |
| `console/`: `npm run lint` | PASS |
| `console/`: `npm run build` | PASS (client + server bundle) |
| `console/`: `npm run i18n:gate` | PASS (108 UI files + server files) |
| `console/`: full `npm test` | PASS, exit 0 on the merged tree (all suites in the `test` script) |
| `console/`: `npm run security:scan` | PASS, `high=0 medium=78`, `surfacePin=match surfaceManifest=match` |
| `agent-env-mcp-server/`: `npm test` | PASS, 557 passed / 0 failed |
| `agent-env-mcp-server/`: `npm run verify:docs` | PASS |
| root: `npm run check:facts` | PASS (0.1.72, 381 tools in 52 groups, 88 test suites, 7 profiles) |

Focused checks run during the work: `npx tsx tests/oauth-discovery.test.ts`
(PASS all OAuth suites including new negative cases), `npx tsx
tests/poisoning-scanner.test.ts` (PASS R219 + R228 T14), `npx tsx
tests/server-card.test.ts` (PASS R82 + R138 with surface checks), `npx tsx
tests/release-manifest.test.ts` (PASS R211 + R228 T12), `node
scripts/doctor-config.test.mjs` (PASS).

### Full console `npm test`

The full console test suite was run as one `npm test` invocation on the merged
tree; all suites in `console/package.json` `test` passed with exit 0. The final
`PASS` lines included R211 release manifest, R228 T12, R219 poisoning scanner
and R228 T14 surface manifest digests; there were no assertion failures. The
focused reruns after the rebase (`release-manifest`, `poisoning-scanner`,
`server-card`, `lint`) also passed.
