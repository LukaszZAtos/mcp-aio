# R491: reject credential query names by suffix

## Problem

Private repository URLs are checked for credentials, but the guard matched
only exact names from a short list. Common names such as `github_token`,
`x-access-token`, `sessionToken`, `dbPassword` and `myApiKey` passed the guard
and their URLs were returned in `cleanUrl`.

## Fix

- `private-repo-auth.ts`: normalized query keys that end in `token`, `secret`,
  `password`, `passwd`, `passphrase`, `apikey`, `credential`, `privatekey` or
  `accesskey` are rejected (case and separators are ignored).
- `private-repo-auth.test.ts`: added those five parameter names to the
  rejected query-key checks.

## Verification

```
cd console
npx tsx tests/private-repo-auth.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass: `PASS private-repo-auth tests`, `TSC=0`, `SCAN=0`.
