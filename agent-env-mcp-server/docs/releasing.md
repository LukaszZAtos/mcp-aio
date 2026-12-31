# Releasing

The package is published by [`.github/workflows/release.yml`](../../.github/workflows/release.yml)
and by nothing else: pushing a tag that names the version in `package.json` runs
the gate, publishes to npm, and reads the version back from the registry. The
workflow lives in the repository root because GitHub only runs workflows from
there, and every command it runs is in `agent-env-mcp-server/`.

```sh
git tag -a v0.2.0 -m "agent-env 0.2.0"
git push origin v0.2.0
```

## What the workflow checks before it publishes

| Step | What it refuses |
| --- | --- |
| Toolchain | Node older than 22.14 or npm older than 11.5.1, because trusted publishing needs both and an older CLI silently falls back to token auth |
| Tag | A tag that is not `v` + the `version` in `package.json`; a tag on a commit that is not on `origin/main` |
| Gate | Anything `npm test` fails: the build, the end-to-end suite, `verify:registry` (the entry against `package.json`), `verify:docs`, the smoke checks |
| Installed copy | Anything `npm run verify:install` fails: it packs the tagged commit, installs the tarball into an empty folder, and holds the getting-started pages to that copy |
| Release manifest | A missing `RELEASE_SIGNING_KEY_PEM` repository secret (PKCS8 PEM Ed25519 private key): the manifest generator stops before publishing and writes no manifest. It signs the release files but does not enable verification in auto-update or `upgrade` (D3) |
| Registry | A version that is already published — npm does not allow replacing one |

Only after those pass does it publish. It then polls
`npm view <name>@<version> version` for up to 25 seconds, prints the tarball URL,
and fails the run if the version does not appear, so a green run means the
registry serves the version rather than that `npm publish` exited 0.

## The two publish paths

| Situation | What is used | Why |
| --- | --- | --- |
| The package name is already on npm | OIDC trusted publishing: `id-token: write`, no stored secret | npm exchanges the workflow's short-lived GitHub identity token for a publish token and attaches a provenance attestation; nothing long-lived exists to leak or rotate |
| The first release, when `npm view <name>` answers 404 | The `NPM_TOKEN` repository secret | npm cannot hold a trusted publisher for a package that does not exist yet: there is no pending-publisher step, so the first version has to arrive through a credential |

The workflow asks the registry which situation it is in on every run, so the
token path is not a separate job someone has to remember to switch off. Once the
first version is up and the trusted publisher is registered, later tags take the
OIDC path and never read `NPM_TOKEN`.

## Configure it on npm

The order matters: the first publish is what creates the package page where the
trusted publisher is registered.

### 1. The first release — a token

1. On npmjs.com, open **Access Tokens** → **Generate New Token** → **Granular
   Access Token**.
2. Give it **Read and write** access, select **All packages** (the package does
   not exist yet, so it cannot be selected by name), and enable **Bypass 2FA**
   so a CI run without an interactive prompt can publish.
3. Copy the token once — npm shows it a single time.
4. In the GitHub repository: **Settings** → **Secrets and variables** →
   **Actions** → **New repository secret**, name `NPM_TOKEN`, value the token.
5. Push the tag. The run publishes the first version, and its summary says the
   token path was used.

A token is a long-lived write credential. The next two steps exist to get rid of
it.

### 2. Register this workflow as the trusted publisher

On npmjs.com, open the package → **Settings** → **Trusted publishing** →
**GitHub Actions**, and enter exactly:

| Field | Value |
| --- | --- |
| Organization or user | `LukaszZAtos` |
| Repository | `mcp-aio` |
| Workflow filename | `release.yml` |
| Environment | leave empty |

The environment field must match the workflow: the job declares no
`environment`, so an environment name here would make npm reject the token
exchange. If you later add `environment: release` to the job, set the same name
here and create that environment in the repository settings.

The registration is only as good as the workflow's identity: npm compares the
repository, the workflow file name and the environment in the OIDC token with
what is registered. Renaming the file or moving the job into another workflow
breaks publishing until the registration is updated.

### 3. Remove the token

1. Delete the `NPM_TOKEN` secret in the repository (**Settings** → **Secrets and
   variables** → **Actions**).
2. Revoke the token on npmjs.com (**Access Tokens** → the token → **Delete**).
3. Optional but recommended: package **Settings** → **Publishing access** →
   **Require two-factor authentication and disallow tokens**. Publishing then
   happens only through the trusted publisher, and the workflow keeps working
   because it does not use a token on that path.

After this, `NPM_TOKEN` is gone and the release path is OIDC only.

## Requirements npm enforces

| Requirement | Where it comes from here |
| --- | --- |
| npm CLI 11.5.1 or newer, Node 22.14 or newer | The job runs Node 24 and refuses to continue on an older npm |
| A GitHub-hosted runner | `runs-on: ubuntu-latest`; npm does not accept self-hosted runners for trusted publishing |
| `id-token: write` on the publishing job | Set at the top of the workflow, with `contents: read` |
| `repository.url` in `package.json` matching the repository | `git+https://github.com/LukaszZAtos/mcp-aio.git`; npm compares it when it records provenance |
| A public source repository and a public package for provenance | Both are public; a private repository can still publish through trusted publishing, but npm does not generate provenance for it |

## Failures and what they mean

| Message | Cause | Fix |
| --- | --- | --- |
| `This is the first release, and npm has no package to trust yet` | The name is unclaimed and `NPM_TOKEN` is not set | Follow step 1 above |
| `npm error code E404` / `ENEEDAUTH` on the OIDC path | The package exists but no trusted publisher is registered, or the registered workflow file name differs | Do step 2; check the file name and environment |
| `Tag v… does not name the version package.json declares` | The tag and `package.json` disagree | Bump `package.json`, commit, tag again |
| `The tagged commit is not on origin/main` | The tag points at a commit that never reached main | Merge it first, then tag the merge commit |
| `… is already on npm` | The version was published before | Bump the version; npm never replaces a published version |
| `npm accepted the publish but … does not read back yet` | Registry replication lag beyond 25 seconds, or the publish landed under another name | Re-run `npm view <name>@<version> version` by hand before doing anything else |
| `release-manifest: missing signing key in RELEASE_SIGNING_KEY_PEM` | The repository secret with the Ed25519 private key is not set | Generate an Ed25519 pair offline, store the PKCS8 PEM private key as the `RELEASE_SIGNING_KEY_PEM` Actions secret, and add the public key to the trust anchor when D3 enables verification. No manifest is written and nothing is published |

## SBOM, attestation and release artifacts (R228 / T12)

The release job packages the tarball first (`npm pack --pack-destination release`),
records its SHA-256 in `release/npm-tarball.sha256`, then creates a CycloneDX
1.5 SBOM `sbom.cdx.json` in the `release` directory from the committed `package.json` and
`package-lock.json`. `scripts/sbom.mjs` has no extra dependencies: it writes the
package as `metadata.component`, every lockfile package as a `library`
component with its `purl`, integrity hash and scope, and validates the BOM
before writing. The job validates the file again with `node scripts/sbom.mjs
--validate release/sbom.cdx.json` and stores `release/sbom.cdx.json.sha256`.

The job then signs a GitHub SBOM attestation with `actions/attest-sbom@v2`:
`subject-path` is the packed tarball and `sbom-path` is the generated SBOM. The
attestation subject digest is the tarball's SHA-256, and both publish steps run
`npm publish "${{ steps.artifact.outputs.path }}"`, so the published artifact is
the exact bytes the attestation covers. The job needs `id-token: write` and
`attestations: write`; the SBOM and digest files are uploaded as the
`release-sbom` artifact even before a publish. The `distribution.yml` package
job builds the same SBOM for each packed tarball, uploads it as the `sbom`
artifact and attests it on non-PR runs.

Before asking the npm registry anything, the release job creates and signs the
manifest from the files in `release/`:

```sh
node scripts/release-manifest.mjs --dir release --version <version> --tag v<version> --commit <sha> --surface ../console/surface-pin.json
```

The step reads the private key from the `RELEASE_SIGNING_KEY_PEM` repository
secret (PKCS8 PEM, Ed25519), copies the four surface fields from
`console/surface-pin.json`, writes the canonical manifest and detached
signature, and verifies its own signature before writing. It never prints the
key. If the secret is missing, the step stops before publishing and writes no
manifest; no other secret is created by this workflow.

It then runs:

```sh
node scripts/require-release-artifacts.mjs release
```

This step fails when `release-manifest.json` or
`release-manifest.json.sig` in the `release` directory is missing or empty. It only checks that
the artifacts are present; it does not verify the manifest signature, does not
change auto-update or `upgrade`, and is not the enforced signed-manifest gate
(T11 waits for decision D3). The manifest currently lists the files in the
release directory (tarball, SBOM, checksum files); the public-key registry and
GitHub Release publication still wait for D3. The format is in
[`console/docs/release-manifest.md`](../../console/docs/release-manifest.md).

Local checks from `agent-env-mcp-server/` (the generator needs a local test key
in `RELEASE_SIGNING_KEY_PEM`, never a production key in the repository):

```sh
node scripts/sbom.mjs --output release/sbom.cdx.json
node scripts/sbom.mjs --validate release/sbom.cdx.json
node scripts/release-manifest.mjs --dir release --version <version> --tag v<version> --commit <sha> --surface ../console/surface-pin.json
node scripts/require-release-artifacts.mjs release
```

After a release, verify the attestation with `gh attestation verify
./release/<tarball> --repo LukaszZAtos/mcp-aio` and download it with `gh
attestation download`; the SBOM is also in the workflow run's `release-sbom`
artifact. Limits: the SBOM covers npm lockfile packages, not base-container OS
packages; the attestation proves this workflow produced the SBOM for that
artifact digest, not that the commit was reviewed; the first publish with
`NPM_TOKEN` still uses the same attestation step; the manifest/signature check
is presence-only, not cryptographic verification.

## Clean install smoke outside the checkout (R246 / T35)

The `distribution.yml` package job (`npm tarball`) packs the tarball and then
runs `scripts/clean-install-smoke.mjs` in a fresh temporary directory under
`$RUNNER_TEMP`, not in the repository. The script:

1. runs `npm install --no-audit --no-fund --no-save <tarball>` in that empty
directory, so only the tarball's dependencies are installed;
2. reads the installed `package.json` version and the installed
`dist/tools/env.js` registry;
3. starts the installed `agent-env-mcp` bin over stdio with a clean
`AGENT_ENV_HOME` and checks that `initialize` reports the same version as the
tarball `package.json`, that `tools/list` returns exactly the installed
registry names, and that the count is the documented standalone package
contract: **88 tools in 22 groups** (see `docs/tools.md` and the root README).
The full console server in `console/` exposes 382 entries in 53 groups; it is not
this tarball;
4. tries the public remote gateway
`https://your-server.example/mcp?profile=gateway` without any secret. That check is
**warning-only** and never fails the job: the endpoint currently answers HTTP
401 without credentials, and a deployed version may be older than the tarball.
When it answers, the script compares the version and the five gateway profile
entries (`tool_describe`, `tool_dispatch`, `code_mode_exec`, `submit_feedback`,
`tool_search`).

Any local mismatch (install failure, missing bin, wrong version, wrong tool
count or names) exits non-zero. Run it locally from `agent-env-mcp-server/`:

```sh
npm pack
node scripts/clean-install-smoke.mjs "$PWD/agent-env-mcp-server-0.2.0.tgz"
```

`--keep` prints the temporary directory and leaves it for inspection. The
existing `Install from the archive and answer a real MCP client` step stays in
place; the clean smoke adds the outside-the-checkout proof. No publish, tag,
version, threshold or secret is added.

## Checking a release by hand

```sh
npm view agent-env-mcp-server version
npm view agent-env-mcp-server@0.2.0 dist.tarball
npm view agent-env-mcp-server@0.2.0 --json | grep -i attestation

# from a checkout, before or after the publish
node dist/index.js --version

# the published package; before the publish this answers E404
npx agent-env-mcp-server --version
```

The first two come straight from the registry, so they answer even when the
workflow log is gone. The `npx` line only means something after the version is
published — before that it answers `E404` by design — and it is the only check
that proves the published package declares the executable a host runs. The
README's checkout block and [Install as a package](../README.md#install-as-a-package)
cover the offline routes.

## Publish it in the official MCP Registry

The [MCP Registry](https://modelcontextprotocol.io/registry) hosts metadata, not
artifacts: its entry names the npm package and version a client should install.
So the npm publish comes first, and the registry entry repeats that version.
`agent-env-mcp-server/server.json` is the entry; it ships in the repository but
not in the tarball.

1. `package.json` carries `mcpName`, and it must equal `name` in `server.json`
   character for character — the registry reads it out of the published package
   to prove the publisher owns it. Both read
   `io.github.LukaszZAtos/agent-env-mcp-server`.
2. Publish the npm package: a `v0.2.0` tag through the workflow above, or
   `npm publish --access public` by hand.
3. Install the publisher CLI once (macOS and Linux; Homebrew is
   `brew install mcp-publisher`):

   ```sh
   curl -L \
     "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_$(uname -s | tr '[:upper:]' '[:lower:]')_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/').tar.gz" \
     | tar xz mcp-publisher && sudo mv mcp-publisher /usr/local/bin/
   ```

4. Validate and publish from the package folder. The wrapper runs the same
   `validate` first, requires `mcp-publisher` v1.8.27 or newer, and passes
   `--skip-existing` so a rerun of an identical active version succeeds while
   changed content still fails:

   ```sh
   cd agent-env-mcp-server
   npm run publish:registry -- --dry-run   # prints the two commands, no network, no publish; works before the CLI is installed
   mcp-publisher validate server.json      # schema and registry rules, no publish (CI runs this line too)
   mcp-publisher login github              # device flow in the browser; manual only
   npm run publish:registry                # validate, then publish with v1.8.27 policies
   ```

   A real `validate` or `publish` needs `mcp-publisher` v1.8.27 or newer on
   `PATH` (or `MCP_PUBLISHER` pointing at it); `--dry-run` only prints the
   commands and works without the binary.

5. Read it back from the public API:

   ```sh
   curl -s "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.LukaszZAtos/agent-env-mcp-server"
   ```

### Remote endpoint and the registry AI Catalog (R142)

`server.json` now carries one public remote transport:

```json
"remotes": [
  {
    "type": "streamable-http",
    "url": "https://your-server.example/mcp?profile=gateway"
  }
]
```

The URL is the exact public gateway endpoint the host docs use. The
`2025-12-11` schema allows a query string in a remote URL (`^https?://[^\s]+$`),
so `?profile=gateway` is kept: it starts a session with the five-entry gateway
profile instead of the full registry. The entry has no localhost address, no
credentials, no header token and no secret query parameter; the remote server
still requires its normal client authentication. `verify:registry` checks these
rules offline on every `npm test`, and CI runs `mcp-publisher validate`.

The MCP Registry's experimental AI Catalog
(`https://registry.modelcontextprotocol.io/.well-known/ai-catalog.json`) lists
Server Card entries only for registry entries that have `remotes`. Our own
remote already serves its Server Card at `https://your-server.example/server-card` and
its AI Catalog at `https://your-server.example/.well-known/ai-catalog.json`. The
registry AI Catalog will include this Server Card only after the registry entry
itself is published with this `server.json`; the repository does not publish it
and no login is needed for this change.

The `2025-12-11` schema has no field for a Server Card or AI Catalog URL. Its
remote object accepts only `type`, `url`, optional `headers` and `variables`;
the top level has `websiteUrl`, `repository`, `title`, `icons` and `_meta` but
no discovery-document link. The registry derives the card from the entry's
remote, so no such field is added here.

To add a remote locally (a self-hosted registry, a local catalog, or a host
that reads its own copy of `server.json`), copy `server.json` to your local
registry and set `remotes[0].url` to your own public HTTPS `/mcp` endpoint.
Never commit `localhost`, a private address or a token; `verify:registry`
rejects those. For a host without a registry, add the remote URL directly to
the host configuration, for example `https://your-server.example/mcp?profile=gateway`.

### Why the name has this exact casing

GitHub authentication grants `io.github.<login>/*`, and the registry matches that
prefix case-sensitively against the server name. The GitHub account here is
`LukaszZAtos`, so `io.github.lukaszZatos/...` is refused with "You do not have
permission to publish this server" even though GitHub treats the two logins as
the same. Keep `LukaszZAtos` in `server.json`, in `mcpName`, and in the search
query above.

### What fails, and why

The registry v1.8.27 publish error has a stable `code`, `retryable` and, when
applicable, `retryAfterSeconds` and field issues. The missing package release
code is `package_version_not_found` in the API (called `missing_package_release`
in the R142 notes; the CLI's wording is "package version unavailable"). Only
that code with `retryable: true` is retried, inside the bounded
`--retry-timeout` window (default 4m); ambiguous network failures, schema
errors, auth errors and duplicate versions stop immediately.

`--skip-existing` does not mean "ignore the error": the CLI reads the active
version back and succeeds only when it is identical to `server.json` (object
key order and whitespace may differ). Changed content needs a new version.

| Code or message | Cause | Fix |
| --- | --- | --- |
| `package_version_not_found` (missing package release) | The registry cannot see that npm version yet | Wait for npm propagation; the CLI retries this code only, bounded by `--retry-timeout` |
| `version_already_exists` / `version ... already exists` | A registry entry for that version is published | With `--skip-existing`, succeeds only for identical active content; otherwise bump the version |
| `package_ownership_failed` / `Registry validation failed for package` | The npm package is missing `mcpName`, or it does not match `server.json` | Add or correct `mcpName`, then publish a new npm version — the registry reads the published tarball, not the working tree |
| `package_registry_unavailable`, `package_invalid` | npm or the package metadata could not be read or validated | Check npm availability and the published tarball; retrying is not automatic |
| `permission_denied` / `You do not have permission to publish this server` | The namespace does not match the logged-in GitHub account, or its casing differs | Log in as `LukaszZAtos`; keep the name exactly as above |
| `invalid_schema` | A field fails schema or registry validation | Fix the field reported in the issues; do not retry unchanged |
| `token_expired`, `token_invalid` / `Invalid or expired Registry JWT token` | The login token aged out | `mcp-publisher login github` again |

Two limits worth knowing before promising anything: the registry is in preview,
so its schema can move (the `$schema` URL in `server.json` pins
`2025-12-11`), and a published version is immutable just like on npm.

Because the schema can move, step 4's `validate` line runs in CI: the
`MCP Registry entry` job in [`ci.yml`](../../.github/workflows/ci.yml) downloads
the publisher CLI and runs `mcp-publisher validate server.json` on every push —
no `login`, no `publish`, no credential. A field the registry renamed or a value
it refuses reddens the build instead of surfacing at `publish`, after the npm
version the entry names can no longer change. A run that cannot download the CLI
fails rather than skips, because an entry nobody validated is not a checked one.
Neither workflow logs in or publishes to the registry; those two commands stay
manual. `npm run publish:registry` is a manual wrapper around the same CLI (no
login, no CI publish); CI still only validates the entry.
