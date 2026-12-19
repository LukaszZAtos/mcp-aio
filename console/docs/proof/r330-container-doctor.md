# R330 — the container proves itself with doctor and a health check (proof)

Date: 2026-12-19. Base: `main` at `22197422` (after R325). Product version
unchanged: `0.1.72`, 382 tools in 52 groups, 20 hosts, 6 languages, 88 suites,
7 client profiles. No server route, tool definition, count, threshold,
conformance baseline, workflow file or past proof changed; no new MCP tool and
no new dependency.

## 1. What changed

- `console/Dockerfile`: `HEALTHCHECK --interval=10s --timeout=3s
  --start-period=20s --retries=3` runs `node bin/healthcheck.mjs`.
- `console/bin/healthcheck.mjs`: short probe (1 s per request) of the running
  server's own `/api/health` endpoint. It exits 0 when `/api/health` answers
  HTTP 200 with `"ok":true`; if that fails, a 401 from `/mcp` without a token
  also proves the process answers. The health route stays open with auth on.
- `console/agent-env-mcp-server/src/container-doctor.ts` and
  `console/agent-env-mcp-server/src/index.ts`: `doctor --container` mode. It
  reaches the running server's `/api/health`, `/server-card` and `/api/overview`
  routes, uses the bundled `SETUP_HOSTS` (20) and `PRODUCT_LANGS` (6) lists,
  inspects the compile-cache state from `NODE_COMPILE_CACHE`, and prints the
  version, tool count, group count, host count, language count and cache state.
  `--json` prints the same summary as structured JSON. The token for
  `/api/overview` comes from `AGENT_ENV_UI_TOKEN`, `AENV_TOKEN` or
  `AGENT_ENV_TOKEN` and is never printed. Plain `doctor` behaviour is
  unchanged.
- `console/docker-compose.yml`: uses the same `bin/healthcheck.mjs` probe with
  a 3 s timeout.
- `.github/workflows/ci.yml` (`Console container image` job, no new workflow):
  starts the container with a writable named cache volume at `/cache`, waits
  for Docker health status `healthy`, checks `GET /api/health` -> 200 and
  `POST /mcp` without a token -> 401 with auth on, runs `doctor --container`,
  and fails if version, tools or groups differ from `src/facts.ts` (or if hosts
  or languages differ from the bundled source lists, or cache is not on in the
  writable-volume state).
- `console/docs/doctor.md`: documents `doctor --container` and the health check.

## 2. Local three-state check

This VM has no Docker daemon and no subordinate ID mapping for rootless Docker
(recorded in `console/docs/operator-runbook.md`), so the real image build and
`Console container image` smoke test run in CI on the pushed commit. For this
proof I built the runtime file set from `console/Dockerfile` into a
`node:24-alpine` root filesystem (Node v24.24.0, the image runtime), ran the
image's `bin/prewarm-cache.sh` inside it, then ran the entrypoint under
`unshare` with `chroot` for each cache state. Auth is on in all three states
(`AGENT_ENV_UI_TOKEN=r330-test-token`; the token is not printed). The three
states differ only in the cache mount or environment:

- **cache on**: writable pre-warmed `/cache/node` bind mount.
- **cache read-only**: pre-warmed `/cache/node` bind mount remounted read-only.
- **cache unset**: `NODE_COMPILE_CACHE` not set in the entrypoint environment.

### 2.1 State: cache on

Server log:

```text
MCP-AIO server listening on http://0.0.0.0:42920 (MCP HTTP: /mcp)
```

Health and auth (auth on):

```text
GET /api/health -> 200 {"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72","geminiConfigured":false,"aiConfigured":false,"defaultProviderId":"gemini"}
POST /mcp without token -> 401
healthcheck exit: 0
```

`doctor --container` output:

```text
ok   health: http://127.0.0.1:42920/api/health answered HTTP 200 in 33 ms
ok   version: 0.1.72 (health and /server-card agree)
ok   tools: 382 tools
ok   groups: 52 groups
ok   hosts: 20 hosts
ok   languages: 6 languages (pl, en, de, es, fr, uk)
ok   cache: on (/cache/node, pre-warmed and writable)
doctor exit: 0
```

`doctor --container --json` summary:

```json
{
  "ok": true,
  "healthy": true,
  "exitCode": 0,
  "summary": {
    "version": "0.1.72",
    "tools": 382,
    "groups": 52,
    "hosts": 20,
    "languages": 6,
    "cache": {
      "state": "on",
      "path": "/cache/node",
      "detail": "pre-warmed and writable"
    }
  }
}
```

### 2.2 State: cache read-only

Server log:

```text
[compile-cache] cache directory /cache/node is not writable; starting without the compile cache
MCP-AIO server listening on http://0.0.0.0:42920 (MCP HTTP: /mcp)
```

Health and auth (auth on):

```text
GET /api/health -> 200 {"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72","geminiConfigured":false,"aiConfigured":false,"defaultProviderId":"gemini"}
POST /mcp without token -> 401
healthcheck exit: 0
```

`doctor --container` output:

```text
ok   health: http://127.0.0.1:42920/api/health answered HTTP 200 in 26 ms
ok   version: 0.1.72 (health and /server-card agree)
ok   tools: 382 tools
ok   groups: 52 groups
ok   hosts: 20 hosts
ok   languages: 6 languages (pl, en, de, es, fr, uk)
warn cache: off (/cache/node, not writable)
doctor exit: 0
```

`doctor --container --json` summary:

```json
{
  "ok": true,
  "healthy": true,
  "exitCode": 0,
  "summary": {
    "version": "0.1.72",
    "tools": 382,
    "groups": 52,
    "hosts": 20,
    "languages": 6,
    "cache": {
      "state": "off",
      "path": "/cache/node",
      "detail": "not writable"
    }
  }
}
```

### 2.3 State: cache variable unset

Server log:

```text
MCP-AIO server listening on http://0.0.0.0:42920 (MCP HTTP: /mcp)
```

Health and auth (auth on):

```text
GET /api/health -> 200 {"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72","geminiConfigured":false,"aiConfigured":false,"defaultProviderId":"gemini"}
POST /mcp without token -> 401
healthcheck exit: 0
```

`doctor --container` output:

```text
ok   health: http://127.0.0.1:42920/api/health answered HTTP 200 in 24 ms
ok   version: 0.1.72 (health and /server-card agree)
ok   tools: 382 tools
ok   groups: 52 groups
ok   hosts: 20 hosts
ok   languages: 6 languages (pl, en, de, es, fr, uk)
warn cache: off (no path, NODE_COMPILE_CACHE unset)
doctor exit: 0
```

`doctor --container --json` summary:

```json
{
  "ok": true,
  "healthy": true,
  "exitCode": 0,
  "summary": {
    "version": "0.1.72",
    "tools": 382,
    "groups": 52,
    "hosts": 20,
    "languages": 6,
    "cache": {
      "state": "off",
      "path": null,
      "detail": "NODE_COMPILE_CACHE unset"
    }
  }
}
```

### 2.4 Three-state result

| State | `/api/health` | `/mcp` without token | `healthcheck` | Doctor healthy | Version | Tools | Groups | Hosts | Languages | Cache |
| --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | --- |
| cache on | 200 | 401 | exit 0 | yes | 0.1.72 | 382 | 52 | 20 | 6 | on |
| cache read-only | 200 | 401 | exit 0 | yes | 0.1.72 | 382 | 52 | 20 | 6 | off (not writable) |
| cache unset | 200 | 401 | exit 0 | yes | 0.1.72 | 382 | 52 | 20 | 6 | off (unset) |

All three states report healthy and the same counts. The read-only and unset
states start without the compile cache and do not fail; the cache line is
`warn` because the cache is off, not a failure.

## 3. CI checks

The existing `Console container image` job now runs, in order: image build;
one-shot `doctor`, `config` and `state` checks; container start with read-only
root, `/data` volume and writable `/cache` volume; wait for Docker health
`healthy`; `GET /api/health` 200 and `POST /mcp` without token 401 with auth
on; `doctor --container` text and JSON via `docker exec`; comparison of
version, tools and groups with `src/facts.ts` (and hosts/languages with the
bundled lists); then the existing `/api/health`, `/api/agent-ux/eval`,
`/api/mcp/profiles`, gateway `tools/list` and `tool_search` smoke checks.
A count mismatch exits non-zero and fails the job. No new workflow file was
added.
