# Safe upgrade

`npx agent-env-mcp-server upgrade` updates the installed package without
silent changes: it backs up the state first, installs the latest version, runs
`doctor`, and rolls back both the version and the state when `doctor` fails.

```sh
npx agent-env-mcp-server upgrade --check     # latest version, date, CHANGELOG entries
npx agent-env-mcp-server upgrade --dry-run   # the full plan, no writes
npx agent-env-mcp-server upgrade             # backup, install, doctor, rollback on fail
```

## Modes

### `upgrade --check`

Compares the installed version with the latest version on the npm registry and
prints the latest number and date, the installed number, and the CHANGELOG
entries between the two. Entries are parsed from the package CHANGELOG
(`main` branch, `agent-env-mcp-server/CHANGELOG.md`). Two short markers call
out entries that matter after an update:

- `[behavior change]` — the entry changes default behavior, removes or renames
  something, or is listed under `Changed`, `Removed`, `Deprecated` or
  `Security`.
- `[post-update step]` — the entry asks for an action after the upgrade, such
  as running a migration, restarting, or setting a value.

Entries from versions newer than the installed one up to the latest one are
shown; older entries are not. `--check` writes no files, installs nothing and
runs no `doctor`.

### `upgrade --dry-run`

Fetches the latest version and prints every step of the real upgrade with a
timestamp on stderr: backup path, install command, `doctor` call and the
rollback plan. It writes no archive, does not call npm, does not run `doctor`
and does not change state or packages.

### `upgrade`

1. Reads the installed package version and the registry latest version.
2. Exports the state archive with the existing state export to
   `AGENT_ENV_HOME/state-backup-<time>/state.json`. **The archive is always
   created before any install**, with checksums and schema versions, token
   hashes only and no secrets (same defaults as `state export`).
3. Installs the latest version: `npm install -g agent-env-mcp-server@<latest>`.
4. Runs `doctor --json` from the installed version.
5. On success it prints one sentence with the new version and backup path.
6. If `doctor` returns `fail`, it installs the previous version again and
   restores the state from the archive byte for byte (no migration rewrite of
   the restored files), then prints one sentence with the failed check and the
   backup path.

```text
[05:59:34.241] registry: https://registry.npmjs.org/agent-env-mcp-server
[05:59:34.271] target: latest 0.3.0 (2026-12-20), installed 0.2.0
[05:59:34.272] backup state: export to /home/me/.agent-env/state-backup-2026-12-16T05-59-34-272Z/state.json
[05:59:34.290] backup created: 7 file(s), checksum 8f7ff34e5957
[05:59:34.291] install: npm install -g agent-env-mcp-server@0.3.0
[05:59:35.100] installed agent-env-mcp-server@0.3.0
[05:59:35.101] doctor: running for version 0.3.0
[05:59:35.200] doctor passed
Upgrade complete: 0.2.0 -> 0.3.0; doctor passed; state backup is at /home/me/.agent-env/state-backup-2026-12-16T05-59-34-272Z/state.json.
```

## When `doctor` fails

The failed check is named in the log and in the final sentence. The command
reinstalls the previous package version, restores every state file from the
archive byte for byte (the archive file itself stays in
`state-backup-<time>/`), and exits `2`.

```text
[05:59:35.200] doctor failed: state files: 1 invalid: tokens.json (invalid JSON)
[05:59:35.201] rollback: install previous version 0.2.0
[05:59:36.000] install: npm install -g agent-env-mcp-server@0.2.0
[05:59:36.400] installed agent-env-mcp-server@0.2.0
[05:59:36.401] rollback: restore state byte-for-byte from /home/me/.agent-env/state-backup-2026-12-16T05-59-34-272Z/state.json
[05:59:36.450] rollback complete
Upgrade failed and rolled back to 0.2.0: doctor failed (state files: 1 invalid: tokens.json (invalid JSON)); state restored byte-for-byte from /home/me/.agent-env/state-backup-2026-12-16T05-59-34-272Z/state.json.
```

If reinstalling the previous version or restoring the archive fails, the
command says `Rollback incomplete` with the reason, the backup path and the
`doctor` failure, and exits `1`.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success: upgrade completed and `doctor` passed, or already up to date, or `--check`/`--dry-run` succeeded. |
| `1` | Failure without a version rollback: no network, no latest version, latest older than installed, backup failure, install failure, or rollback itself failed. State and version were not rolled back together, or nothing was changed. |
| `2` | `doctor` failed after install; previous version installed and state restored byte for byte from the archive. |

## No network, no latest version, older latest

Each of these prints a timestamped step on stderr, one clear sentence on
stdout and exits `1`, without a stack trace and without changing files or
packages:

- registry unreachable: `No change: cannot reach the registry at <url> (<reason>); no changes made.`
- registry has no `dist-tags.latest`: `No change: registry has no latest version for agent-env-mcp-server; no changes made.`
- latest older than installed: `No change: latest registry version <version> (<date>) is older than installed <version>; no changes made.`

The same latest version exits `0` with `Up to date: installed <version> is the latest version; no changes made.`

## Output rule

Every step writes one line to stderr with a timestamp prefix
`[HH:MM:SS.mmm]`. The result is one final sentence on stdout. No command prints
a stack trace for expected failures.

## Signed release manifest

A signed `release-manifest.json` (SHA-256 of every file, version, date,
Ed25519 signature) is designed but not enforced yet: `upgrade` still trusts
npm registry version and integrity. Format, signature verification on a dummy
fixture and the rollout plan after decision D3 are in
[release-manifest.md](release-manifest.md) (`console/docs/release-manifest.md`).

## Mirrors and offline tests

- `AGENT_ENV_UPGRADE_REGISTRY` — registry base URL (default `https://registry.npmjs.org`).
- `AGENT_ENV_UPGRADE_CHANGELOG_URL` — CHANGELOG source used by `--check`.
- `AGENT_ENV_UPGRADE_NPM` — npm executable (default `npm`).
- `AGENT_ENV_UPGRADE_DOCTOR` — doctor executable override; tests point it at a local stub.

`agent-env-mcp-server/scripts/upgrade-cli.test.mjs` runs offline with a local
HTTP stub registry (newer, same and older latest versions, missing latest and
unreachable registry), a fake npm, and a fake `doctor`:

- `--check` shows the latest number, date and marked CHANGELOG entries between
  installed and latest;
- same version exits `0` and older latest exits `1`, both without changes;
- missing latest and no network give a clear sentence, exit `1` and no stack;
- `--dry-run` prints every step and writes nothing;
- success installs the new version, keeps `state-backup-<time>/state.json` and
  reports `doctor` passing;
- when `doctor` fails after modifying state, `upgrade` reinstalls the previous
  version, exits `2`, and every state file equals the archive byte for byte.
