# R492: strict arguments cover unions and tuples; website lists security guards

## Change

- `console/agent-env-mcp-server/src/lib/strict-arguments.ts` checks `anyOf` and
  `oneOf` object branches: a value is accepted when at least one object branch
  has no undeclared key, and rejected with the first unknown path when every
  object branch rejects it. `prefixItems` tuples are walked like `items`
  arrays.
- `console/tests/multi-workspace.test.ts` covers union acceptance, union
  rejection and a bad key in a tuple item.
- The security hardening list on the website (`src/i18n/copy/lazy-*.ts`, six
  languages) now names strict argument checks, unsafe regex blocking and
  credential-free cross-origin redirects.

## Verification

```
cd console
npx tsx tests/multi-workspace.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
cd ..
node scripts/check-facts.mjs
node scripts/build-id.mjs --write
```

All pass: `PASS multi-workspace tests`, `TSC=0`, `SCAN=0`, facts match.
