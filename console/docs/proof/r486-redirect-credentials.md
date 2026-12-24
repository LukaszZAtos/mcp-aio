# R486: do not forward vault credentials across redirect origins

## Problem

`fetchGuarded` followed redirects with the same `init.headers` on every hop.
New private repository fetch sends a `SecretStore` token in `Authorization`,
`PRIVATE-TOKEN` or a Basic header. If the server redirected to another origin,
the token went to that host. An https to http redirect also kept the header.

## Fix

- `console/agent-env-mcp-server/src/lib/ssrf.ts`: on a redirect whose `URL.origin` differs from the current
  URL (host, port or scheme), drop `authorization`, `proxy-authorization`,
  `cookie`, `private-token` and `x-access-token` headers.
- `console/agent-env-mcp-server/src/lib/private-repo-auth.ts`: refuse a final URL that is not `https:`.
- `tests/private-repo-auth.test.ts`: real `fetchGuarded` with a mocked
  transport and public address checks the token on the first hop and its
  absence on a cross-origin redirect.

## Verification

```
cd console
npx tsx tests/private-repo-auth.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass. Test output:
`PASS private-repo-auth tests (URL creds/query/scheme/SSRF block, vault-only Bearer/PRIVATE-TOKEN/Basic, error scrubbing)`.
`TSC=0`, `SCAN=0`.
