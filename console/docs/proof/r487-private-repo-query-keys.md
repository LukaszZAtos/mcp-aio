# R487: cover common credential query names in private repo URLs

## Problem

Private repository URLs are checked for credentials before any fetch. The
guard compared query keys by exact lowercase name against a short list. Common
forms such as `access-token`, `auth_token`, `signature` and
`X-Amz-Security-Token` passed the guard and were returned in `cleanUrl` by
`/api/skills/private-repo/check`, even though tokens in URLs leak to logs.

## Fix

- `private-repo-auth.ts`: normalize query key case and separators
  (`access-token`, `access_token`, `AccessToken` are equal) and match a wider
  list covering token, key, password, secret, credential, SAS and AWS/GCS
  signature parameter names. Rejected keys still never echo their values.
- `private-repo-auth.test.ts`: rejects the five common variants and accepts a
  normal query (`ref=main&path=SKILL.md`).

## Verification

```
cd console
npx tsx tests/private-repo-auth.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass: test PASS, `TSC=0`, `SCAN=0`.
