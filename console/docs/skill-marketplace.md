# Skill and template marketplace (R549)

The console marketplace collects skill candidates from four places without any
new dependency or network call:

1. **Installed skills** from `SkillStore.list/read` — real installed records with
   their complete immutable version history (`SkillStore.listVersions`).
2. **Templates** from `PLAYBOOKS` (`console/agent-env-mcp-server/src/lib/playbooks.ts`),
   rendered with `playbookSkillMarkdown` and named with `playbookSkillName`.
3. **Local catalog** from `AGENT_ENV_SKILL_MARKETPLACE_DIR`, or
   `$AGENT_ENV_HOME/skill-marketplace` when the variable is not set. Each file can
   be a JSON array, `{ "skills": [...] }`, a single JSON skill object, or a
   subdirectory with a `SKILL.md` file (frontmatter `name`/`description` is parsed).
4. **Repo and URL sources** from the existing `SourceStore`: `github`/`git`
   sources map to `repo`, `url`/`skills-sh` sources map to `url`. Cached catalog
   entries in `SourceStore.readCatalog` become candidates; an entry is installable
   when it carries `instructions`.

The module is `console/agent-env-mcp-server/src/lib/skill-marketplace.ts`.

## Entry shape

Each entry returned by `GET /api/skills/marketplace` carries:

- `id` (`installed:<slug>`, `template:<playbook id>`, `local:<slug>` or
  `source:<sourceId>:<slug>`), `slug`, `name`, `description`, `version`;
- `source` (`kind`, `id`, `label`, `url`), `sourceUrl`, `files`;
- `installed`, `installable`, `uninstallable`;
- `versions`: `[{ version, createdAt, digest, chars, notes }]` — for installed
  skills this is the full version snapshot list;
- `signature`: `{ signed, status, keyId, publisher, pinnedVersion,
  currentVersion }` where `status` is `verified`, `drifted`, `missing` or
  `unsigned`. Installed skills get pins and drift state from
  `SkillProvenanceStore.listPins`/`checkInstalledDrift`; local catalog items may
  supply a `signature` object;
- `score`: `{ total, max: 100, grade, breakdown }` computed deterministically by
  `scoreMarketplaceEntry`;
- `preview` (first 800 characters) and `instructionsLength`.

`GET /api/skills/marketplace/entry/:id` returns one entry with the full
`instructions` content plus its version history.

## Quality score (0–100)

| Part | Points |
| --- | ---: |
| Identity (`name` and `version` present) | 5 |
| Description (10+ chars: 5, 40+ chars: 5) | 10 |
| Instructions (40+ chars: 5, 200+: 10, 800+: 10, headings/lists: 5) | 30 |
| Versioning (version: 5, 2+ versions: 5, 3+ versions: 5) | 15 |
| Signature (verified: 20, drifted: 5, unsigned: 0) | 20 |
| Provenance (source URL: 5, non-template or URL: 5) | 10 |
| Files (1+ file: 5; 2+ files or 400+ chars: 5) | 10 |

Grade: A ≥ 85, B ≥ 70, C ≥ 50, D ≥ 30, F otherwise. The score uses only entry
fields, so repeated calls return the same value.

## API routes

All routes are registered before the `/api/skills/:slug` catch-all in
`console/server.ts` and return `Cache-Control: no-store`.

| Method and path | Scope | Purpose |
| --- | --- | --- |
| `GET /api/skills/marketplace` | `skills:read` or `memory:read` | List entries without full instructions, sources and counts (`total`, `installed`, `templates`, `local`, `repo`, `url`, `signed`). |
| `GET /api/skills/marketplace/entry/:id` | `skills:read` or `memory:read` | Full preview content and version history for one entry. |
| `POST /api/skills/marketplace/install` | `admin` + operator role | Body `{ id }`. Installs a template/local/repo/url entry through `SkillStore.save` with `source`, `sourceUrl` and provenance reason. Already-installed entries answer `alreadyInstalled: true`. |
| `POST /api/skills/marketplace/uninstall` | `admin` + operator role | Body `{ slug }`. Deletes the installed skill through `SkillStore.delete`. |
| `POST /api/skills/marketplace/sources` | `admin` + operator role | Body `{ kind, label, target, path?, ref? }` with `kind` in `github`, `git`, `url`, `skills-sh`. Adds a `SourceStore` source; no network fetch is made by the marketplace. |
| `DELETE /api/skills/marketplace/sources/:id` | `admin` + operator role | Removes a non-built-in source from `SourceStore`. |

Errors use `{ ok: false, error }` with stable codes such as
`marketplace-entry-not-found` (404), `marketplace-skill-not-installed` (404),
`marketplace-entry-has-no-installable-content` (400) and
`invalid-marketplace-source-kind` (400).

## Console panel

`console/src/components/SkillMarketplacePanel.tsx` is a lazy chunk rendered in
`SkillsGateView` beside `SkillProvenancePanel`. It lists entries with source,
signature and score badges; opens preview content and version history; installs
and uninstalls entries; lists sources with entry counts; and adds or removes
GitHub, Git, URL and skills.sh sources. All labels use the `r549.market.*` keys
in the six console catalogs.

## Tests and proof

`console/tests/skill-marketplace.test.ts` boots the real server and checks the
list, detail content and history, local JSON and `SKILL.md` entries, template
install/uninstall, signature pin drift, repo source add/cache/install/remove and
error paths. It runs in shard 4. Proof is in `console/docs/proof/r549-audit.md`.
