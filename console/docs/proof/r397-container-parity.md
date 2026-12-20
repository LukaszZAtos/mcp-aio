# R397: container image parity — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.74` (no version bump in R397). No publish, tag or force push. The npm
publish rows, release workflow, `release-public-keys.json`, site, RAG code,
auto-update code and console chunk work were not touched.

## 1. Docker rows now run for real

Changed: `.github/workflows/ci.yml`. The `Host install matrix` job builds the
console image itself with `docker build --tag mcp-aio-console:ci --file
console/Dockerfile .` when a Docker daemon is available, then runs
`node console/scripts/install-matrix.mjs`. When the daemon is missing, the
build step and the matrix print `SKIP` with the reason `no Docker daemon on
this runner` and exit 0. When Docker is present, a missing image or a broken
row fails the job; there is no skip for a missing image.

Changed: `console/scripts/install-matrix.mjs`. With Docker present and the
image built, the Docker rows are now:

- `docker run --rm mcp-aio-console:ci --help`
- a real container start (`docker run -d --read-only --tmpfs /tmp` with test
  data/cache volumes and a test token), waiting for `/api/health`
- `/mcp` `tools/list` for all 7 profiles, plus the image/local build parity
  check from `console/scripts/docker-parity.sh`
- tool/group count and 7-prefix-hash parity with the local console build; any
  difference fails the job

Changed: `console/bin/entrypoint.mjs`. `--help` and `-h` now select the
bundled stdio CLI path (`dist-server/stdio.mjs --help`), so `docker run --rm
<image> --help` prints the CLI help and exits 0 instead of starting the server.

## 2. Shell parity check and local dry run

New: `console/scripts/docker-parity.sh`. It starts the local console build and
the container from the image, calls `/api/overview` for the tool/group counts
and `/mcp?profile=<profile>` `tools/list` for all 7 profiles, and compares the
counts and ordered-prefix hashes (`sha256(JSON.stringify(tools))`). Options:
`--dry` (local build only, print the Docker plan), `--build`, `--no-build`,
`--image <tag>`. A runner without a Docker daemon prints `SKIP docker parity:
no Docker daemon on this runner; Docker rows cannot run` and exits 0.

Local dry run command and output:

```sh
bash console/scripts/docker-parity.sh --dry
```

```text
DRY docker parity: local build measured; no Docker daemon or image was used
LOCAL tools=382 groups=52
LOCAL tools/list full tools=382
LOCAL hash gateway=41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8
LOCAL hash minimal=cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d
LOCAL hash coding=ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f
LOCAL hash orchestrator=6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130
LOCAL hash research=5ab0e9ca901d214e4b1a81d248fd4c14cd1a5368337d1751db2b3038b201d961
LOCAL hash ops=a6a582346ddaf0aed7182570aa21a96deeb084a07878be0129cd3dc96048091e
LOCAL hash full=952afbf278a93dca9fbeccd05e3d415aca7f672d7f90c79088f0966cbc4eaa96
DRY plan: docker build -t mcp-aio-console:ci -f console/Dockerfile .
DRY plan: docker run --rm mcp-aio-console:ci --help
DRY plan: docker run -d --read-only --tmpfs /tmp -e AGENT_ENV_UI_TOKEN=<test> -p 127.0.0.1:<port>:3000 mcp-aio-console:ci
DRY plan: compare /api/overview tools/groups and 7 tools/list prefix hashes with the local values above
DRY PASS docker parity: local tools=382 groups=52, 7 prefix hashes recorded; no Docker calls made
```

Local `node console/bin/entrypoint.mjs --help` printed the CLI usage and exited
0; the dry run exited 0.

## 3. Image and local build numbers

CI image/local build comparison and job log lines: to be filled after the
manual `ci.yml` dispatch.

## 4. Docs

Extended the `Install matrix` section in `console/docs/hosts/README.md`: the
container is built and run in the `Host install matrix` job; the check compares
382 tools in 52 groups and all 7 prefix hashes between the image and the local
build; a skip happens only on a runner without a Docker daemon and says so.

## 5. Gates

Local gates for R397:

- `npm test` (console, 88 suites): exit 0
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.74 with 382 tools in
  52 groups, 20 hosts, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 9/9 artifacts fresh
- `npm run security:scan` (console): exit 0, high=0 medium=111 files=372
  packages=391 surfacePin=match surfaceManifest=match
- `npm run i18n:gate` (console): exit 0

The two known site checks (`Page against the repository`, `Deploy production
site`) stay red on the missing deploy credential; they were left alone.
