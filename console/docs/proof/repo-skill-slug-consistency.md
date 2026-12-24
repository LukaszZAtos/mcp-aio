# Repository skill preview/install slug consistency — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `5923e7e4`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`repoSkillSlug()` in
`console/agent-env-mcp-server/src/lib/skill-repo-preview.ts` used the explicit
candidate `slug` when supplied, while `SkillStore.save()` always derived the
written directory from `slugify(input.name)`. Preview and apply therefore
disagreed whenever `slug` was supplied and differed from the display name:

- preview read `existing = skills.read(candidate.slug, true)` and reported an
  `update_available` status with diff/approval flags for that slug;
- apply called `skills.save({ name: preview.name, ... })`, which computed a
  different slug from `name`.

Reproduction before the fix (temp `SkillStore` with installed `safe-skill`):

```text
{"ok":true,"action":"upgrade","savedSlug":"other-name","previewSlug":"safe-skill"}
old instr "# Old" other "# New"
```

The previewed skill (`safe-skill`) was never updated; a new `other-name`
skill was created instead, defeating the approval/diff target and returning a
`savedSlug` that did not match the preview.

## 2. Fix

- `console/agent-env-mcp-server/src/lib/skill-repo-preview.ts`:
  - `repoSkillSlug()` normalizes either the explicit `slug` or the name with
    the same `slugify(..., 'skill')` rule used by the store;
  - `applyRepoSkillCandidate()` passes the normalized `slug` into
    `skills.save()` so preview, read, write and `savedSlug` all refer to the
    same skill.
- `console/agent-env-mcp-server/src/store/skills.ts`: `save()` accepts an
  optional `slug` input, lowercases it, rejects anything that is not already
  a valid normalized slug (`^[a-z0-9][a-z0-9._-]*$` and `slugify(slug) ===
  slug`), and uses it instead of deriving from the display name. Existing
  `snapshotSlug` callers keep precedence; all other callers are unchanged.
- `console/tests/skill-repo-preview.test.ts`: regression installs an existing
  `safe-skill`, applies a candidate with `name: "other-name"`, `slug:
  "safe-skill"` and `approveUpdate: true`, then asserts `savedSlug ===
  "safe-skill"`, the new instructions are in `safe-skill`, and `other-name`
  does not exist.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/skill-repo-preview.test.ts
PASS skill-repo-preview tests (instruction scan, CRLF normalization, diff, dry-run, 409 update approval, 422 warning ack)
(exit 0)
$ cd console && npx tsx /tmp/repro-repo-slug.ts
{"ok":true,"action":"upgrade","savedSlug":"safe-skill","previewSlug":"safe-skill"}
old instr "# New" other undefined
```

## 4. Limits

Slugs are normalized from the same function in both preview and apply; a
caller that wants a slug different from the display name must pass a valid
slug-shaped value. No thresholds, tool counts, profiles, suites or version
changed.
