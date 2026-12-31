# R324 / T93: registry v1.8.40 sweep rules in our offline tests

Date: 2026-12-19. Scope: offline tests and docs only. No publish, no live
registry call, no server/identity/threshold/conformance/workflow change, no
version bump, and D29/D30/D33 are left for Lukasz. The test suite count stays
88; the hosted sweep test remains in `console/tests/server-card.test.ts` and
uses fixtures only (no network in CI).

Sources read: round 31 research T93, registry releases v1.8.38/v1.8.39/v1.8.40,
PR #2031 / #2032 / #2035, registry admin operations and deploy notes, and our
R307 identity and hosted-sweep preflight proof.

## Changed rules

| Rule | Before (v1.8.38 docs/old test) | v1.8.40 accepts | v1.8.40 refuses | Offline fixture cases |
| --- | --- | --- | --- | --- |
| Explicit approval of verified findings | Not modeled; admin enforcement was automatic only | Admin previews exact finding IDs and applies a reviewed selection for a verified hold, reference removal or dismissal | A changed live listing revision or changed upstream evidence fails recheck and is refused | `explicit approval accepted`, `approval older than ten minutes refused` |
| Approval freshness | Not modeled | Approval reviewed less than ten minutes ago | Approval ten minutes old or more | `approval older than ten minutes refused` |
| Signed run window | Not modeled | Only the latest complete, unpaused, signed run observed within eight hours | Older than eight hours, incomplete, paused, unsigned or non-latest run | `latest complete signed run within eight hours required` |
| Hosted edit evidence | Sweep handshake only for the hosted-alternative check; approvals not tested | A reference removal with signed discovery less than ten minutes old | Missing, unsigned or ten-minute-old signed discovery | `hosted edit requires signed discovery within ten minutes` |
| Coverage-only and individual-review findings | Not modeled | Verified holdings, removals and dismissals only | Coverage-only checks and decisions requiring individual review stay excluded | `coverage-only and individual-review findings excluded` |
| `websiteUrl` manual setup | No `websiteUrl` setup path; a missing package with no verified host could lead to a broken-package hold recommendation | A `websiteUrl` alone is a valid manual setup path; website-only listings are left alone; a missing package with `websiteUrl` goes to `review` from the first observation, including an unavailable page or skipped checks | A missing package without `websiteUrl` waits for a second complete observation and then recommends a hold (`would-hold`), not `review`; generic homepage, login prompt, failed or unvisited page stays uncertain and never authorizes a hold or removal | `websiteUrl setup path accepted once it is set`, `websiteUrl setup path refused before it is set` |
| Confirmed malware | Malware was held, but the `websiteUrl` interaction was not specified | Existing malware handling is preserved | A `websiteUrl` setup path does not override confirmed malware | `confirmed malware stays held despite websiteUrl` |
| Bounded anonymous page reads | No page reads; only bounded hosted `initialize`/`tools/list` probes | Anonymous HTTPS page reads: 30 s total, 4 s per page, 1 request/s, 4 per host, 16 per run; a connection failure, 429 or 5xx stops that host | Non-HTTPS page, credentials, redirects, followed links, scripts, exceeded limits or a stopped host | `bounded anonymous HTTPS page sweep` |
| Remote eligibility and probe result | v1.8.38 rules in docs/preflight, not asserted offline | `/mcp` HTTPS URL with DNS host on port 443, no query/fragment/percent/template/credentials; first four remotes only; complete credential-less handshake verifies | Non-HTTPS, non-default port, query string, fragment, credentials, percent escape, template, local/private/IP host; 401 stays `unverified` | `remote entry without the required setup refused` |

## The four required named cases

1. **Explicit approval accepted** — `explicit approval accepted`: fresh verified
   hold, dismissal and reference removal (with fresh signed discovery) pass
   `evaluateSweepApproval`.
2. **Remote entry without the required setup refused** —
   `remote entry without the required setup refused`: the real
   `server.json` remote (`https://your-server.example/mcp?profile=gateway`) is
   ineligible because of its query string; a clean `https://your-server.example/mcp`
   URL is URL-eligible but its 401 answer stays `unverified`; other unsafe URL
   forms are refused.
3. **`websiteUrl` setup path accepted once it is set** —
   `websiteUrl setup path accepted once it is set`: a missing package with a
   `websiteUrl` returns `review` for every page result (`setup-hints`,
   `failed-request`, `skipped`, `unvisited`, `generic-homepage`,
   `login-prompt`); a website-only listing returns `leave-alone`.
4. **The same case refused before it is set** —
   `websiteUrl setup path refused before it is set`: a missing package with
   `websiteUrl: null` waits (`wait`) on the first complete observation and
   recommends `would-hold` on a matching repeat; it never returns `review`. A
   verified hosted endpoint can instead support `would-remove-reference`.

## Where `websiteUrl` matters before and after npm publish

- **Before npm publish (today):** the npm package is not published, so a
  listing that is active with a missing package would otherwise go through the
  broken-package wait and hold path. With `websiteUrl`, the sweep routes the
  finding to `review` from the first observation and treats the website as a
  manual setup option (even if the page is unavailable or checks are skipped).
  Without `websiteUrl`, a matching repeat complete observation recommends a
  hold; generic or failed page results stay uncertain and never authorize a
  hold or removal. The `server.json` in this repo already has a `websiteUrl`,
  but no registry entry is published and `server.json` was not changed. D33
  remains open with Lukasz.
- **After npm publish:** the package resolves, so `websiteUrl` is not needed for
  the normal install path. It matters again if the package later goes missing
  or its checks are skipped, or for a website-only listing; the same review
  safeguard applies then. Confirmed malware keeps its hold handling either
  way.

## What the old test would have missed silently

The old sweep test only checked R307 preflight/allowlist behavior and had no
fixture for explicit approvals or the `websiteUrl` setup path. It would have
failed silently on a **missing package with a `websiteUrl`**: the old docs
treated a missing package without a verified hosted remote as heading for a
broken-package hold, while v1.8.40 requires routing to `review` from the first
observation and refusing a hold/removal when a website setup option remains
(including when the page is unavailable or checks are skipped). It also would
not have caught stale approvals, missing signed discovery for hosted edits,
coverage-only/individual-review exclusions, or the bounded page-read limits.

## Gates

All run on 2026-12-19 and passed (exit 0):

- `cd console && npx tsx tests/server-card.test.ts` — 10 named R324 cases PASS,
  plus the existing R82, R138, R293 and R318 checks.
- `cd console && npm test` — full suite passed.
- `cd console && npm run lint` — `tsc --noEmit` passed.
- `cd agent-env-mcp-server && npm run verify:docs` — 29 files, links, claims,
  reference and console counts passed.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — facts match 0.1.72, 399
  tools, 53 groups, 88 suites, 7 profiles.
