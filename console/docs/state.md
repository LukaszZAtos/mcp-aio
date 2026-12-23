# State schema versions, migration, export and import

Every state file in `AGENT_ENV_HOME` is versioned. The current store schema
version is **1**. Old files are migrated at startup; files from a newer release
are refused with an instruction and are never overwritten.

## Files and schema versions

| File or folder in `AGENT_ENV_HOME` | Version field | Current version | Migration |
| --- | --- | --- | --- |
| `tokens.json` | `schemaVersion` (JSON) | 1 | Adopt unversioned; migrate older `version`/`schemaVersion`; write `schemaVersion: 1` |
| `apps.json` | `schemaVersion` (JSON) | 1 | Same as `tokens.json` |
| `tasks.json` | `schemaVersion` (JSON) | 1 | Same as `tokens.json`; old `version: 0` moves to `schemaVersion: 1`, `version: 1` |
| `resume.json` | `schemaVersion` (JSON) | 1 | Same as `tokens.json` |
| `oauth-state.json` | `schemaVersion` (JSON) | 1 | Adopt/migrate at startup; written with `schemaVersion: 1` |
| `oauth-clients.json` | `schemaVersion` (JSON) | 1 | Adopt/migrate at startup; written with `schemaVersion: 1` |
| `resilience.json` | `schemaVersion` (JSON) | 1 | Adopt/migrate at startup; written with `schemaVersion: 1` |
| `inbox.json`, `sources.json`, `policies.json`, `approvals.json`, `goals.json`, other root JSON stores | `schemaVersion` (JSON) | 1 | Adopt unversioned; migrate older `version`/`schemaVersion` |
| `memory/*.json`, `handovers/*.json`, `golden/*.json`, `events/*.json` | `schemaVersion` (JSON) | 1 | Same JSON rules as root files |
| `skills/*/SKILL.md` | `schema_version` (YAML frontmatter) | 1 | Add `schema_version: 1` as the first frontmatter line; rewrite older versions in place |
| `traces/`, `outcomes/`, `routing/`, `optimization/`, `golden/`, `promotions/`, `trajectories/`, `reflections/`, `events/` (`*.jsonl`) | `version` on each JSONL record | 1 | Append-only: checked at startup, never rewritten; a newer record refuses the home |
| `.schema.json` | `schemaVersion` | 1 | Manifest of the last migration: time, run counters and rewritten files |

Not state (skipped by migration and export): `sandbox/`, `browser/`,
`snapshots/`, `artifacts/`, `databases/`, `sources-cache/`, `test-runs/`,
`apps/`, `.locks/`, `.quarantine/`, `state-backup-*/`, and the temporary
`.import-*/` staging directory that `state import` removes before it returns.
`events/` (`events.json`, `watches.json`, `webhooks.json`, `events.jsonl`) is
state: export and import include it and migration checks its schema versions.
`tasks/` (one JSON file per Tasks-extension task, `home/tasks/<taskId>.json`)
is state too and is not excluded from export; `state export` includes the task
files still on disk. `TaskJobStore.init()` prunes terminal task files older
than `ttlMs + 24 h` (`TASK_JOB_RETENTION_MS`) before closing working tasks, so
old expired results are not carried into later archives; active tasks and
expired tasks inside the retention window are exported as before.

## Migration rules

- **At startup:** the console runtime calls `migrateAgentHome(AGENT_ENV_HOME)`
  before opening stores; the stdio package does the same before `serveMcp`.
  A dry run is available with `npx tsx agent-env-mcp-server/src/index.ts --migrate --dry-run`.
- **Old, unversioned file:** every field is kept and `schemaVersion: 1` is added.
  An old SKILL.md gets `schema_version: 1` on the first frontmatter line.
- **Older version:** moved to version 1 in one pass, data preserved, `.schema.json`
  updated. JSONL lines are only inspected, never rewritten.
- **Same version:** no write.
- **Newer version:** migration stops before writing any file and throws a clear
  error naming the file and version, with the instruction to upgrade
  `agent-env-mcp-server` or restore a backup. Store readers apply the same
  refusal, so a newer file is never silently overwritten.
- **Writes:** every store writes the current version (`schemaVersion: 1` in
  JSON, `schema_version: 1` in SKILL.md).

### Three older shapes that migrate

1. Unversioned JSON object, for example `tokens.json` with only `tokens` (and
   `apps.json` with only `apps`): adopted, keeps every record, gets
   `schemaVersion: 1`.
2. JSON object with `version: 0` (for example old `tasks.json`): migrated to
   `schemaVersion: 1` and `version: 1`.
3. SKILL.md without `schema_version` in its frontmatter: adopted and rewritten
   with `schema_version: 1` as the first line.

A file with `schemaVersion: 9` or `schema_version: 3` is refused with
`SchemaTooNewError` and its bytes stay unchanged.

## Corrupt files and quarantine (R155, extended in R163)

A whole-file JSON state store that exists but cannot be parsed, or whose parsed
value does not have the store shape, is never read as an empty store and is
never overwritten by the next save. On the first failed read `readJsonStateFile`
(in `console/agent-env-mcp-server/src/lib/json-store.ts`) copies the file next
to the original as `<name>.corrupt-<timestamp>` (for example
`tokens.json.corrupt-2026-12-17T12-00-00-000Z`) with mode `0600`, adds an entry
to the shared quarantine registry (store, file name, copy path, reason, time —
never the file content) and writes one log line with file and copy names only.
The original bytes stay in place, so ``state export`` keeps the same view and
``state import --force`` can still back them up. The helper takes an optional
shape validator; a corrupt file returns the error naming the copy, while
`init()` swallows it so one damaged store does not block console startup.

Covered whole-file stores (R163): `policies.json`, `approvals.json`,
`budgets.json`, `workflows.json`, `apps.json`, `goals.json`, `tasks.json`,
`secrets.json`, `prompts.json`, `rag.json`, `graph.json`, `embeddings.json`,
`reflections.json`, `orchestrator.json`, `evals.json`, `inference-providers.json`,
`planning-notebook.json`, `optimization-journal.json`, `roi-engine.json`,
`interaction-log.json`, `compliance-brainstorming.json`, `resource-notifications.json`,
`agent-setup.json`, `cloudflare-pages.json`, `bridge.json`, `collaborations.json`,
`dojo-health-guardian.json`, `dojo-multimodal-drift.json`,
`sweeper-prioritizer.json`, `dojo-templates.json`, `team-skill-matrix.json`,
`resource-governor.json`, `pattern-analyzer.json`, `mcp-value-booster.json`,
`agent-efficiency-hub.json`, `agent-coordination-hub.json`, `context-guard.json`,
the event log, watch, webhook and delivery JSON files under the events
directory, `resume.json`, and the R155 stores listed below. Per-record stores (`memory`, `handovers`, `snapshots`, `artifacts`,
`outcomes`) keep their existing R155 `.quarantine/<store>/` move behaviour and
share the same registry.

- **Missing file:** unchanged — first start creates defaults or an empty store.
- **Corrupt `tokens.json`:** the token store refuses `list`, `create` and
  `revoke` with `State file "tokens.json" is corrupt (...)` naming the
  quarantine copy; `verify` returns `null` (no token authenticates) and the file
  is not overwritten. `init()` quarantines at startup and keeps the console
  reachable so the operator can restore the file.
- **Corrupt `agents.json`:** `init()` quarantines and logs; `agent_list`,
  `agent_create`, `agent_update` and the REST `/api/agents` routes return the
  same readable error instead of an empty registry.
- **Corrupt `policies.json` / `approvals.json`:** `init()` no longer writes
  default rules over the file; `listRules`, `upsertRule`, `listApprovals`,
  approval decisions and `createApprovalRequest` return the error naming the
  copy. Default rules are written only when the file is missing.
- **Corrupt `budgets.json`, `workflows.json`, `apps.json`, `goals.json`,
  `tasks.json`, `events.json` and the other R163 stores:** read/write returns
  `State file "..." is corrupt (...)` with the copy name; no default seed,
  starter workflow or empty catalog is persisted over the damaged file.
- **R155 stores:** `tokens.json`, `agents.json`, `sources.json`,
  `sandboxes.json`, `dojo-schedules.json` and `runs.json` keep the same
  behaviour as in R155.
- **Registry, API and log:** `env_overview` reports the entries in its existing
  `corrupt` summary (`byStore` names the affected stores); the startup log has
  one `[agent-env-mcp] record quarantine: ...` line and the first detection logs
  `[agent-env-mcp] corrupt state file quarantined: store=... file=... copy=...`.
  No token, secret or note content is printed or stored in the registry.
- **Export/import:** `state export` skips `.quarantine/` and every
  `*.corrupt-*` copy; `state verify` still works on existing archives. During
  `state import --force` a quarantine copy and `.quarantine/` already in the
  home stay in place (they are not removed and not written into the backup).

Recover: open the `*.corrupt-*` copy, fix the JSON, move it back over the
original path (or restore the file with `state import --force`), then restart
the console. A fresh process clears the in-memory quarantine registry.

## doctor

`npx agent-env-mcp-server doctor` shows one `schema` line per state file (its
version and whether it is current, pending migration or refused) and one
`migration` line with the last migration result from `.schema.json`. A refused
file is `fail` with exit code 1.

`npx agent-env-mcp-server doctor --json` prints the same data as JSON for
scripts: `{ ok, exitCode, next, version, durationMs, lines, checks, state }`.
`checks` (same as `lines`) is the ordered list of `{ status, label, detail }`;
`state` has `{ schemaVersion, files: [{ file, kind, schemaVersion, from, to, action, reason }], migration: { pending, adopted, migrated, unchanged, skipped, refused, last } }`.
Exit code is `0` when `ok` is `true`, otherwise `1`.

## Export, verify, import and restore

```sh
npx agent-env-mcp-server state export state.json
npx agent-env-mcp-server state verify state.json
npx agent-env-mcp-server state import state.json
npx agent-env-mcp-server state import state.json --force
npx agent-env-mcp-server state restore ~/agent-env/state-backup-2026-12-16T10-05-00-000Z
npx agent-env-mcp-server state restore state.json --dry-run
npx agent-env-mcp-server state import state.json --force --keep-backups 3
```

The archive is one JSON file:

```json
{
  "format": "agent-env-state",
  "version": 1,
  "schemaVersion": 1,
  "exportedAt": "2026-12-16T10:00:00.000Z",
  "withSecrets": false,
  "excluded": ["secrets.json", "secrets.json.key"],
  "excludedDirs": [".git", ".import-*", ".locks", ".quarantine", "apps", "artifacts", "browser", "databases", "node_modules", "sandbox", "snapshots", "sources-cache", "state-backup-*", "test-runs"],
  "checksum": { "algorithm": "sha256", "value": "<sha256 of canonical payload>" },
  "tokens": [{ "id": "tok_1", "label": "agent", "prefix": "aenv_12345678", "sha256": "<token hash>" }],
  "payload": { "files": { "tokens.json": { "content": "...", "sha256": "<file sha256>" } } }
}
```

- `state export <file>` writes every state file with a sha256 per file and one
  archive checksum over the payload. It never contains raw `aenv_` tokens: token
  records keep only prefixes and hashes, and raw token strings in any file are
  replaced with `sha256:<hash>`. `secrets.json` and `secrets.json.key` are
  excluded by default.
- **Webhook signing secrets (R183, L4):** without `--with-secrets`,
  `$AGENT_ENV_HOME/events/webhooks.json` stays in the archive, but every top-level secret field
  of each subscription is removed: `secretDigest` (the raw hex HMAC key that
  signs deliveries), `secret`, `secretHash`, `secretPrefix`, `token`,
  `password`, `key` and other `secret*`/`*Digest` fields. The subscription
  settings stay: `id`, `ownerId`, `operator`, `name`, `url`, `arguments`,
  `cursor`, `createdAt`, `expiresAt` and the last delivery fields. The export
  result adds a warning with the removed field count. With `--with-secrets`
  `$AGENT_ENV_HOME/events/webhooks.json` is exported as is (the secret digest is kept).
  `$AGENT_ENV_HOME/events/events.json`, `$AGENT_ENV_HOME/events/events.jsonl` and
  `$AGENT_ENV_HOME/events/webhook-deliveries.json` contain no signing secrets and are exported
  unchanged.
- **`excludedDirs` (R161):** every export result, `state verify` and archive
  JSON name the directories that are not in the archive: `.git`, `.import-*`,
  `.locks`, `.quarantine`, `apps`, `artifacts`, `browser`, `databases`,
  `node_modules`, `sandbox`, `snapshots`, `sources-cache`, `state-backup-*`
  and `test-runs`. The list comes from the same `EXPORT_EXCLUDED_DIRS` constant
  that `state export` uses to walk the home, so it matches the files actually
  left out. `events/` is state and is not excluded: export, import, verify,
  migration and restore all include it.
- `state export <file> --with-secrets` includes the encrypted secrets store and
  its key file. The command prints a warning to stderr and records a
  `WARNING: --with-secrets ...` field in the archive; keep that archive private.
- `state verify <file>` checks the per-file checksums, the archive checksum and
  every schema version, and writes nothing. It exits `1` on a mismatch, invalid
  JSON, an unknown format/version or a schema newer than supported. Older files
  are listed as pending migrations, not as errors.
- `state import <file>` verifies first, then writes to an empty
  `AGENT_ENV_HOME` and runs migration immediately. On a non-empty home it
  refuses without `--force` and changes nothing.
- `state import <file> --force` first copies the existing contents to
  `AGENT_ENV_HOME/state-backup-<timestamp>/` (for example
  `state-backup-2026-12-16T10-05-00-000Z/`), then replaces the state and runs
  migration. Existing secrets files are kept when the archive was exported
  without `--with-secrets`. `events/` history files are replaced with the
  archive like every other state file. A `$AGENT_ENV_HOME/events/webhooks.json` from a
  no-secrets archive has subscriptions without `secretDigest`: after import
  `events/subscriptions` lists them with status `needs_secret`, they do not
  send deliveries and `events/replay` refuses them until you create a new
  subscription with `events/subscribe` (which returns a new `whsec_` secret)
  and remove the old one with `events/unsubscribe`. Import an archive made
  with `--with-secrets`, or restore a local backup, to keep the old signing
  keys. **Backup manifest (R165):** the copy is
  written to `state-backup-<time>.tmp-*`, checked against
  `backup-manifest.json` (relative paths, sizes, SHA-256, schema versions,
  `createdAt`, `source` and a manifest checksum) and only then renamed to
  `state-backup-<time>/`. If copying or verification fails, the temp folder is
  removed and no partial `state-backup-*` is left.
- **Atomic import (R157):** the whole import holds the file lock `state` in
  the home `.locks` directory. Every archive file is written and
  migrated in a hidden `.import-<time>/` directory inside the home first; a
  failure in verification, staging or migration leaves every existing file
  untouched. After the backup, each file moves into place with an atomic
  rename. If a rename fails, moved files are removed and the backup is copied
  back. The staging directory is always removed before the command returns.
- **`state restore <backupDir|archiveFile>` (R161, manifest in R165):** restores
  state from a `state-backup-<time>/` directory inside the home (the raw copy
  written by `state import --force`, or the `upgrade` backup whose `state.json`
  is a checksummed archive) or directly from an export archive file. It uses
  the same `state` lock, hidden `.import-<time>/` staging, migration of the
  staged copy, backup `state-backup-<time>/` of the current home and atomic
  rename swap as `state import`; a failed rename rolls back from the backup.
  Every source is verified first (checksum and schema for an archive; for a raw
  backup directory, the R165 manifest checksum, every file size/SHA-256/schema
  version and the exact file list before staging). A bad manifest, a changed
  or missing file, an unlisted file, a missing path, a file that is not an
  archive, an empty backup folder, invalid JSON or a newer schema fails with a
  clear error and changes nothing. Old raw backups without
  `backup-manifest.json` still restore for compatibility, but the result has a
  `warnings` entry and the CLI prints a warning to stderr; no extra flag is
  needed. `events/` is restored with the other state files; excluded
  directories are not read from a backup directory and stay as they are in the
  home. R155/R163 quarantine is kept: `.quarantine/` and `*.corrupt-*` files
  stay in the home and are never replaced or removed. Existing secrets files
  stay when the source has none. `--dry-run` validates the source and prints
  the files that would be restored and removed, without writing anything.
- **Backup retention (R165):** after a successful `state import` or
  `state restore` the home keeps the newest 5 `state-backup-*` folders (older
  ones are removed); `--keep-backups N` sets another positive limit. A failed
  import/restore never prunes backups. The current restore source is never
  removed, even when it is older than the limit. `--dry-run` never prunes.
  `state export` and backup copies still skip `state-backup-*` via
  `excludedDirs`.
- On success the restore CLI writes one confirmation line to stderr
  (`State restored from ...`) next to the JSON result.

- **Bounded reads and streaming backup hashes (R195):** whole-file reads now
  check `stat().size` before `readFile` through
  `readTextFileCapped(path, maxBytes)`
  (`console/agent-env-mcp-server/src/lib/bounded-read.ts`); an oversized file
  fails with a controlled error that names the limit and the env var to raise,
  without loading the file and without quarantine or a partial archive. Limits
  (all configurable in bytes):
  - `AGENT_ENV_STATE_MAX_BYTES` — JSON state stores read through
    `readJsonStateFile`, default **64 MiB** (`console/agent-env-mcp-server/src/lib/json-store.ts`).
  - `AGENT_ENV_WORKFLOW_STATE_MAX_BYTES` — workflows state file, default
    **16 MiB** (`console/agent-env-mcp-server/src/store/workflows.ts`).
  - `AGENT_ENV_WEBHOOK_STATE_MAX_BYTES` — `webhooks.json` and
    `webhook-deliveries.json`, default **1 MiB** (4× the 256 KiB write cap;
    `console/agent-env-mcp-server/src/store/webhooks.ts`).
  - `AGENT_ENV_STATE_ARCHIVE_MAX_BYTES` — archive read (verify/import/restore),
    total `state export`, and total restore source directory, default
    **512 MiB** (`console/agent-env-mcp-server/src/store/state-archive.ts`).
  - `AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES` — one exported file, one restored
    backup-directory file, and `backup-manifest.json`, default **64 MiB**.
  - `AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES` — schema-version detection for backup
    manifest/verification, default **16 MiB**; a larger `.json`/`.jsonl`/`SKILL.md`
    file keeps streaming checksum and size but records `schemaVersion: null`
    (never guessed from a partial read).
  - R204 continues the same `readTextFileCapped` path for the remaining
    journals: `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES` (default **16 MiB**),
    `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES` (**16 MiB**),
    `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES` (**16 MiB**),
    `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` (**32 MiB**),
    `AGENT_ENV_PRICE_CATALOG_MAX_BYTES` (**1 MiB**),
    `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES` (**16 MiB**),
    `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES` (**16 MiB**). A journal over its
    limit throws `FileTooLargeError` with the env hint instead of being read or
    treated as empty. `usage-learning.json` uses the existing write cap
    `AGENT_ENV_USAGE_LEARNING_MAX_BYTES` (**256 KiB** default); the caller file
    uses `AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES` (default 32 × that cap,
    **8 MiB** for the default).
  - R204/R481 workspace limits: `rag.indexWorkspace` skips a single file and a
    directory entry over **256,000 bytes** (`st.size` before `readFile` plus a
    post-read byte check); `agent-efficiency-hub` reads source files up to
    `AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES` (**1 MiB**); sandbox
    `readFileInSandbox` reads up to `AGENT_ENV_SANDBOX_FILE_MAX_BYTES`
    (**2 MiB**, the write cap) and `listFiles` hashes from a stream for any
    file size; a downloaded skill body and catalog JSON are fetched through
    `fetchGuarded` (`console/agent-env-mcp-server/src/lib/guarded-response.ts`),
    which caps the RAW wire stream before decompression (GHSA-hv7x-73r7-c6pf):
    `AGENT_ENV_SKILL_IMPORT_MAX_BYTES` (**256 KiB**) for a skill, with a 5 MiB
    transport ceiling, and 5 MiB for a catalog response. The decoded output is
    capped by the same limit, and an oversized skill is not saved.
  `buildBackupManifest` and `verifyBackupAgainstManifest` hash every file with
  `createReadStream` + `createHash` (SHA-256) instead of loading it into memory.
  A file over a limit during export writes nothing; a backup manifest that
  fails verification leaves no partial backup. See
  `console/docs/large-results.md` for the agent-facing limits.

- **Locked, bounded append-only journals (R205, L4 round 22):** the JSONL
  journals below write through `appendJsonlLine`
  (`console/agent-env-mcp-server/src/lib/append-log.ts`): one line at a time
  under the shared `withLock` lock (one lock name per journal, in the journal
  directory), so two processes never race a read-modify-write (`revoke`, prune,
  repair). While the new line fits, the write is one plain append; when it
  would pass the limit, the oldest lines are dropped and the newest lines plus
  the new line are written atomically (`writeFileAtomic`). A single line larger
  than the whole limit fails with `FileTooLargeError` and nothing is written.
  Line format and existing files are unchanged. The write limit is the same
  variable and default as the R204 read limit for that journal (see the list
  above): `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES`,
  `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES`, `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES`,
  `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES`, `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES`
  and `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES`. Retention is generous (16 MiB for
  consents, outcomes and grounded reflections, 32 MiB for receipts,
  configurable in bytes) and pruning drops only the oldest lines, so the
  newest lines and the latest state per consent id stay readable; the reads
  still use `readTextFileCapped`, so a file left over the limit by an older
  release returns the controlled error until the next append prunes it.
  `OutcomeStore.scanCorruption()` keeps the R204 behaviour on an oversized
  journal (it fails with a clear error and touches nothing), so startup
  repair never loads it whole. Tests in `console/tests/state.test.ts` cover two
  processes granting consents into one file (30 lines, no loss), concurrent
  budget appends, pruning under the limit and sparse oversized files.

### Backup example

```sh
# 1. Export the current home (no raw tokens, no secrets).
npx agent-env-mcp-server state export ~/agent-env-before-upgrade.json
npx agent-env-mcp-server state verify ~/agent-env-before-upgrade.json

# 2. Import into a non-empty home: a backup is made first.
npx agent-env-mcp-server state import ~/agent-env-before-upgrade.json --force
# -> state-backup-2026-12-16T10-05-00-000Z/ in AGENT_ENV_HOME

# 3. Restore from that backup, an upgrade backup or an archive if needed.
npx agent-env-mcp-server state restore ~/agent-env/state-backup-2026-12-16T10-05-00-000Z --dry-run
npx agent-env-mcp-server state restore ~/agent-env/state-backup-2026-12-16T10-05-00-000Z
# -> a fresh state-backup-<time>/ is made first; quarantine copies stay in place
```

## Upgrade and the state archive

`npx agent-env-mcp-server upgrade` always exports the state with `state export`
before it installs a newer version. The archive is written to
`AGENT_ENV_HOME/state-backup-<time>/state.json` (same checksum, schema versions,
token hashes only and no secrets by default), and the folder stays after the
upgrade, whether `doctor` passes or fails. If `doctor` fails after the install,
the previous version is installed again and the state is restored from that
archive byte for byte. See [upgrade.md](upgrade.md) for the steps, output and
exit codes.

## Tests

`console/tests/state.test.ts` runs in `npm test` in `console/` and
`agent-env-mcp-server/scripts/state-cli.test.mjs` runs in `npm test` in the
package, both offline:

- migration of three older shapes: unversioned JSON, `version: 0` JSON, SKILL.md
  without `schema_version`;
- newer `schemaVersion`/`schema_version` refused with instruction, bytes kept;
- corrupt archive checksum and corrupt file checksum rejected by `verify` and
  `import`;
- `import` without `--force` on a non-empty home refused, nothing changed;
- full `export` -> `import` into an empty home preserves tokens (hash and
  prefix), skills and tasks, and `--force` writes a `state-backup-*` folder;
- startup migration visible in `doctor` and in `doctor --json`;
- R161: `excludedDirs` matches the directories left out of export and includes
  no `events/`; `state restore` from a `state-backup-*` folder, from an export
  archive and from an upgrade backup (`state.json`), `--dry-run`, rollback on a
  failed swap, clear errors for bad sources, and R155 quarantine kept in place;
- R165: `backup-manifest.json` matches backup files (paths, sizes, SHA-256,
  schema versions), failed backup copy leaves no temp/final folder, a bad
  manifest checksum or changed file is rejected, an old backup without a
  manifest restores with a warning, retention keeps N newest (default 5), does
  not prune on failure/dry-run and never removes the restore source; the CLI
  test covers `--keep-backups N`, an invalid value, a tampered manifest and the
  old-backup warning.
