# R240 — Release readiness audit for public 0.2.0

## Scope and constraints

Audit of the whole release path on `main` (rebased onto R225 `a252fc9c`): npm package, MCP
registry entry (`agent-env-mcp-server/server.json`), registry scripts, SBOM,
release and distribution workflows, release manifest and signature, release
docs, and MCPB/OCI packaging. No `npm publish`, no tag, no version bump, no
threshold/ranking/set/limit change, no force push. The package version stays
`0.2.0` (`agent-env-mcp-server/package.json` and `server.json`); the console
version stays `0.1.72` (400 tools / 53 groups / 88 suites / 7 profiles).
Decisions D3 (mandatory manifest signature), D4 and D10 (npm, MCP Registry,
AI Catalog, one 0.2.0 line) remain with Lukasz.

## What was checked

### npm package and tarball

- `npm pack --pack-destination /tmp/r240-pack2` from `agent-env-mcp-server/`:
  exit 0, 303 files, 671.6 kB packed (671,640 bytes), 2.8 MB unpacked,
  `agent-env-mcp-server-0.2.0.tgz`.
- Tarball contains `package/dist/index.js`, `dist/index.d.ts`, `README.md`,
  `LICENSE`, `CHANGELOG.md`, `package.json`, `mcp.example.json` and 28 files
  under `package/docs/`; no `node_modules`, `proof`, `.agent-env` or `.env`
  entries were found.
- `npm publish --dry-run`: exit 0; reports `agent-env-mcp-server@0.2.0`,
  name/version correct, public access default, dry-run warning about login is
  expected and no publish happened.
- `npm run verify:install`: exit 0, "all checks passed against the installed
  tarball". It installed the tarball into an empty folder, ran `--version` and
  the stdio MCP handshake: 88 tools in the package server, the coding subset
  has 53 entries, `memory_set`/`memory_get` work, and the dashboard login token
  flow works. This is the package-level 88 tools / 22 groups registry, separate from
  the console catalog (400 tools).
- `npm run verify:registry` (offline): exit 0; 11 checks agree that
  `package.json` and `server.json` describe
  `io.github.LukaszZAtos/agent-env-mcp-server` = `agent-env-mcp-server@0.2.0`
  on npm, with public remote `https://your-server.example/mcp?profile=gateway`
  (streamable-http, no localhost, credentials or secret parameters).

### Registry, SBOM and manifest

- `agent-env-mcp-server/scripts/sbom.mjs --output ... --timestamp
  2026-12-18T00:00:00Z` and `--validate`: exit 0; CycloneDX 1.5,
  `agent-env-mcp-server` 0.2.0, 47 components, valid. The release workflow also
  stores `sbom.cdx.json.sha256` and signs the GitHub SBOM attestation with
  `actions/attest-sbom@v2` bound to the packed tarball.
- `npm run publish:registry -- --dry-run`: previously failed with exit 127
  when `mcp-publisher` was not installed, although the docs promised a no-network
  command preview. Fixed and tested; it now exits 0 and prints the validate and
  publish commands with a clear note that `mcp-publisher` v1.8.27+ is needed for
  a real run. A real `validate`, `login` or `publish` was not run locally
  because the binary is absent; CI's `MCP Registry entry` job downloads the CLI
  and runs `mcp-publisher validate server.json` on pushes.
- Release manifest: the format, fixture test and verification codes exist in
  `console/docs/release-manifest.md` and `console/tests/release-manifest.test.ts`.
  The trust anchor file `release-public-keys.json` is **not yet in the
  repository or tarball**; it is part of the D3 work and is now described as
  planned, not present.

### Workflows

- `.github/workflows/release.yml` (tag `v*` only):
  - toolchain check (Node >= 22.14, npm >= 11.5.1), tag equals `v` + package
    version, tagged commit is an ancestor of `origin/main`, `npm ci`,
    `npm test`, `npm run verify:install`;
  - packs the tarball into the release directory, records its SHA-256,
    generates/validates the SBOM and stores its SHA-256, signs the SBOM
    attestation;
  - **gap fixed:** it previously required `release-manifest.json` and its
    `.sig` via `require-release-artifacts.mjs`, but no step created or signed
    them, so every tag run would stop before publishing. A new step now runs
    `scripts/release-manifest.mjs` with the `RELEASE_SIGNING_KEY_PEM` secret,
    then the existing presence check runs, then the artifacts are uploaded;
  - asks npm whether the version exists (refuses a published version), chooses
    the first-release `NPM_TOKEN` path or the OIDC trusted-publisher path, reads
    the version back up to five times, and prints the tarball URL.
  - No `workflow_dispatch` exists for this workflow; a tag is the only trigger.
    Steps were checked locally where possible and by marker assertions in tests,
    but the full tag workflow itself cannot be executed without publishing.
- `.github/workflows/distribution.yml`:
  - triggers on `main` push, pull request and `workflow_dispatch`;
  - package job builds/packs with Node 22, checks required files and absence of
    state, generates/validates SBOM, attests on non-PR runs, runs
    `npm publish --dry-run`, installs the tarball globally and runs
    `probe-mcp.mjs`, uploads tarball and SBOM artifacts;
  - composite action job downloads the tarball and uses
    `.github/actions/agent-env` like a consumer, with a non-secret test token;
  - image job builds the root `Dockerfile` on main only, starts the container,
    checks `/api/health`, runs the MCP probe and pushes
    `ghcr.io/lukaszzatos/mcp-aio` (commit SHA and `latest`) with
    `GITHUB_TOKEN` and `packages: write`; it logs in with `docker/login-action@v3`.
  - Not executed locally: Docker is not installed in this workspace and the
    jobs need GitHub Actions. The workflow YAML and markers are covered by
    tests; the documented image size is a historical measurement from an earlier
    commit and was not re-measured.
- Secret audit: the release path names only `NPM_TOKEN` (first release only,
  removable after trusted publishing), the existing GitHub token for ghcr, and
  now `RELEASE_SIGNING_KEY_PEM` for manifest signing. No secret value was
  invented, written to a file or printed. `RELEASE_SIGNING_KEY_PEM` must be
  created by the owner (D3).

### MCPB and OCI

- MCPB: no `.mcpb` manifest, build script or workflow exists. The package
  roadmap lists an MCPB/OCI distribution milestone for 0.8; MCPB is not part of
  the current 0.2.0 release path.
- OCI: the repository has a root `Dockerfile` for the MCP server image and
  `console/Dockerfile` for the console image (the console image is built and
  smoke-tested in `ci.yml`). The server image is built and pushed by
  `distribution.yml` on `main`; locally it could not be built or run because
  Docker is unavailable. The image is a server image, not the marketing site.

### Docs audit

- `docs/distribution.md` still claimed 263 files / 534 kB / 2.2 MB unpacked.
  Updated to the measured 303 files, 671.6 kB (671,640 bytes) packed, 2.8 MB
  unpacked.
- `console/docs/release-manifest.md` example still had the old count (378) and the old
  tool-description digest. Updated to the current 382 count and the current
  `console/surface-pin.json` digest; the public-key trust anchor is now marked
  planned instead of claiming it is already packaged; the T12 section describes
  the R240 generator/signing step and the presence-only limit.
- `agent-env-mcp-server/docs/releasing.md` updated for the manifest step, the
  `RELEASE_SIGNING_KEY_PEM` secret, its failure row, and the fact that
  `publish:registry --dry-run` works before the CLI is installed.
- `console/docs/auto-update.md` no longer says the manifest is only designed at
  all: it states that the release generator/signing exists since R240, while
  verification in auto-update and `upgrade` is still not enforced (D3).

## Safe fixes in this round (all with tests)

1. **Release manifest signed before publish** —
   `agent-env-mcp-server/scripts/release-manifest.mjs` builds the canonical
   manifest from the release directory files, computes SHA-256/size for each,
   computes `treeDigest`, copies the four surface fields from
   `console/surface-pin.json`, derives `keyId` from the public half, signs with
   the Ed25519 PKCS8 PEM from `RELEASE_SIGNING_KEY_PEM`, verifies its own
   signature and writes `release-manifest.json` and its `.sig` (canonical JSON,
   no trailing newline). Missing/invalid key fails with an actionable message
   and writes no manifest. `.github/workflows/release.yml` now runs this step
   before `require-release-artifacts.mjs release`.
2. **`publish:registry --dry-run` works without the CLI** — it previews the
   validate/publish commands and reports whether `mcp-publisher` is missing or
   too old, without requiring a binary or network. A real run still requires
   v1.8.27+ and fails closed.
3. **Stale release docs corrected** — tarball counts/size, manifest example
   surface counts/digest, trust-anchor status, signing step and the dry-run
   behavior.
4. **Tests extended** in `console/tests/release-manifest.test.ts`: generated
   manifest self-verifies through the existing fixture verifier, checks canonical
   bytes, key id, sorted files, surface fields, 64-byte base64url signature,
   missing-key failure and no leaked key; checks registry dry-run without a
   binary; checks workflow markers and that manifest signing appears before the
   presence check.

## Day-of-release checklist (after Lukasz's decisions)

Do not run the tag step until D3/D4/D10 are answered.

### A. Decisions and prerequisites

- [ ] D3: decide whether signed manifest verification becomes mandatory in
      auto-update/`upgrade`. If yes, generate an Ed25519 key pair offline, add
      the public key to a committed trust-anchor file (the planned
      `release-public-keys.json`), include it in the package/repository, and
      store the PKCS8 private key as the `RELEASE_SIGNING_KEY_PEM` GitHub
      Actions secret. Never commit the private key.
- [ ] D4/D10: decide the public 0.2.0 version line. Today the Python/Node server
      package is 0.2.0 while the console is 0.1.72; bumping the console and site
      facts is a separate version change and is **not** done in this round.
- [ ] Decide the first npm publish route: if `agent-env-mcp-server` is not on
      npm yet, create a granular npm token with read/write access to all
      packages and bypass 2FA, save it as the `NPM_TOKEN` repository secret.
      After the first publish, register the trusted publisher (organization or
      user `LukaszZAtos`, repository `mcp-aio`, workflow filename `release.yml`,
      environment empty), then delete the `NPM_TOKEN` secret and revoke the
      token.
- [ ] Decide whether MCPB is in scope for 0.2.0 (currently not built) and
      whether the server-only ghcr image is the intended OCI artifact.
- [ ] Confirm the `MCP Registry entry` CI job is green on the release commit
      (it validates `server.json` with the registry CLI; no login/publish).

### B. Local pre-flight on the release commit

- [ ] `git status` clean on `main`; `git pull --rebase` and confirm the commit
      is on `origin/main`.
- [ ] `cd agent-env-mcp-server && npm ci && npm test` — expect build,
      557 package tests, `verify:registry`, `verify:docs`, smoke all passing.
- [ ] `npm run verify:install` — expect "all checks passed against the
      installed tarball" and 88 tools.
- [ ] `npm pack --dry-run` / `npm publish --dry-run` — expect 303 files,
      `agent-env-mcp-server@0.2.0`, no publish.
- [ ] `npm run verify:registry` — expect 11 `ok` checks.
- [ ] `npm run publish:registry -- --dry-run` — expect two command lines, no
      network; install `mcp-publisher` v1.8.27+ for a real validate/publish.
- [ ] `node scripts/sbom.mjs --output release/sbom.cdx.json` and `--validate`
      (with a clean release directory or a temporary path) — expect CycloneDX
      1.5 with 47 components.
- [ ] With a non-production test PRIVATE key in `RELEASE_SIGNING_KEY_PEM`, run
      `node scripts/release-manifest.mjs --dir <temp-dir> --version 0.2.0 --tag
      v0.2.0 --commit <full-sha> --surface ../console/surface-pin.json` and
      `node scripts/require-release-artifacts.mjs <temp-dir>`; expect a signed
      manifest, presence OK, and no key in output. Never use the production key
      locally.
- [ ] `cd console && npm run lint && npm run build && npm run i18n:gate && npm
      test && npm run security:scan`; from repo root
      `MCP_AIO_DIR=$(pwd) npm run check:facts` — expect high=0, surface pins
      match, 400 tools / 53 groups / 88 suites / 7 profiles.

### C. Tag and npm release

- [ ] Confirm the GitHub Actions secret `RELEASE_SIGNING_KEY_PEM` exists (D3)
      and, for a first npm release, `NPM_TOKEN`. Confirm no other new secret is
      needed.
- [ ] `git tag -a v0.2.0 -m "agent-env 0.2.0"` and
      `git push origin v0.2.0`.
- [ ] Watch `.github/workflows/release.yml`; each step must pass:
      toolchain, tag/version match, tag on `origin/main`, `npm test`,
      `verify:install`, pack tarball and digest, SBOM generate/validate,
      manifest sign + presence check, upload `release-sbom` artifact, registry
      name/version query, publish (token path first time, OIDC afterwards), and
      read-back of `agent-env-mcp-server@0.2.0`.
- [ ] If any step before the registry query fails, fix on `main`, move to a new
      commit and re-tag; never reuse a published version. If publish succeeded
      but read-back lags, check `npm view agent-env-mcp-server@0.2.0 version` by
      hand before any other action.
- [ ] Read back from the registry:
      `npm view agent-env-mcp-server version`,
      `npm view agent-env-mcp-server@0.2.0 dist.tarball`,
      `npm view agent-env-mcp-server@0.2.0 --json | grep -i attestation`,
      `npx agent-env-mcp-server --version`.
- [ ] Verify the GitHub attestation with `gh attestation verify
      ./release/<tarball> --repo LukaszZAtos/mcp-aio` and download the
      `release-sbom` artifact for the manifest, signature, SBOM and checksums.

### D. MCP Registry, AI Catalog and distribution

- [ ] Install `mcp-publisher` v1.8.27+ (macOS/Linux release tarball or
      Homebrew). From `agent-env-mcp-server/`: run
      `mcp-publisher validate server.json`, then `mcp-publisher login github`
      (device flow, manual), then `npm run publish:registry`.
- [ ] Read back the entry:
      `curl -s "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.LukaszZAtos/agent-env-mcp-server"`.
- [ ] Check the registry AI Catalog lists the Server Card for the entry after
      publication; the repository does not publish the catalog. Confirm the
      remote gateway `https://your-server.example/mcp?profile=gateway` and
      `https://your-server.example/server-card` answer.
- [ ] After the first npm release, register the npm trusted publisher, delete
      `NPM_TOKEN`, revoke the token, and consider disallowing tokens on the
      package.
- [ ] Confirm the `Distribution`/`Container image` workflow on `main` pushed
      the ghcr image; make the ghcr package public in its settings if anonymous
      pulls are intended. Re-measure image size if docs need the current number.
- [ ] If MCPB is approved later, build and test it before adding it to the
      release path; it is absent today.

## Gates run in this round

- Console: `npm run lint` exit 0, `npm run build` exit 0,
  `npm run i18n:gate` exit 0, full `npm test` exit 0 (including
  `release-manifest.test.ts` with R240 tests), `npm run security:scan` exit 0:
  `high=0 medium=80 files=315 packages=394 poisoningTools=382 poisoningSkills=6
  poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0
  surfacePin=match surfaceManifest=match`.
- Package: `npm test` exit 0 (557 passed, 0 failed; build, test gate,
  `verify:registry`, `verify:docs`, smoke), `npm run verify:install` exit 0,
  `npm run verify:registry` exit 0, SBOM generate/validate exit 0,
  `npm publish --dry-run` exit 0, `publish:registry --dry-run` exit 0.
- Root: `MCP_AIO_DIR=$(pwd) npm run check:facts` exit 0: 0.1.72, 400 tools in
  53 groups, 88 test suites, 7 client profiles (local checkout).
- Not checked here: Docker build/run (no Docker in workspace), live GitHub
  Actions run of release/distribution workflows, live npm publish / registry
  publish / login (forbidden for this round), `mcp-publisher validate` against
  the live registry (binary absent locally, CI job covers it on pushes), MCPB
  (not implemented).

## Gaps and decisions for Lukasz

1. **D3 / signing key and trust anchor.** The release workflow now signs the
   manifest with `RELEASE_SIGNING_KEY_PEM`, but the production key does not
   exist yet and `release-public-keys.json` is not in the repository/package.
   A tag without the secret fails at the generator step. Enforced verification
   in auto-update and `upgrade` (T11) is still not implemented.
2. **D4/D10 / one 0.2.0 line.** The server package and registry entry are
   0.2.0, the console is 0.1.72, and the site facts report 0.1.72; the public
   release version decision and any bump/site rebuild/deploy are open. No
   version changed in this round.
3. **First publish credentials and registry publish.** `NPM_TOKEN` is needed
   only if the npm name is unclaimed; trusted publishing and token removal are
   manual npm owner steps. Registry publishing after npm remains manual and
   needs a GitHub-authenticated `mcp-publisher` session.
4. **Release workflow dry run.** `release.yml` has no `workflow_dispatch` or
   dry-run mode (tag only). Adding one safely would need guards on every publish
   step; not changed here. Local checks and tests cover the steps that can run
   without publishing.
5. **MCPB/OCI scope.** MCPB is absent (roadmap 0.8); OCI is the server image
   built in Actions and cannot be built locally in this workspace. Decide
   whether that scope is sufficient for 0.2.0.
