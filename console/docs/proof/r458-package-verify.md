# R458 / T183 package existence guard — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, console version `0.1.75`.
Round 40 task **T183 / R458** adds one read-only, open-world MCP tool,
`package_verify`, inside the existing `web` group (52 groups stay 52; the full
profile rises to 390 tools, `research` to 181 and `ops` stays at 229; `coding` stays at the 40-tool
cap). It changes `tools/list` bytes, the tools snapshot, profile token cost and
all 7 prefix hashes on purpose. Version, memory, thresholds, budgets, publish
steps and tags are unchanged; no site UI or copy change.

## 1. Deliverables

- `console/agent-env-mcp-server/src/lib/package-verify.ts`: pure registry
  lookup logic, fixed npm/PyPI host allowlist, metadata parsing, publish age,
  licence when available, near-match suggestions, 5-minute result cache and
  30-second error cache.
- `console/agent-env-mcp-server/src/tools/web.ts`: `package_verify`
  registration with three flat parameters and read-only annotations.
- `console/agent-env-mcp-server/src/tools/env.ts`: tool added to the existing
  `web` group (group count stays 52; 390 tools total).
- `console/agent-env-mcp-server/src/lib/tool-surface.ts`,
  `console/agent-env-mcp-server/src/lib/untrusted.ts` and
  `console/agent-env-mcp-server/src/lib/capabilities.ts`: description override,
  untrusted-content marker and capability-map entry for the `web` group.
- `console/tests/execution-security.test.ts`: offline `package_verify` tests
  (fixtures for npm and PyPI, age/licence, version match and mismatch, missing
  names with suggestions, cache TTL, per-name unverified errors, SSRF block,
  HTTP errors, malformed JSON, invalid names, timeout and fixed registry URLs);
  `console/tests/tool-surface.test.ts`, `console/tests/failure-recovery.test.ts`
  and the mirrored count/token expectations updated.
- `console/scripts/proof-r458-package-verify.mts`: reproducible real-run proof
  script (online and `--offline` modes).
- `console/docs/security.md`: `## Protections` section documenting the guard,
  check-before-install example, report-only semantics and offline error.
- `console/CHANGELOG.md`: one `Unreleased` entry.
- `console/docs/continuous-improvement-tasks.json`: T183 marked `landed` in the
  round 40 plan.
- Regenerated artifacts: `console/docs/proof-agent-ux/tools-snapshot.json`
  (390 tools), `console/docs/profile-token-cost.md` and
  `src/profile-token-cost.generated.json` (research 181 / 77,581 est. tokens;
  full 390 / 170,070 est. tokens), `console/docs/context-cost-model.md` (full
  schema 194,384; full task schema 194,384), `console/scripts/context-cost-prefix-hashes.json`
  and the hardcoded digest in `execution-security.test.ts`,
  `console/docs/tool-discovery.md`, `console/docs/proof-agent-ux/eval.json` /
  `eval.md` / `tasks.json` (discovery full schema 136,034 / average 136,046 /
  ratio 59.94x), `console/docs/capability-map.md`,
  `console/docs/host-schema-scan.md`, `console/surface-pin.json`, root and
  console `README.md`, `src/facts.ts`, `src/i18n/structured-data.generated.ts`,
  `src/tools-catalog.generated.json`, site generated data (`src/catalog-data.ts`,
  `src/cost-data.ts`, `src/chart-data.ts`,
  `src/calculator-evidence.generated.ts`, `src/speed.generated.json`,
  `src/round40.generated.json`, `src/features.generated.json`,
  `src/troubleshooting.generated.json`, `src/verified.generated.json`,
  `src/agent-skill.generated.json`, `src/hero.generated.json`, `src/build-id.ts`),
  `console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts`, and
  `console/docs/proof-security/dependency-scan.md` (high=0, medium=116,
  files=406, packages=393, poisoningTools=390, surface pin and manifest match).

## 2. Tool contract

- Name: `package_verify`; group: `web` (existing; 52 groups stay 52).
- Description (actual wire text, 323 chars):
  `Verify package names via fixed npm or PyPI registry metadata; reports only, never installs, writes or refuses (policy gate decides). When to use: you need to check package names before installing; not other tasks (use web_fetch for a known URL). Returns: outputSchema. Side effects: read-only. Retry safety: safe_read_only.`
- Parameters (3, flat, `additionalProperties: false`): `packages` (array of
  1..10 package names, each 1..214 chars), `ecosystem` (`npm` or `pypi`), and
  optional `version` (string 1..128, compared with the registry latest
  version).
- Annotations: `readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: true`.
- Result: per-name `exists` (`true`, `false`, or `null` when unverified),
  `status`, `latestVersion`, `publishedAt`, `publishAgeSeconds`,
  `publishAge`, `license`, `suggestion`/`suggestions`, `expectedVersion`,
  `versionMatch`/`versionStatus`, `cached`, `note` and `error`; top-level
  `ok`, `count`, `verified`, `unverified`, `readOnly: true`, `installs: false`,
  `writes: false`, `refuses: false`, `policyGateDecides: true` and the report-only
  note. External registry metadata carries `_untrustedContent`
  (`source: "package_verify"`, `dataOnly: true`).
- Fixed registry hosts: `https://registry.npmjs.org/<name>` and
  `https://pypi.org/pypi/<name>/json`; no caller-supplied URL is accepted.
  Every request goes through the existing `fetchGuarded` SSRF guard with DNS
  pinning, HTTPS/443, no redirects, a 5 MiB metadata cap and the configured
  fetch timeout.
- Report-only semantics: the tool never installs, writes or refuses a package;
  `installs: false`, `writes: false`, `refuses: false`,
  `policyGateDecides: true` and the result note state that the policy gate
  decides. Offline, blocked or failed lookups return per-name
  `status: "unverified"` errors with `exists: null`, an actionable retry hint
  and a message that says the registry could not be reached and the name is
  unverified, never "does not exist" and never a silent pass.

## 3. Real run — online (npm and PyPI)

Command:

```text
cd console && npx tsx scripts/proof-r458-package-verify.mts
```

The script starts the real console app on a temporary loopback port with a
temporary home, mints a token through the auth claim endpoint, reads
`tools/list` on the `full` profile and calls `package_verify` through
`POST /mcp?profile=full`. Result JSON:
`/tmp/r458-package-verify-online.json` (generated
`2026-12-22T04:10:55.867Z`, exit 0).

Wire definition observed in `tools/list`:

```json
{
  "name": "package_verify",
  "description": "Verify package names via fixed npm or PyPI registry metadata; reports only, never installs, writes or refuses (policy gate decides). When to use: you need to check package names before installing; not other tasks (use web_fetch for a known URL). Returns: outputSchema. Side effects: read-only. Retry safety: safe_read_only.",
  "inputSchema": {
    "type": "object",
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "properties": {
      "packages": { "type": "array", "minItems": 1, "maxItems": 10, "items": { "type": "string", "minLength": 1, "maxLength": 214 } },
      "ecosystem": { "type": "string", "enum": ["npm", "pypi"] },
      "version": { "type": "string", "minLength": 1, "maxLength": 128 }
    },
    "required": ["packages", "ecosystem"],
    "additionalProperties": false
  },
  "annotations": {
    "readOnlyHint": true,
    "destructiveHint": false,
    "idempotentHint": true,
    "openWorldHint": true
  }
}
```

### 3.1 Existing npm package (`zod`)

Call: `packages: ["zod"], ecosystem: "npm"`.

```json
{
  "ok": true,
  "ecosystem": "npm",
  "count": 1,
  "verified": 1,
  "unverified": 0,
  "packages": [
    {
      "name": "zod",
      "ecosystem": "npm",
      "exists": true,
      "status": "exists",
      "latestVersion": "4.6.7",
      "publishedAt": "2026-10-12T16:29:37.778Z",
      "publishAgeSeconds": 6090077,
      "publishAge": "70d",
      "license": "MIT",
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "not_requested",
      "cached": false,
      "note": null,
      "error": null
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing.",
  "_untrustedContent": {
    "dataOnly": true,
    "source": "package_verify",
    "hash": "20333c3214c864afd0c51a5e31a3e60d73157e7feb598c42fe6e0698a6ce6632"
  }
}
```

### 3.2 Existing PyPI package (`requests`)

Call: `packages: ["requests"], ecosystem: "pypi"`.

```json
{
  "ok": true,
  "ecosystem": "pypi",
  "count": 1,
  "verified": 1,
  "unverified": 0,
  "packages": [
    {
      "name": "requests",
      "ecosystem": "pypi",
      "exists": true,
      "status": "exists",
      "latestVersion": "2.34.2",
      "publishedAt": "2026-05-14T19:25:26.443000Z",
      "publishAgeSeconds": 19125928,
      "publishAge": "221d",
      "license": "Apache-2.0",
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "not_requested",
      "cached": false,
      "note": null,
      "error": null
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing.",
  "_untrustedContent": {
    "dataOnly": true,
    "source": "package_verify",
    "hash": "da218f4d49fdb61040eb2e8d12c2e28e8477aa738033777a78fa351ff25aec27"
  }
}
```

### 3.3 Invented name with near-match suggestion

Call (npm): `packages: ["lodashq"], ecosystem: "npm"`.

```json
{
  "ok": true,
  "ecosystem": "npm",
  "count": 1,
  "verified": 1,
  "unverified": 0,
  "packages": [
    {
      "name": "lodashq",
      "ecosystem": "npm",
      "exists": false,
      "status": "missing",
      "latestVersion": null,
      "publishedAt": null,
      "publishAgeSeconds": null,
      "publishAge": null,
      "license": null,
      "suggestion": "lodash",
      "suggestions": ["lodash"],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "missing",
      "cached": false,
      "note": "Not found in registry.npmjs.org; closest real npm package: lodash.",
      "error": null
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing."
}
```

Call (PyPI): `packages: ["requsts"], ecosystem: "pypi"`.

```json
{
  "ok": true,
  "ecosystem": "pypi",
  "count": 1,
  "verified": 1,
  "unverified": 0,
  "packages": [
    {
      "name": "requsts",
      "ecosystem": "pypi",
      "exists": false,
      "status": "missing",
      "latestVersion": null,
      "publishedAt": null,
      "publishAgeSeconds": null,
      "publishAge": null,
      "license": null,
      "suggestion": "requests",
      "suggestions": ["requests"],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "missing",
      "cached": false,
      "note": "Not found in pypi.org; closest real pypi package: requests.",
      "error": null
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing."
}
```

### 3.4 Version mismatch and cache reuse

Call: `packages: ["zod"], ecosystem: "npm", version: "1.0.0"`.

```json
{
  "ok": true,
  "ecosystem": "npm",
  "count": 1,
  "verified": 1,
  "unverified": 0,
  "packages": [
    {
      "name": "zod",
      "ecosystem": "npm",
      "exists": true,
      "status": "exists",
      "latestVersion": "4.6.7",
      "publishedAt": "2026-10-12T16:29:37.778Z",
      "publishAgeSeconds": 6090078,
      "publishAge": "70d",
      "license": "MIT",
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": "1.0.0",
      "versionMatch": false,
      "versionStatus": "mismatch",
      "cached": true,
      "note": "Expected version 1.0.0 does not match the registry latest version 4.6.7.",
      "error": null
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing."
}
```

The version comparison used the cached `zod` metadata (`cached: true`) and
reported a mismatch without refusing anything. A repeated
`packages: ["zod"], ecosystem: "npm"` call returned the cached entry
(`cached: true`) and no new registry request.

## 4. Real run — offline path

Command, in a fresh network namespace with no external route and loopback up:

```text
unshare -rn sh -c 'ip link set lo up; cd console && npx tsx scripts/proof-r458-package-verify.mts --offline'
```

Result JSON: `/tmp/r458-package-verify-offline.json` (generated
`2026-12-22T04:11:05.144Z`, exit 0). The real MCP endpoint answered HTTP 200
with reportable per-name errors, not a refusal and not a false missing result.

### 4.1 npm call: `packages: ["zod", "lodashq"]`

```json
{
  "ok": false,
  "ecosystem": "npm",
  "count": 2,
  "verified": 0,
  "unverified": 2,
  "packages": [
    {
      "name": "zod",
      "ecosystem": "npm",
      "exists": null,
      "status": "unverified",
      "latestVersion": null,
      "publishedAt": null,
      "publishAgeSeconds": null,
      "publishAge": null,
      "license": null,
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "unverified",
      "cached": false,
      "note": "Registry registry.npmjs.org could not be reached for \"zod\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"registry.npmjs.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
      "error": {
        "code": "REGISTRY_BLOCKED",
        "message": "Registry registry.npmjs.org could not be reached for \"zod\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"registry.npmjs.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
        "action": "Check network access, proxy or DNS/SSRF policy, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds."
      }
    },
    {
      "name": "lodashq",
      "ecosystem": "npm",
      "exists": null,
      "status": "unverified",
      "latestVersion": null,
      "publishedAt": null,
      "publishAgeSeconds": null,
      "publishAge": null,
      "license": null,
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "unverified",
      "cached": false,
      "note": "Registry registry.npmjs.org could not be reached for \"lodashq\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"registry.npmjs.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
      "error": {
        "code": "REGISTRY_BLOCKED",
        "message": "Registry registry.npmjs.org could not be reached for \"lodashq\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"registry.npmjs.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
        "action": "Check network access, proxy or DNS/SSRF policy, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds."
      }
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing.",
  "_untrustedContent": {
    "dataOnly": true,
    "source": "package_verify",
    "hash": "6327778eedc0671ad668bef871062afad7676de41132c82185c8a9fc94760d45"
  }
}
```

### 4.2 PyPI call: `packages: ["requests"]`

```json
{
  "ok": false,
  "ecosystem": "pypi",
  "count": 1,
  "verified": 0,
  "unverified": 1,
  "packages": [
    {
      "name": "requests",
      "ecosystem": "pypi",
      "exists": null,
      "status": "unverified",
      "latestVersion": null,
      "publishedAt": null,
      "publishAgeSeconds": null,
      "publishAge": null,
      "license": null,
      "suggestion": null,
      "suggestions": [],
      "expectedVersion": null,
      "versionMatch": null,
      "versionStatus": "unverified",
      "cached": false,
      "note": "Registry pypi.org could not be reached for \"requests\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"pypi.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
      "error": {
        "code": "REGISTRY_BLOCKED",
        "message": "Registry pypi.org could not be reached for \"requests\" (blocked by the SSRF guard: SSRF_BLOCKED: host \"pypi.org\" could not be resolved.); the package name is unverified. Check network access and retry before installing.",
        "action": "Check network access, proxy or DNS/SSRF policy, then retry package_verify. Do not install the package or treat the name as missing until verification succeeds."
      }
    }
  ],
  "readOnly": true,
  "installs": false,
  "writes": false,
  "refuses": false,
  "policyGateDecides": true,
  "note": "Reports only: never installs, writes or refuses a package; the policy gate decides. Unverified means the registry could not be reached: do not install or treat the name as missing.",
  "_untrustedContent": {
    "dataOnly": true,
    "source": "package_verify",
    "hash": "f6a9ec0f00d06b84b379a8f022e142fa7ff231d8d7d6ff84a679116219ffbd35"
  }
}
```

Every per-name offline result has `exists: null` and `status: "unverified"`;
the error message says the registry could not be reached and the package name
is unverified, and it never says the package does not exist. `ok: false` makes
the unverified state visible instead of a silent pass, while `refuses: false`
and `policyGateDecides: true` keep the policy gate responsible for refusal.

## 5. Checks recorded for this round

| Check | Command | Result |
| --- | --- | --- |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Tool surface tests | `cd console && npx tsx tests/tool-surface.test.ts` | PASS, tools=390, description length and params within bounds, host schema report fresh |
| Execution security tests (offline `package_verify` cases) | `cd console && npx tsx tests/execution-security.test.ts` | PASS, including offline fixtures, suggestions, cache, SSRF and prefix hashes |
| Agent skill data | `cd console && npx tsx tests/agent-skill.test.ts` | PASS, 203 lines, 390 tools, 52 groups, 7 profiles |
| Capabilities | `cd console && npx tsx tests/capabilities.test.ts` | PASS |
| Poisoning scanner | `cd console && npx tsx tests/poisoning-scanner.test.ts` | PASS, tools=390, skills=7, blocking=0, warnings=0 |
| Site calculator / context optimizer / start / gallery data | `cd console && npx tsx tests/site-calculator-data.test.ts`, `tests/site-context-optimizer-data.test.ts`, `tests/site-start-data.test.ts`, `tests/site-gallery-data.test.ts` | PASS |
| Context cost check | `cd console && npx tsx scripts/context-cost-check.mts --check` | PASS, 116 USD figures match 59 recomputed values |
| Live prefix hashes | `cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes` | PASS, 7 profiles byte-identical across repeat and restart, hashes written |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS, 0.1.75 with 390 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles |
| Security scan | `cd console && npm run security:scan` | exit 0, high=0 medium=116 files=406 packages=393 poisoningTools=390 poisoningSkills=7 poisoningBlocking=0 surfacePin=match surfaceManifest=match |
| Full console suite | `cd console && npm test` | exit 0, full suite green (88 suites) |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | PASS, 29 files, 171 links, 88 documented tools for 88 registered, 390 tools in 52 groups |
| Generated freshness | `cd console && npm run verify:generated` | PASS, 18/18 artifacts fresh |
| Whitespace | `git diff --check` | PASS |

Proof artifacts are written outside the repository (`/tmp/r458-package-verify-online.json`
and `/tmp/r458-package-verify-offline.json`); the script is tracked in
`console/scripts/proof-r458-package-verify.mts` and can be rerun.
