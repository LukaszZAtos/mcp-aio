# R485: one slug rule for repository skill preview and install

## Problem

`POST /api/skills/repo-preview` loaded installed skills using
`(candidate.slug || candidate.name).toLowerCase()`. The evaluator and
`applyRepoSkillCandidate` use `slugify(name)` when no explicit slug is given.
For a candidate named `My Cool Skill` the route read `my cool skill`, found
nothing, and reported `new` instead of `update_available`. The approval gate
for replacing an installed skill was then skipped.

## Fix

- `skill-repo-preview.ts`: export `repoSkillSlug(candidate)`, used by the
  evaluator, the apply path and the console route.
- `server.ts`: `/api/skills/repo-preview` collects slugs with `repoSkillSlug`.
- `skill-repo-preview.test.ts`: checks a spaced display name matches an
  installed slug and reports `update_available` with `installedVersion`.

## Verification

```
cd console
npx tsx tests/skill-repo-preview.test.ts
npx tsc --noEmit -p tsconfig.json
```

Both pass. Output:
`PASS skill-repo-preview tests (instruction scan, CRLF normalization, diff, dry-run, 409 update approval, 422 warning ack)`
and `TSC=0`.
