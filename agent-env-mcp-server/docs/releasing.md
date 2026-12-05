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
| Gate | Anything `npm test` fails: the build, the end-to-end suite, `verify:docs`, the smoke checks |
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

## Checking a release by hand

```sh
npm view agent-env-mcp-server version
npm view agent-env-mcp-server@0.2.0 dist.tarball
npm view agent-env-mcp-server@0.2.0 --json | grep -i attestation
npx agent-env-mcp-server --version
```

The first two come straight from the registry, so they answer even when the
workflow log is gone. The `npx` line is the README's first install path and the
only check that proves the published package declares the executable a host runs
— [Install as a package](../README.md#install-as-a-package) covers the offline
route.
