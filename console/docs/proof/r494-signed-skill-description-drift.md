# R494: signed skill install no longer reports immediate drift

## Bug
`verifyAndInstallSignedSkill` saved skills through `SkillStore.save`, which collapses
`name`, `description` and `sourceUrl` to single lines (`oneLine`) and used a fallback
description when the candidate description was empty. `computeSkillBundleDigest`
normalized those fields differently (`trim` only, no fallback), so
`checkInstalledDrift` recomputed a different digest from the installed skill.
A freshly installed signed skill with `description: null` or a multi-line
description was reported as `drifted` right after a successful install (201).

## Fix
`skill-provenance.ts` now normalizes `name`, `description` and `sourceUrl` with
`normalizeInlineField` (whitespace collapsed, trimmed) in `computeSkillBundleDigest`
and in `verifyAndInstallSignedSkill` before saving and pinning. The empty-description
fallback was removed so the stored description matches the signed digest input.

## Verification
- Repro before fix: `empty-desc true 201 drift: drifted`, `multi-desc true 201 drift: drifted`.
- `console/tests/skill-provenance.test.ts` extended with empty and multi-line
  description cases asserting `status: 'verified'` after install; test passes.
- `npx tsc --noEmit -p tsconfig.json` passes.
