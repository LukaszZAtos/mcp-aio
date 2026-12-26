# R512: output guardrail scans the whole response

## Finding

`inspectToolOutput` in
`console/agent-env-mcp-server/src/lib/output-guardrail.ts` set
`scanTarget = original.slice(0, maxScanChars)` and later appended `tail`
untouched. Hidden Unicode, beacons, prompt injection, secrets and PII after
`maxScanChars` (default 200,000 characters) bypassed sanitize mode and block
mode entirely. An untrusted tool or bridge response could hide an injection
or a credential after that many harmless characters.

## Fix

- Output longer than `maxScanChars` is split into chunks of `maxScanChars`;
  each chunk runs through the same inspection and its findings are merged by
  category, code and severity with summed counts.
- Sanitize mode joins the sanitized chunks; block mode blocks when any chunk
  matches the policy; observe mode reports the merged findings without
  changing the text.
- `truncatedForScan` is now always `false`: no tail is left unscanned.

## Verification

- `npx tsc --noEmit` in `console/`: PASS.
- `npx tsx tests/output-guardrail.test.ts`: PASS; section 5b sends 1,200 clean
  characters followed by a secret in sanitize mode (redacted) and by an
  injection in block mode (blocked).
- Site hardening copy names the full-output scan in all 6 languages;
  `src/build-id.ts` refreshed.
- `node scripts/build-id.mjs --check`, `node scripts/check-facts.mjs`,
  `node scripts/verify-docs.mjs`: PASS.
