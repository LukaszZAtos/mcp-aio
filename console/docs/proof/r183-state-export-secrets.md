# R183 — `state export` without `--with-secrets` no longer leaks webhook HMAC keys (L4, round 20)

## Problem

`state export` without `--with-secrets` excluded only `secrets.json`,
`secrets.json.key` and `*.secret-key`. Every other state file went into the
archive with only raw `aenv_` tokens redacted and `tokens.json` sanitized, so
`$AGENT_ENV_HOME/events/webhooks.json` kept `secretDigest`: the raw hex HMAC key used by
`WebhookService.deliverOnce` (`console/agent-env-mcp-server/src/store/webhooks.ts`,
`keyFromDigest(sub.secretDigest)`). Anyone with such an archive could sign
requests to the subscription URLs with the server's `webhook-signature`
header. This contradicted `console/docs/state.md` ("no secrets" without
`--with-secrets`).

## Fix

### Export sanitization — `console/agent-env-mcp-server/src/store/state-archive.ts`

For `withSecrets: false`, `exportState` runs `sanitizeWebhooksContent` on
`$AGENT_ENV_HOME/events/webhooks.json`:

- every top-level field of every subscription whose name matches
  `secret|digest|password|passwd|token|api[_-]?key|private[_-]?key|^key$`
  (case-insensitive) is removed — this covers `secretDigest`, `secret`,
  `secretHash`, `secretPrefix`, `token`, `password`, `key` and other
  `secret*`/`*Digest` fields;
- the rest of the subscription is kept: `id`, `ownerId`, `operator`, `name`,
  `url`, `arguments`, `cursor`, `createdAt`, `expiresAt`, `lastAttemptAt`,
  `lastDeliveredAt`, `lastStatus`, `lastError`; the file keeps its
  `schemaVersion`/`version` and other top-level keys;
- when nothing is removed, the file content stays byte-identical;
- malformed JSON falls back to blanking values of secret-like keys so a
  secret value is not copied verbatim;
- the export result gains a warning:
  `events/webhooks.json: removed N secret field(s) from the archive; ...`;
- the archive format, checksums, `withSecrets`, `excluded`,
  `excludedDirs`, `fileList` and `state verify` behavior are unchanged.
  `$AGENT_ENV_HOME/events/webhooks.json` is still in `fileList` and not in `excluded`.

With `--with-secrets: true`, `$AGENT_ENV_HOME/events/webhooks.json` is exported unchanged,
including `secretDigest`; `secrets.json` and `secrets.json.key` are included
and the warning field stays in the archive.

### After import — `console/agent-env-mcp-server/src/store/webhooks.ts`

An imported no-secrets archive has subscriptions without `secretDigest`.
`WebhookService` now:

- reads a subscription with a missing or `null` `secretDigest` and
  normalizes it to `secretDigest: null` (previously `readFile` filtered such
  entries out, which would silently drop the restored configuration);
- reports `status: 'needs_secret'` in `publicView` /
  `events/subscriptions` while the subscription is not expired and has no
  digest;
- skips such subscriptions in `tick()` / `processSubscription()` and throws
  a clear `WebhookError` in `replay()` and `deliverOnce()`
  (`Webhook subscription "..." has no signing secret; create a new
  subscription with events/subscribe.`) — no unsigned delivery is sent;
- keeps pruning (expired or deleted owner token), unsubscribe, limits and
  owner checks as before.

To make the subscription deliver again after a no-secrets import, create a
new subscription with `events/subscribe` (it returns a new `whsec_` secret)
and remove the old one with `events/unsubscribe`. With `--with-secrets` the
old `secretDigest` is in the archive, so the subscription stays `active`.
This is documented in `console/docs/state.md`.

### Audit of the whole export and `events/`

Checked every store under `console/agent-env-mcp-server/src/store/` and the
fields named `secret*`, `*Digest`, `token`, `password`, `key`:

| File / field | What it is | Action |
| --- | --- | --- |
| `$AGENT_ENV_HOME/events/webhooks.json` → `secretDigest` (and other top-level secret fields on subscriptions) | raw hex HMAC signing key | **removed** without `--with-secrets` (R183); kept with the flag |
| `$AGENT_ENV_HOME/events/events.json`, `$AGENT_ENV_HOME/events/events.jsonl` | event history; `sanitizeEventData` already drops `secret`/`token` keys from event data | exported unchanged |
| `$AGENT_ENV_HOME/events/webhook-deliveries.json` | delivery metadata (ids, outcome, HTTP status, error text); no signing key or raw secret | exported unchanged |
| `secrets.json`, `secrets.json.key`, `*.secret-key` | encrypted secret store and its key file | excluded without `--with-secrets` (as before; test still asserts this) |
| `tokens.json` | token records; raw `aenv_` tokens removed, only prefixes and hashes kept (existing behavior) | unchanged |
| `automations.json` → `webhooks[].secretHash`, `secretPrefix` | SHA-256 hash of an inbound webhook trigger secret, compared with the hash of the presented secret; one-way, not usable to sign a delivery | left as is; noted here |
| `oauth-clients.json` → `client_secret_hash` | SHA-256 hash of an OAuth client secret; verified by hashing the presented secret | left as is; not a usable signing key |
| `oauth-state.json` | refresh tokens are keyed by SHA-256 hashes; sessions carry label/role/expiresAt; access tokens live (hashed) in `tokens.json`; `accessTokenOwners` has client id and expiry | no raw secret found |
| `audit-bundle`, `snapshots`, `task-jobs` `*Digest` | integrity/checksums over content, not signing keys | left as is |
| `mcp-bridge.json`, `inference-providers.json` → `secretName` | name of a secret in the encrypted store, not the value | left as is |

`redactRawTokens` still replaces raw `aenv_` strings with `sha256:<hash>` in
every exported file.

## Tests

`console/tests/state.test.ts` (block 11b, R183): a home with a real-format
`$AGENT_ENV_HOME/events/webhooks.json` subscription holding `secretDigest`, `secret`, `token`,
`password` and `key`, plus `secrets.json`/`secrets.json.key`:

- export without `--with-secrets`: `$AGENT_ENV_HOME/events/webhooks.json` is in `fileList`
  and not in `excluded`; `secrets.json` and `secrets.json.key` are excluded;
  the archive text and parsed subscription contain none of the secret values
  and no secret keys; `id`, `ownerId`, `name`, `url`, `arguments`, `cursor`,
  `createdAt`, `expiresAt` stay; the warning is present; `state verify` passes;
- `state import` into an empty home works, the imported file has no
  `secretDigest`, keeps the submission settings, `inspectAgentHome` reports
  no refused file;
- `WebhookService` on the imported home lists the subscription with
  `status: 'needs_secret'` and `replay()` rejects with `has no signing
  secret` (no delivery is attempted);
- export with `--with-secrets`: `secretDigest` is preserved and
  `secrets.json`/`secrets.json.key` are in the archive.

The existing state tests (tokens redaction, corrupt checksums, non-empty
import refusal, backup manifest, atomic import, schema migration) are
unchanged and pass.

## Docs

- `console/docs/state.md`: export bullet about stripping webhook secret
  fields (and the warning), import behavior and how to restore delivery
  (`events/subscribe` + `events/unsubscribe`, or `--with-secrets`/local
  backup).
- `console/CHANGELOG.md`: entry under 0.1.72.
- `console/docs/research/round20-2026-12.md`: L4 marked done (table and
  section status).

## Local gates (2026-12-18)

| Gate | Result |
| --- | --- |
| `npm run lint` (console) | exit 0 |
| `npm run build` (console) | exit 0 |
| `npm run i18n:gate` (console) | exit 0 |
| `npm test` (console, full, 88 suites) | exit 0 |
| `npm run security:scan` (console) | exit 0, `high=0` |
| `npm test` (`agent-env-mcp-server/`) | exit 0 |
| `npm run check:facts` (repo root) | exit 0 (`0.1.72`, 387 tools, 52 groups, 88 suites) |
| `npm run verify:docs` (`agent-env-mcp-server/`) | exit 0 |
| `npx tsx tests/state.test.ts` | exit 0 (`state.test.ts: all checks passed`) |

Version stays 0.1.72, 387 tools in 52 groups, 88 suites, no new dependency.
