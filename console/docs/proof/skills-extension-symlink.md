# Skills extension refuses symlinked extra-file directories — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `e64241f6`.
Version stays `0.1.75`; tools stay 392 in 53 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`console/agent-env-mcp-server/src/lib/skills-extension.ts` built extra skill
file paths with `join(record.dir, ...rel.split('/'))` and checked them with a
lexical `inside()` helper before `lstat`/`readFile` (both in
`buildPublishedSkills` and in the live `read` source). A directory symlink under
the skill record directory (`recordDir/linked -> outsideDir`) with a record
listing extra.md under a symlinked subdirectory passed `inside`; `lstat` followed the parent symlink,
reported a regular file, and `readFile` returned outside bytes. Those bytes
became a published skill resource in `skills/list`/`skills/get` and could be
served by `resources/read` (subject to the digest check).

Regression added to existing `console/tests/skills-extension.test.ts` with a
mock promoted skill record and a symlinked directory; pre-fix:

```text
AssertionError [ERR_ASSERTION]: promoted skill with symlinked extra directory must be excluded
  actual: 1,
  expected: 0,
```

(`buildPublishedSkills` returned one published skill entry containing the
outside extra resource.)

## 2. Fix

- Import `resolveInsideReal` from `./fsx.js`; delete the lexical `inside()`
  helper and the unused `node:path` import.
- Both loops (`buildPublishedSkills` extras and `createSkillsSource.liveBytes`)
  now call `await resolveInsideReal(record.dir, rel)`; a `PathError` marks the
  skill excluded in the manifest build and returns `undefined` for live bytes,
  before any `lstat` or `readFile`.
- Normal extra files keep the same byte limits, secret scan and manifest
  digest; `record.files` entries remain validated by `safeRelative` for path
  shape.

## 3. Verification

- Pre-fix `npx tsx tests/skills-extension.test.ts` — RED with
  `promoted skill with symlinked extra directory must be excluded`
  (`actual: 1`, `expected: 0`).
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/skills-extension.test.ts` — EXIT 0:
  `skills-extension.test.ts: ok` (includes the new symlink exclusion test).
- `npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` — refreshed if needed;
  `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` — 0.1.75 with 397 tools, 88 suites.

## 4. Limits

- Real `SkillStore.read` currently lists regular files only (`walk` skips
  symlinks), so the exploit required a symlinked directory/record shape; this
  fix keeps the extension safe even if a future store or import change lists
  such a path. The static `resolveInside` gate does not cover this hand-rolled
  helper; the behavioral test is the pin.
- The symlinked extra file causes the whole promoted skill to be excluded from
  the manifest (same conservative policy as a secret-bearing extra file).
