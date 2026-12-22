# Transport hardening and DPoP card: axe, widths and content (R129)

The R129 card in `#security` (`src/sections/Control.tsx`, data in
`src/transport-data.ts`, six localized copy blocks in
`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`) describes the R122 DPoP and R124
`Host`/`Content-Type` checks next to the R121 refusals and out-of-band approval
card. It lists `HOST_REQUIRED`, `HOST_NOT_ALLOWED`, `UNSUPPORTED_MEDIA_TYPE`,
`invalid_dpop_proof` and `invalid_token`, the six DPoP environment variables
with defaults (`0`, `0`, `300`, `30`, `300`, `4096`), `cnf.jkt`,
`token_type: "DPoP"`, `WWW-Authenticate: DPoP`, `dpopReplay` (cap 2000),
`oauth_dpop` and the `dpop_signing_alg_values_supported` metadata. All facts
match `console/docs/operator-runbook.md`, `console/docs/hosts/README.md`,
`console/README.md`, `console/src/server/oauth-dpop.ts`,
`console/src/server/oauth.ts`, `console/server.ts` and the R122/R124 changelog
entries.

## Checks on 2026-12-17

- **Content and source mapping**: `console/tests/site-start-data.test.ts` reads
  the runbook, hosts README, console README, changelog, DPoP/oauth/server
  sources and `src/transport-data.ts`; it checks all five error rows, all six
  DPoP defaults, the allowed-hosts variable, the audit event and the 16-hex
  `jkt` hash. The real `Control` section is rendered in JSDOM in all six
  languages (EN, PL, DE, ES, FR, UK), checks localized titles, five error rows,
  six env rows, no secrets, no Polish text outside PL, and keyboard/overflow
  classes.
- **axe-core 4.14.1**: 0 violations and 0 failing nodes on the page at
  `#security` in 6 languages × 3 widths (1440, 391, 320) = 18 scans. The R121
  card remains in place and the R129 card is not duplicated in `#start`.
- **Overflow**: 0 px document overflow and 0 px card overflow in all 18 cases.
- **Console errors**: 0 console errors, 0 page errors and 0 failed responses in
  all 18 cases.
- **Screenshots** (Polish, default theme, fresh local build):
  - [`transport-security-pl-1440.png`](transport-security-pl-1440.png)
  - [`transport-security-pl-375.png`](transport-security-pl-375.png)
- **Gates**: `npm test` (same 88 suites), root `lint`, `typecheck`, `build`,
  console `i18n:gate`, `security:scan` with fresh
  `console/docs/proof-security/dependency-scan.md`, and
  `agent-env-mcp-server` `verify:docs`. No server, console application or
  dependency version changed; defaults were not raised.
