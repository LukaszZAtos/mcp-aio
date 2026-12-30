# MCP-AIO — All-in-One Workspace, Tooling & Agent Evolution Platform

> **Start with the gateway profile.** New host configurations use `--profile gateway`: 4 meta-tools plus `submit_feedback` instead of the full catalogue, the same accuracy on the 48-query discovery evaluation at about 53x fewer tokens, and about 20x fewer tokens on full multi-step tasks. Start with `gateway`; widen to `--profile coding` (the 40-tool coding profile) for file, test and sandbox work, and to `--profile full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves. See [docs/tool-discovery.md](docs/tool-discovery.md).
>
> **Every tool the host lists is paid for before the first question.** Use `gateway` for hosts with a small context budget or routed discovery, `minimal` or `coding` for daily coding work, `orchestrator` for multi-step work, `research` and `ops` for their jobs, and `full` only when a host really needs everything. `gateway` needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool. Measured `tools/list` costs (2026-12-23): 5 entries / 2,270 est. tokens for `gateway`, 22 / 11,241 for `minimal`, 40 / 18,598 for `coding`, 62 / 34,179 for `orchestrator`, 181 / 78,535 for `research`, 229 / 99,029 for `ops`, 397 / 174,910 for `full`; see [docs/profile-token-cost.md](docs/profile-token-cost.md) and reproduce with `npx tsx scripts/profile-token-cost.mts --profile gateway` (`--write` for all profiles).

Agent skill: `.agents/skills/mcp-aio/SKILL.md` (mirrored at `.claude/skills/mcp-aio/SKILL.md`) teaches an agent to connect with zero config, discover tools with `tool_search`, use profiles, read `_untrustedContent`, retry safely and keep memory, skills and handovers across sessions. Hosts that scan project skill folders load it on launch; the server publishes the same bytes as `skill://mcp-aio/mcp-aio/SKILL.md` through Skills over MCP, and the server build copies it into `dist-server/skills/mcp-aio/SKILL.md` for the Docker image. See [docs/agent-skill.md](docs/agent-skill.md).

State quarantine and enforced agent limits (R155, L1/L2): a corrupt whole-file store (`tokens.json`, `agents.json`, `sources.json`, `sandboxes.json`, `dojo-schedules.json`, `runs.json`) is copied next to the original as `<name>.corrupt-<timestamp>` (mode `0600`), recorded in the shared quarantine registry (`env_overview.corrupt`, log line without content/secrets), and every read/write returns a readable error instead of an empty store, so the next save never overwrites the damaged file; a missing file keeps the first-start behaviour and `state export` skips `.quarantine/` and `*.corrupt-*`. Agent Control Center limits `maxCostUsd` and `maxTasksPerDay` are enforced on `tools/call` for tokens with `agentId` (session/agent via `/mcp`): daily counters use the existing cost ledger and runs with a reset at 00:00 UTC, `used >= limit` blocks the call before read-only/authorization/paid preflight with an R114-style `AGENT_LIMIT_EXCEEDED` envelope (`reason`, `next_step`, `agentLimit`, no other agent's amounts or raw tokens), `agent_inbox`/`agent_command_ack`/`agent_command_result` stay open, operator tokens without `agentId` are unchanged, and `limitStatus` is shown in the API and the Agent Control Center view in six languages. Every denial is written to traces (`meta.agentLimit`) and an `agents_updated` SSE event; docs in [docs/state.md](docs/state.md) and [docs/operator-runbook.md](docs/operator-runbook.md) section 21, proof in `console/docs/proof/r155-state-quarantine-agent-limits.md`. Version stays 0.1.72, 399 tools in 53 groups, 88 suites, no new dependency.

Signed server manifest (R138, L7): optional and off by default (`AGENT_ENV_SERVER_MANIFEST_SIGNING=1` enables it). When enabled, `/server-card` and `/.well-known/mcp-server` carry the same Ed25519 signature fields (`manifestFormat: "mcp-aio.server-manifest.v1"`, `toolsDigest`, `signature`, `keyId`, `algorithm`, `publicKeyPem`, `publicKeyFingerprint`) over the canonical JSON payload of the existing full-profile `toolsDigest`, canonical server name and version. The key is the existing encrypted snapshot/audit key; only the public key is published, and private key material never reaches the repo, responses or logs. Without the flag the documents are byte-for-byte as before (no signature fields, no `toolsDigest`). A client-side “strict” mode — pin the trusted key out of band, reject a manifest without a valid signature, and ask for consent again when `toolsDigest` changes — is documented for agents/clients, not enforced by the server and not an MCP requirement. No tool is added (399 tools in 53 groups); ranking and version 0.1.72 are unchanged. See [docs/server-card.md](docs/server-card.md).

Cache hints on `resources/read` and `serverInfo` in tool results (R128, L3): in the 2026-07-28 era `resources/read` returns `ttlMs` and `cacheScope` per source — static public `manual`/`playbooks` get `{ ttlMs: 30000, cacheScope: "public" }` (the manual test compares the body with the static `MANUAL` constant, so no user data is cached), `profiles` is 30 s `private`, and all dynamic or caller-scoped resources (memory, skills, RAG, workflows, providers, prompts, tasks, handovers, orchestrator, policies, goals, resume and artifact board/slice/content) get `{ ttlMs: 0, cacheScope: "private" }`. Modern tool results carry `_meta["io.modelcontextprotocol/serverInfo"]` with `name`/`version` from `server-identity.ts`, merged with R114 `authorizationDenial` and R63 `next_likely`; legacy results have neither hints nor `serverInfo`; `input_required` and MRTR retries carry no cache hints or `next_likely`. No tool, env variable or ranking change (399 tools in 53 groups). See [docs/operator-runbook.md](docs/operator-runbook.md) section 30.

Skills over MCP (R83, SEP-2640): `server/discover` advertises `io.modelcontextprotocol/skills`; `skills/list` and `skills/get` publish the repository MCP AIO skill, the six repository playbooks and promoted skills only, with `sha256:` manifests and `skill://mcp-aio/...` files read by `resources/read`. Candidate, demoted, rejected and secret-bearing skills are excluded. No new tool is added to `tools/list` (399 tools in 53 groups; gateway five tools). See [docs/skills-over-mcp.md](docs/skills-over-mcp.md).

Client-side MCP features (R159, L7): legacy sessions read client roots (`roots/list`, refreshed on `notifications/roots/list_changed`) as an additional allowlist next to `AGENT_ENV_WORKSPACE_DIR`; stable resources (`agentenv://setup`, playbooks, profiles, `ui://*`) are not subscribable while changing resources (`resources/subscribe` / `resources/unsubscribe`) send `notifications/resources/updated` on the 2025 era and use `subscriptions/listen` on 2026-07-28; `ai_complete` can fall back to client `sampling/createMessage` only with `AGENT_ENV_SAMPLING_ENABLED=1`, redacted, without tools, bounded and with the client's own consent. No tool is added (399 tools in 53 groups). See [docs/client-compatibility.md](docs/client-compatibility.md#client-side-mcp-features-r159-l7).

Large results (R86): results over the inline byte limit are never cut silently. The runtime stores the complete, redacted result under `$AGENT_ENV_HOME/artifacts` and returns a summary with `omittedBytes`, `complete: false` and a `resource_link` readable by `resources/read` on `agentenv://artifacts/<id>/content`; `?largeResults=complete` returns the full result inline. Artifacts have TTL, size/store caps, secret redaction and owner-only access. No tool is added or changed in `tools/list` (399 tools in 53 groups; gateway five entries, 2,533 measured tokens). See [docs/large-results.md](docs/large-results.md).

Paid tool preflight (R116, L5): an optional contract for paid tools with no wallet, no payment key and no automatic payment in the server. When `AGENT_ENV_PAID_TOOLS_ENABLED=1`, a catalog (`AGENT_ENV_PAID_TOOLS_FILE`) adds `_meta.paid` (maximum price, currency, validity period) to the tool in `tools/list` without adding a tool. A call above `AGENT_ENV_PAID_MAX_AMOUNT`, in another currency, with an expired price or above a matching budget envelope hard stop is refused before the handler runs, so no network request is sent (`PAID_LIMIT_EXCEEDED`, `PAID_CURRENCY_MISMATCH`, `PAID_PRICE_EXPIRED`, `PAID_BUDGET_EXCEEDED`). A provider 402/MPP/x402 response becomes an explicit MCP error `PAYMENT_REQUIRED` with the challenge terms and `autoPay: false`; it is never paid automatically and does not charge the budget, while a successful paid call is charged. A call needs a one-time operator consent bound to tool, amount, currency, parameter fingerprint and hashed caller, with a TTL (`--paid-consent grant`, default TTL 600000 ms), so token A cannot use token B's consent. Every attempt appends a receipt (tool, amount, currency, consent, result, `budgetCharged`) to `$AGENT_ENV_HOME/paid/receipts.jsonl` and trace `meta.paid.receipt`, without arguments, raw tokens, keys or header data. The switch is off by default, so existing tools are unchanged. R150 (L4) adds URL-mode elicitation: when a modern client declares `capabilities.elicitation.url` and the provider 402/MPP/x402 challenge carries a safe checkout or authorization URL, the answer is `input_required` with `mode: "url"` and a signed `requestState`, keeping the `PAYMENT_REQUIRED` payload in `structuredContent` with `autoPay: false`; the server never fetches the URL. Only HTTPS URLs without userinfo or token/secret query/fragment parameters pass, an optional `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` host allowlist restricts providers (empty allows any HTTPS host), and unsafe URLs fall back with a clear reason. Form-only, no-elicitation (Hermes) and legacy clients keep `PAYMENT_REQUIRED` with a textual `next_step`; a call after the user returns runs the normal preflight and never pays automatically. Version stays 0.1.72. See [docs/paid-tools.md](docs/paid-tools.md) and [docs/operator-runbook.md](docs/operator-runbook.md) section 49.

Untrusted content boundary (R110, phase 2 R120): one helper in `agent-env-mcp-server/src/lib/untrusted.ts` sanitises and marks external data for tool results, `resources/read` (memory, RAG, artifacts, binary `blob:` resources and other non-repository resources) and unreviewed feedback, with the same `[UNTRUSTED_CONTENT source=...]` / `_untrustedContent` marker and SHA-256 hash; repository manual, playbooks and promoted `skill://mcp-aio/...` skills stay unchanged. R120 adds binary `blob` handling (base64 or data URL bytes stay exact, marker in `_meta`, resource names/descriptions cleaned), optional HMAC-SHA256 provenance in `_meta.provenance` of untrusted results/resources and trusted resources with a local key in `$AGENT_ENV_HOME/untrusted-provenance.key` (on by default, `AGENT_ENV_UNTRUSTED_PROVENANCE=0` disables it; marker keeps the R110 shape), and a wider corpus with PL/DE/ES/FR/UK phrases, split words, base64 and JSON-in-JSON plus semantic checks. Artifacts are marked on tools and resources; feedback adds `reviewStatus` (`new`/`reviewed`/`quarantined`) and `suspicious` fields plus `POST /api/feedback/:id/review`. Version stays 0.1.72; no tool added (399 tools in 53 groups). See [docs/untrusted-content.md](docs/untrusted-content.md).

Events (R89 poll, R92 push, R94 webhook, R97 log/replay/list_changed, R100 summary/CLI): the `io.modelcontextprotocol/events` extension exposes `events/list` (event types and schemas), `events/poll` (lightweight occurrences with cursor, `since`, filters and pagination), `events/stream` (SSE/stdio push with `notifications/events/active`, `event`, `heartbeat`, `list_changed` and `end`, resume from cursor or `Last-Event-ID`, heartbeat, TTL, per-token stream limit and cleanup on disconnect) and opt-in `events/subscribe`/`events/unsubscribe`/`events/subscriptions`/`events/deliveries`/`events/replay` (webhook delivery with a one-time secret, Standard Webhooks HMAC-SHA256 signature, retries with backoff, TTL, per-token limits, HTTPS-only, DNS/SSRF checks before every attempt, no redirects, endpoint verification, a light delivery log with per-filter `summary` and rate-limited replay with a new webhook-id, plus the local `events deliveries` CLI with `--outcome`/`--subscriptionId` filters) from real sources: feedback, finished tasks, R86 artifacts, watched workspace files and promoted skills. The durable buffer has a 24 h TTL, 500 entries and per-token isolation; webhook is off by default behind `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`. No tool is added (399 tools in 53 groups; gateway five entries, 2,533 measured tokens). See [docs/events.md](docs/events.md).

Tools/call rate limiting (R125, L2): the MCP server limits `tools/call` with an in-process token bucket per token and per `(token, tool)`. It is enabled by default (`AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED=1`, burst 600, 1200 calls/minute per token, 300 calls/minute per tool; configurable with `AGENT_ENV_TOOLS_RATE_LIMIT_BURST`, `AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE` and `AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE`). A refused call returns HTTP 429 with `Retry-After` in seconds and the R114 denial envelope (`code: "RATE_LIMITED"`, `reason: "rate_limited"`, `retryAfterMs`, `retryAfterSeconds`) in `structuredContent` and `_meta`, before read-only, authorization and paid preflight, so no handler runs and no paid budget is spent. Buckets expire after 10 idle minutes, the map is capped at 10,000 entries, and the audit trace records tool, token id or hash, and result without secrets. `tools/list`, `resources/read`, OAuth, feedback and event limits are unchanged. Tests are in `tests/execution-security.test.ts` and `tests/token-budget.test.ts`; see [docs/operator-runbook.md](docs/operator-runbook.md) section 47. Version stays 0.1.72; no tool added (399 tools in 53 groups).

Transport hardening (R124, SEP-3609): `/mcp` validates the `Host` header before `Origin`, authentication and dispatch. Missing, empty or duplicate `Host` gets `421` with `code: "HOST_REQUIRED"`; a host outside the allowlist (foreign, spoofed, DNS rebinding) gets `421` with `code: "HOST_NOT_ALLOWED"` and a message that does not list allowed hosts or internal addresses. Allowed hosts are loopback (`localhost`, `127.0.0.1`, `[::1]`), hosts from `AGENT_ENV_PUBLIC_URL`, `APP_URL`, the configured deployment URL and `AGENT_ENV_MCP_ALLOWED_ORIGINS`, plus the comma-separated `AGENT_ENV_HTTP_ALLOWED_HOSTS`; `X-Forwarded-Host` is ignored. `POST /mcp` with a body that is not `application/json` (parameters such as `; charset=utf-8` are allowed) gets `415` with a JSON problem body and `code: "UNSUPPORTED_MEDIA_TYPE"`; empty `POST`, `GET` and `DELETE` keep their existing responses. Existing `Origin` validation is unchanged. Tests are in section 1b of `tests/transport-conformance.test.ts` and `tests/host-smoke.test.ts`; see [docs/operator-runbook.md](docs/operator-runbook.md) section 29. Version stays 0.1.72; no tool added (399 tools in 53 groups).

Host smoke (R93, R96, R103): `tests/host-smoke.test.ts` starts the server on a loopback port with an isolated `AGENT_ENV_HOME` and temporary tokens, then drives the official SDK client (`@modelcontextprotocol/client`, Streamable HTTP) through `initialize`, `server/discover`, the Skills methods, `events/list` with pagination and type filters, `events/poll`, the R92 `events/stream` push stream (active frame, live event, heartbeat, TTL end, resume from cursor and `Last-Event-ID`, stream-limit release after disconnect), token isolation for artifacts and events, all real event sources (`file.changed`, `artifact.deleted`, `task.finished`, `skill.promoted`), the R94/R97 webhook path with a local HTTP receiver (one-time `whsec_` secret, Standard Webhooks signature, `events/deliveries`, `events/replay`, owner-only `list_changed`, `events/unsubscribe`, and the disabled `-32000` state), an R86 large result with `resource_link` and `resources/read`, a small inline result, the public discovery documents (status, media type, ETag/304, 406 on a bad `Accept`) and a no-token 401 without a leak. It runs in about 5–6 seconds as part of `npm test`; in CI it runs in one of the four `Operator console suites` jobs (`scripts/test-plan.mjs`). See [docs/host-smoke.md](docs/host-smoke.md).

OAuth Client Credentials (R136; headless Copilot CLI installer and host cards R146; metadata and extension R185): `grant_type=client_credentials` is off by default behind `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=0`; with `1`, metadata adds `client_credentials`, `client_secret_basic`/`client_secret_post`/`private_key_jwt` auth methods and `token_endpoint_auth_signing_alg_values_supported: ["ES256", "RS256"]`, and `server/discover` plus the Server Card advertise `io.modelcontextprotocol/oauth-client-credentials: {}` (all absent when off). Kiro CLI 3.10.1+ reads these entries; steps are in `docs/hosts/kiro.md`. MCP Inspector 2.19.0/2.20.0 does not support the `client_credentials` grant (it has DPoP and EMA/`private_key_jwt`; see `docs/hosts/inspector.md`). For headless Copilot CLI (`setup --host copilot-cli --auth client-credentials --oauth-client-id <id> --oauth-scopes "mcp:call"`, Copilot CLI 1.0.124+ for `oauthScopes`), the host config carries only `oauthGrantType: "client_credentials"`, `oauthPublicClient: false`, `oauthScopes` and the public `oauthClientId`; the client secret stays in the Copilot CLI keychain (or the server keeps only `client_secret_hash`), never in the host file, argument or log. `setup` rejects `--oauth-client-secret`, `--token`, `--header` and similar secret arguments. See [docs/hosts/copilot-cli.md](docs/hosts/copilot-cli.md#headless-oauth-client_credentials-ci-and-machines). Machine clients are entries in `oauth-clients.json` with `client_id`, optional `client_name`, `token_endpoint_auth_method`, `client_secret_hash` (SHA-256 hex only) or `jwks`, optional `scopes` (default `["mcp:call"]`; `admin` only when listed explicitly), `enabled` and optional `resource`. Secret auth compares the hash in constant time; `private_key_jwt` verifies ES256/RS256 assertions with `iss`/`sub`=`client_id`, `aud`=issuer, `exp` and single-use `jti` stored under the shared `oauth-state.json` lock. No user consent is needed: `resource` must match `<base>/mcp`, `scope` can only narrow the entry scopes, bad secrets/keys and disabled or unknown clients return 401 `invalid_client`. Tokens are ordinary `TokenStore` records (`client_credentials:<client_id>` label) with `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` and no refresh token, revocable through `/oauth/revoke` or the console; every attempt is audited as `oauth_client_credentials` with a 16-char client id hash and no secrets or tokens. Covered in `console/tests/oauth-discovery.test.ts` (including two replicas). See [docs/operator-runbook.md](docs/operator-runbook.md) section 38. Version stays 0.1.72.

OAuth token lifecycle (R131): `authorization_code` tokens get an explicit TTL from `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` (default 3600 s), returned as `expires_in` and rejected after expiry; operator tokens are unchanged. `grant_type=refresh_token` is opt-in with `AGENT_ENV_OAUTH_REFRESH_ENABLED=0` by default; when enabled, metadata advertises `refresh_token`, exchange rotates the refresh token, binds it to `client_id`, `resource` and a subset of scopes, stores only `sha256(refresh_token)` in `oauth-state.json` under a family record (TTL `AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS`, default 30 days), and replay of an old token revokes the whole family. RFC 7009 `POST /oauth/revoke` (`client_id` + `token`) is always 200 for unknown/mismatched tokens, `revocation_endpoint` is in metadata, and TokenStore revocation or console logout also revokes linked refresh families without leaking tokens in errors or audit. Both flows use the existing file lock, so two replicas on one `AGENT_ENV_HOME` share rotation and replay detection. Covered in `console/tests/oauth-discovery.test.ts`. See [docs/operator-runbook.md](docs/operator-runbook.md) section 38. Version stays 0.1.72.

OAuth 2.1 with CIMD (R108): the console authorization server accepts Client ID Metadata Documents alongside RFC 7591 DCR. A `client_id` that is an HTTPS URL with a document path is fetched as a JSON metadata document (HTTPS only, no redirects, DNS pinned after private/loopback/link-local/metadata checks, timeout, 5 KiB limit), validated (`client_id` must match the URL, `client_name`, safe `redirect_uris`, only `authorization_code`/`code` and `token_endpoint_auth_method: none`, no `client_secret`), cached in memory (5 min TTL, 100 entries LRU) and shown on the same operator consent page; errors are generic `invalid_client`/`invalid_request` OAuth JSON without fetch details. Discovery advertises `client_id_metadata_document_supported: true` next to `registration_endpoint`. `AGENT_ENV_OAUTH_CIMD_ENABLED=0` is the kill switch (CIMD off, DCR stays). The full flow, bad metadata, SSRF/redirect/size/timeout guards, cache/TTL, kill switch and DCR fallback are covered in `console/tests/oauth-discovery.test.ts`. See [docs/operator-runbook.md](docs/operator-runbook.md) section 38. Version stays 0.1.72.

Structured authorization denials and out-of-band approvals (R114): every authorization refusal keeps its legacy code and text, and adds one stable envelope in `structuredContent` and `_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]` with `code`, `reason`, `requestable`, `retryable`, `approvable`, `requiredScopes`, `requestId`/`approvalId`, `paramsDigest` and safe `remediation` (no arguments, results, tokens, secrets or local paths). Separate codes cover missing/invalid token, missing scope, scope elevation, read-only mode, missing/expired/revoked/mismatched consent, rejected approval, policy deny and policy approval. With `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1` a requestable consent refusal returns `APPROVAL_PENDING` with an `oob_...` id instead of refusing or using MRTR; an operator approves or rejects it with the existing consent CLI (`--consent approve|reject --id oob_...`) or the console API (`GET /api/consents/oob`, `POST /api/consents/oob/:id/decide`), and a retry with the same id in `_meta["io.github.LukaszZAtos/agent-env/approvalId"]` (or header `X-MCP-Approval-Id`) runs once. The id is bound to action, tool, arguments, profile and token, expires after `AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS`, and cannot be reused; the switch is off by default so MRTR and old codes stay unchanged. See [docs/operator-runbook.md](docs/operator-runbook.md) section 32.
Enterprise-Managed Authorization / ID-JAG (R115): off by default (`AGENT_ENV_OAUTH_IDJAG_ENABLED=0`). When enabled, `POST /token` accepts an ID-JAG from a configured trusted issuer via RFC 8693 `grant_type=urn:ietf:params:oauth:grant-type:token-exchange` with `subject_token` and `subject_token_type=urn:ietf:params:oauth:token-type:id-jag`, and the Enterprise-Managed Authorization profile's `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` with `assertion`. The server validates `iss` against `AGENT_ENV_OAUTH_IDJAG_ISSUERS`, `aud` against `AGENT_ENV_OAUTH_IDJAG_AUDIENCE` (default: resource issuer), `exp`/`nbf`/`iat` with `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS`, required `jti`/`sub`, an asymmetric signature only (`RS256`/`ES256`, never `none`/`HS*`) against the issuer JWKS fetched with the same HTTPS-only, no-redirect, DNS-pinned, private/link-local/metadata-blocked, timeout/size/cache guards as CIMD. A repeated `jti` is refused under the shared OAuth state lock; ID-JAG scope claims map only to existing `mcp:call`, `mcp:write` and console scopes (`console:*`/`console:<scope>` supported, `admin` refused), unknown scopes are rejected, and the issued token is never wider than the requested `scope`. Tokens are ordinary `TokenStore` records with TTL capped by the JWT `exp` and `AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS` (default 3600), listed and revocable in the console; every exchange writes an `oauth_idjag` trace event with `iss`, `sub`, a short `jti` hash, scopes and result, never the token, signature or secrets. Discovery adds the two grant types and `authorization_grant_profiles_supported: ["urn:ietf:params:oauth:grant-profile:id-jag"]` only while enabled; disabled grants stay `unsupported_grant_type`. The full flow, claim/signature/algorithm/replay/scope errors, SSRF JWKS guards, cache/TTL, token list/revocation, audit and parallel DCR/CIMD are covered in `console/tests/oauth-discovery.test.ts`; see [docs/operator-runbook.md](docs/operator-runbook.md) section 38 and [docs/hosts/README.md](docs/hosts/README.md). Version stays 0.1.72; no new tool in `tools/list`.

DPoP for every OAuth grant (R122, R145): optional RFC 9449 key binding, off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`). When enabled, `POST /token` for `authorization_code`, `refresh_token`, `client_credentials` and ID-JAG accepts a `DPoP` proof JWT (`typ: dpop+jwt`; only ES256/RS256/PS256/EdDSA, never `none`/HS*) and binds the issued token to the RFC 7638 `jkt` thumbprint of the proof's public `jwk` (`cnf.jkt`), returning `token_type: "DPoP"`; without a proof it stays Bearer unless `AGENT_ENV_OAUTH_DPOP_REQUIRED=1`. Proofs need a valid signature, `htm`, `htu` without query/fragment, a fresh `iat` and a single-use `jti` in the shared replay store, so replay is also rejected across replicas; failures return 400 `invalid_dpop_proof` with a safe description. A refresh token bound to `jkt` keeps the binding on rotation and rejects a missing proof, a different key or a replayed `jti`; a bound non-admin token must send a fresh proof with `ath` (base64url SHA-256 of the token), `htm` and `htu` on `/mcp` and console API requests, otherwise it gets 401 with `WWW-Authenticate: DPoP` and `invalid_dpop_proof` (missing proof or `ath`) or `invalid_token` (foreign key). Earlier Bearer tokens (DCR, CIMD, admin, ID-JAG without DPoP) are unchanged, revocation works as before, and every DPoP validation writes an `oauth_dpop` trace event with a short `jkt` hash, result and reason without tokens, proofs or secrets. Discovery adds `dpop_signing_alg_values_supported` only while enabled. RFC 9207 `iss`: metadata advertises `authorization_response_iss_parameter_supported: true` and verified authorization redirects (success, `access_denied`, OAuth errors) carry `iss` equal to the issuer; an unverified `redirect_uri` stays on an error page without `iss`. See [docs/operator-runbook.md](docs/operator-runbook.md) section 38 and [docs/hosts/README.md](docs/hosts/README.md). Version stays 0.1.72; no new tool in `tools/list` (399 tools in 53 groups).

Caller-scoped usage learning (R127): `AGENT_ENV_USAGE_LEARNING_SCOPE=caller` stores ranking, pins and `next_likely` transitions per `sha256(tokenId)` in `usage-learning-callers.json` (raw tokens are never written); below 5 calls of a tool a caller falls back to the global ranking, each space pins at most 5 entries, keeps the 30-day TTL and 256 KB cap, and the least recently used space is evicted beyond `AGENT_ENV_USAGE_LEARNING_MAX_CALLERS`. The default `global` and the 4-entry gateway `tools/list` are unchanged. See [docs/usage-learning.md](docs/usage-learning.md).

Local usage learning (R54, R63, R69, R72) counts calls and `tool_search` outcomes in `AGENT_ENV_HOME`, adds a small decaying ranking bonus and pins up to 5 most-used tools in the gateway profile, learns `previous tool -> next tool` pairs and attaches a short `next_likely` hint to successful JSON results, keeps pairs, boundary state and hint counters across process restarts, counts failed calls (unknown tool, validation, missing field, wrong type) by tool and kind, and adds up to 2 close tool names or one `Try: field: type.` correction sentence to errors. It reports where tokens are wasted, the top transitions with process vs persisted source counts, estimated saved steps and failure counters through the read-only `usage_learning_report` tool and `GET /api/usage-learning`; see [docs/usage-learning.md](docs/usage-learning.md).

**MCP-AIO** is a unified execution environment, **Model Context Protocol (MCP)** server, and Operator Console for running, profiling, debugging, orchestrating, and evolving AI agents.

The platform connects three access paths on a single shared, atomic disk store (`.agent-env`):
1. **Local `stdio` MCP transport** — for CLI and IDE hosts (Claude Code, Cursor, Windsurf, Cline, Zed).
2. **Remote `Streamable HTTP /mcp` transport** — for external orchestrators and MCP bridges authenticated with scoped Bearer tokens (`scopes`).
3. **Built-in Multi-Agent Engine & Operator Web Console (React + SSE)** — Dojo AI Playground, Live Agent Collaboration, Agent Interaction Log, Dojo Task Scheduler, Project Orchestrator with Global Resource Governor & D3 Dependency Graph, Batch Runner DAG, Timeline Debugger & Dojo Replay, D3 Performance Heatmap, Ed25519 Signed Auto-Snapshots, Agent Profiler with Cost Estimator, and Approval Gate with What-If Policy Simulator.

---

## Table of Contents

1. [System Architecture](#1-system-architecture)
2. [Platform Modules (50 Console Views)](#2-platform-modules-50-console-views)
3. [MCP Tool Catalog (399 Tools Across 53 Groups)](#3-mcp-tool-catalog-399-tools-across-53-groups)
4. [Multi-Provider AI Inference Router](#4-multi-provider-ai-inference-router)
5. [Security Model & AI-Execution Separation](#5-security-model--ai-execution-separation)
6. [Quick Start & Installation](#6-quick-start--installation)
7. [MCP Client Configuration (`stdio` & `Streamable HTTP`)](#7-mcp-client-configuration-stdio--streamable-http)
8. [Environment Variables](#8-environment-variables)
9. [REST API & SSE Streaming Overview](#9-rest-api--sse-streaming-overview)
10. [Repository Directory Structure](#10-repository-directory-structure)
11. [Automated Tests & Verification](#11-automated-tests--verification)
12. [Agent Playbooks](#12-agent-playbooks)

---

## 1. System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                       MCP-AIO Clients & Operators                            │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────────┐  │
│  │ Operator Web UI      │  │ Remote HTTP Clients  │  │ Local MCP Hosts    │  │
│  │ REST /api/* + SSE    │  │ POST/GET /mcp        │  │ CLI stdio MCP      │  │
│  └──────────┬───────────┘  └──────────┬───────────┘  └─────────┬──────────┘  │
└─────────────┼─────────────────────────┼────────────────────────┼─────────────┘
              │                         │                        │
              ▼                         ▼                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                 Server & Orchestration Layer (Node.js / TS)                  │
│  • Express API + Redaction Filter + Auth Scopes (admin / agent)              │
│  • AgentRunnerManager (Dojo) + BatchRunnerManager (parallel DAG waves)       │
│  • CollaborationRunnerManager (shared Alpha + Beta) + InteractionLogStore    │
│  • Project Orchestrator + Global Resource Governor + DojoTaskScheduler       │
│  • Independent Policy Gate (allow / require_approval / deny + SHA-256 hash)  │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│               Shared `.agent-env` Disk Store (File Locks)                    │
│  memory/ · skills/ (v1..vN) · traces/ (JSONL) · graph.json · embeddings.json │
│  policies.json · approvals.json · runs.json · batches.json · collaborations  │
│  interaction-logs.json · dojo-schedules.json · orchestrator.json             │
│  secrets.json (AES-256-GCM) · tokens.json (SHA-256) · databases/*.sqlite     │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Core Architectural Principles
- **Single source of truth on disk** — writes use atomic temp-file renames guarded by advisory file locks (`withLock`), allowing `stdio` MCP servers and the Express HTTP server to share `.agent-env` safely.
- **Server-authoritative process lifecycles** — long-running operations (Dojo runs, Batch DAG waves, Dual-Agent Collaborations, scheduled background jobs) enforce explicit state machines (`queued`, `running`, `awaiting_approval`, `cancelling`, `succeeded`, `failed`, `cancelled`, `timed_out`) and stream state transitions over SSE (`/api/events`).
- **No simulated integrations** — Docker container tooling (`app_*`), Chromium CDP browser automation (`browser_*`), and AI provider connections report real host availability and verifiable connection errors instead of fabricated output.

---

## 2. Platform Modules (50 Console Views)

The console sidebar has 50 views. This list keeps the 27 core modules described in the original guide.

1. **Overview (`OverviewView`)** — real-time environment inventory, active runs, pending approval requests, open tasks, and ready-to-copy MCP client snippets.
2. **Dojo Playground & Runner (`DojoRunsView`)** — single-agent execution with pinned skill versions (`v1`, `v2`…), selectable MCP tool groups, step/token budgets, idempotency protection (`idempotencyKey`), Ed25519 auto-snapshot banner, and direct MCP Tool Tester.
3. **Project Orchestrator, Global Resource Governor & Dependency Graph (`ProjectOrchestratorView`)** — splits multi-agent missions into isolated workstreams with exclusive write-path patterns (`ownedPaths`) and read boundaries (`readOnlyPaths`), static overlap detection + `autoPartitionPaths`, runtime MCP write-lease enforcement (`fs_write`/`fs_edit`/`fs_delete`), **Global Resource Governor** (real-time token and UTF-8 memory monitoring per project with automatic non-critical throttling/pausing to protect collaborative workflows), interactive **D3.js Agent Dependency Graph** detecting circular deadlocks (DFS) and downstream bottlenecks with one-click cycle breaking, shared contracts anchored in MCP Memory/Graph, handoff bus, and direct Dojo/Scheduler dispatch.
4. **Agent Profiler & Cost Estimator (`AgentProfiler`)**:
   - detects duplicate tool calls with identical arguments, error retry loops (`retry_loop`), latency bottlenecks, and recurring tool n-grams across sessions;
   - extracts repeatable tool sequences directly into versioned `SKILL.md` files linked in the Knowledge Graph;
   - **Pre-Run Cost Estimator** forecasts tokens and USD cost across three percentiles (`Expected p50`, `Conservative p90`, `maxSteps Ceiling`) and compares pricing across 6 AI models.
5. **Live Agent Collaboration (`AgentCollaborationView`)** — shared server-side session between two specialized agents (**Agent Alpha** and **Agent Beta**) exchanging reasoning, MCP tool calls, and shared memory entries, with Approval Gate support, live operator note injection, and direct navigation to the filtered **Agent Interaction Log** for any Collaboration ID.
6. **Agent Interaction Log (`AgentInteractionLogView`)** — dedicated multi-agent dialogue and task-partitioning audit view; filters by **Collaboration ID** (`col_*` from Agent Collaboration), Orchestrator project, agent speaker, or event kind (`task_partition`, `reasoning`, `handoff`, `contract_publish`, `tool_call`, `memory_share`, `synthesis`, `error`), displaying per-agent turn/token breakdown, shared memory keys, and partitioned file paths.
7. **Dojo Task Scheduler (`DojoSchedulerView`)** — persistent background scheduler supporting 5-field UTC cron expressions (`*/15 * * * *`) and minute intervals; lets both agents (via MCP `dojo_schedule_create`) and operators register recurring Dojo tasks linked to **Project Orchestrator** workstreams so the server executes them automatically even when the user/browser is offline, respecting **Global Resource Governor** pauses and budgets.
8. **Agent Timeline Debugger & Dojo Replay (`AgentTimelineDebuggerView`)** — frame-by-frame session timeline scrubbing (`<input type="range">` + autoplay) reconstructing working memory state (`memorySnapshot` highlighting mutated keys per step), tool outputs, and reflection evidence. **Dojo Replay** forks any historical branch at any step, lets operators modify prompt/context/skill/tool groups/budgets, runs a comparative simulation verified with `sandbox_vm_eval`, and diffs outcomes side by side.
9. **Memory Fusion D3.js (`MemoryFusionView`)** — interactive **D3.js** cross-agent knowledge topology (`architect/*`, `security-auditor/*`, `dojo-runner/*`, `mcp-dogfood/*`, `shared-core/*`) supporting drag-and-drop cross-pollination between namespaces (`clone_and_link`, `synthesize_rule`, `move`), auto-fusion into `shared-core`, and a full audit trail.
10. **Performance Heatmap D3.js (`PerformanceHeatmapView`)** — matrix visualization (`scaleBand`, `scaleLinear`) aggregating latency (`avg`, `p50`, `p95`, `max`), error rates, and Hotspot Index across skills, 5 execution stages, and individual MCP tools with a drill-down trace evidence inspector.
11. **Batch Runner (`BatchRunnerView`)** — queues multi-task Directed Acyclic Graphs (DAGs), validates cycles via Kahn's algorithm, executes independent waves concurrently, and passes upstream results via `{{task.<key>.output}}` templates.
    - Search the queue by tool name or task ID with `jobQuery`. The match ignores case. Use `jobFilter` with `all`, `active`, `expired`, `working`, `input_required`, `failed`, `completed` or `cancelled`. Expired jobs appear only in All and Expired. `GET /api/tasks?jobFilter=active&jobQuery=workflow&jobLimit=25&jobOffset=0` returns the matching jobs. Pass `taskPage.nextOffset` as `jobOffset` until it is null. The default page contains up to 50 jobs and the maximum is 100. `taskSummary` counts all records, with expired jobs counted separately.
    - `taskDiagnostics.skipped` counts unreadable or invalid records across the entire queue, independently of filters and pagination. The console displays a warning until those records can be read again. Unsupported record versions are left untouched.
    - Cancelling a queued job prevents it from starting. A running handler may finish after cancellation, but its result cannot replace the cancelled status. Check external effects before retrying.
12. **Approvals & What-If Policy Simulator (`ApprovalsPoliciesView`)** — manages cryptographic parameter-bound approval requests (`apr_*`) and tests hypothetical policy rules (`allow`, `require_approval`, `deny`) against custom scenarios and historical MCP traces before applying changes.
13. **Secure Sandboxes (`SecureSandboxesView`)** — isolated execution cages (`strict` / `standard`, network `isolated` / `loopback-only`) separating binary from argument array (`shell: false`), zero-I/O **V8 `node:vm`** JS evaluation, automatic host secret scrubbing (`buildScrubbedSandboxEnv`), SHA-256 quarantined file inspection, and audit logs.
14. **Skills, Evaluations & Semantic Search (`SkillsEvalsView`)** — versioned `SKILL.md` procedures with LCS line diffing, auditable rollback, external repository import, vector similarity search (`gemini-embedding-2` with deterministic local fallback), and deterministic `EvalSuite` assertions (`tool_called`, `no_tool_errors`, `output_contains`, `file_exists`, `max_tokens`).
15. **Training Sessions (`TrainingSessionsView`)** — tracks `skill-evolution-checkpoints` showing how agent parameters (`maxSteps`, `maxTokenBudget`, `maxDurationMs`, `allowedToolGroups`, `skillVersion`, `model`) and `SKILL.md` diffs evolved after failed Dojo runs, plotted on a D3.js success-rate vs. token trajectory chart.
16. **Agent Health Dashboard (`AgentHealthView`)** — 30-day per-agent reliability metrics, error rates, p95 latency, and skill usage breakdowns.
17. **Reflections, Traces & Prompt Optimizer (`ReflectionsTracesView`)** — separates raw evidence (`evidence`) from observations and root-cause hypotheses, approves skill patches, and runs **Trace Prompt Optimizer** to pre-inject memory anchors, prune unnecessary tool groups, and tighten step budgets for future prompts.
18. **Graph Memory with Timeline Mode (`GraphMemoryView`)** — D3.js knowledge graph linking memory notes, skills, traces, sessions, tasks, and evals with full-text search and bidirectional **Timeline Mode** integration with `AgentTimelineDebuggerView`.
19. **AI Inference Providers & D3 Latency Monitor (`InferenceProvidersView`)** — configures and tests Gemini, OpenAI-compatible, and Anthropic endpoints alongside a real-time **D3.js Latency & Throughput Monitor** (`tok/s`, `latencyMs`, `ttftMs`) and active benchmark probing.
20. **Workflows & Code RAG (`WorkflowsRagView`)** — hybrid workspace code RAG (excluding `.env*` and secrets, returning line-cited excerpts) and deterministic multi-step workflows (`{{steps.*.output}}`).
21. **Prompts & Background Processes (`PromptsProcessesView`)** — MCP prompt template studio (`prompts/list`, `prompts/get`) and managed background processes with ring-buffered output logs.
22. **MCP Catalog & Bridge (`McpCatalogBridgeView`)** — complete tool/resource registry (`resources/list`) and federated external MCP bridge (`Streamable HTTP`, `SSE`, `stdio`) with server-side secret injection.
23. **Git & Repository Control (`GitControlView`)** — inspects status, diffs, commit history, and branch operations cleanly via `execFile`.
24. **SQLite Databases (`SqliteDatabaseView`)** — built-in `node:sqlite` databases with schema inspection, parameterized queries, and safeguards blocking `ATTACH DATABASE` and multi-statement injection.
25. **Automations & CDP Browser (`AutomationsBrowserView`)** — generic cron jobs, incoming token-authenticated webhooks (`/api/hooks/:slug`), and interactive headless Chromium CDP sessions.
26. **Workspace, Tasks, Handovers & Ed25519 Auto-Snapshots (`WorkspaceTasksView`)** — path-jailed file browser, shared task board, session handover documents, and cryptographically signed **Ed25519 Auto-Snapshots** triggered on Dojo/Eval/Skill/Collaboration milestones with tamper verification and safe restore.
27. **Cloudflare Pages & Access / Secrets (`CloudflarePagesView`, `AccessSecretsView`)** — Cloudflare Pages Direct Upload deployments, scoped `aenv_*` token management, and AES-256-GCM encrypted Secret Vault.

---

## 3. MCP Tool Catalog (399 Tools Across 53 Groups)

| Group | Example Tools | Purpose |
| :--- | :--- | :--- |
| `orchestrator` | `orchestrator_sync`, `orchestrator_claim_paths`, `orchestrator_publish_contract`, `orchestrator_handoff`, `orchestrator_checkpoint_workstream`, `orchestrator_status`, `orchestrator_resource_status` | Multi-agent project coordination, exclusive write-path leases, contracts, handoffs, and dependency/resource monitoring |
| `dojo_scheduler` | `dojo_schedule_list`, `dojo_schedule_create`, `dojo_schedule_toggle`, `dojo_schedule_run_now`, `dojo_schedule_delete` | Persistent cron/interval Dojo background tasks triggered by Project Orchestrator even offline |
| `traces` | `trace_record`, `trace_query`, `trace_analyze`, `usage_report`, `usage_learning_report`, `token_savings_report`, `interaction_log_query` | Tool telemetry, p50/p95 latency, token usage, usage learning and token-waste report, and multi-agent Collaboration ID dialogue audit |
| `agent_self` | `agent_inbox`, `agent_command_ack`, `agent_command_result` | The only agent tools an agent token may reach: read its own inbox and close a command; the registry tools stay behind the `agents:write` scope |
| `environment` | `env_overview`, `env_check`, `time_convert` | Directory roots, resource counts, open tasks, host toolchain diagnostics, and IANA timezone conversion (`time_convert`: current time, ISO or local date/time, weekday, offset, DST flag) |
| `discovery` | `capability_lookup` | Answers whether the server can do a task: matches a natural-language question or category name against `src/lib/capabilities.ts`, returning status (`full`, `partial`, `none`) with a `statusLabel` localized in the request language (English default: full, partial, none), tools, profiles, one-sentence limitation, missing parts and nearest alternative for partial/none categories |
| `evolution` | `skill_versions`, `skill_diff`, `skill_rollback`, `reflection_propose`, `eval_suite_save`, `profiler_analyze`, `profiler_estimate_cost`, `trace_optimize_prompt`, `memory_cross_pollinate`, `snapshot_create`, `snapshot_verify`, `snapshot_restore` | Skill versioning, reflections, evals, profiling, prompt optimization, Memory Fusion, and Ed25519 snapshots |
| `governance` | `policy_status`, `policy_simulate` | Active policy rules inspection and What-If rule simulation |
| `product` | `product_metrics` | The five product metrics from one source: TTFS, autonomy rate, cost per task, approval time and learning quality, for the last 7 and 30 days, with the SLO table and one alert per breached target (`SLO_<METRIC>_<WARNING|CRITICAL>`). Counted from the trace, the C1 ledger, the C6 receipts, the approval gate and the learning stores; a metric without data says `no_data`, never a made-up number. The same module feeds the `Metryki produktu` view in the console |
| `audit` | `audit_bundle`, `audit_verify`, `osiris_report`, `osiris_round_results` | Signed audit bundle: one JSON file with the trace, the outcome ledger, the consents, the cost receipts (C6) and the SHA-256 of every state file, sealed with the Ed25519 key the checkpoints use and written under `$AGENT_ENV_HOME/audit/bundles/`. `audit_verify` checks it with nothing but the file: it recomputes every record digest, the content digest and the event root, verifies the signature with the embedded public key and compares the bytes to the canonical form, so a changed byte comes back as `AUDIT_CONTENT_CHANGED` with the section, index and id of the record that moved. Stable codes: `AUDIT_BUNDLE_NOT_FOUND`, `AUDIT_BUNDLE_UNREADABLE`, `AUDIT_BUNDLE_FORMAT_UNSUPPORTED`, `AUDIT_SIGNATURE_INVALID`, `AUDIT_BYTES_CHANGED`, `AUDIT_BUNDLE_TOO_LARGE` (a bundle over 5 MB is refused, not trimmed) |
| `feedback` | `submit_feedback` | Agent Feedback Protocol v0.1: one tool to report missing capabilities, bugs, unclear documentation, unexpected responses, unhelpful errors, performance problems or other friction. Reports are redacted, stored atomically in `$AGENT_ENV_HOME/feedback.jsonl` with a 1 MiB / 5,000-entry cap and 20 reports per agent per hour, and read through `GET /api/feedback` (`traces:read`). Exposed on `gateway` (fifth tool), `orchestrator`, `research`, `ops` and `full`; hidden in `minimal` and omitted from `coding` to keep its 40-tool limit. See [docs/feedback.md](docs/feedback.md) |
| `memory` | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete` | Durable key-value memory with tags, authorship, and search. One store per instance, so every agent token of the operator reads and writes the same notes; each note records the agent and session that wrote it |
| `graph` | `graph_link`, `graph_neighbors`, `knowledge_context` | Relational graph linking memories, skills, traces, tasks, and evals |
| `instincts` | `instinct_save`, `instinct_list`, `instinct_toggle`, `instinct_review`, `instinct_delete` | ECC rollout point 4: opt-in, project-scoped instincts (default off; `AGENT_ENV_INSTINCTS_ENABLED=1` plus an explicit per-project `instinct_toggle`). A saved lesson is a small structured record (`trigger` max 200 chars, `action` max 500, `confidence`, `evidence` success/failure counts, `source`, timestamps) redacted on write; promotion is computed only from evidence with the existing Wilson lower bound (at least 5 successes and 95% lower bound > 0.5, otherwise `candidate` and never injected). `context_optimizer` adds promoted instincts only for the enabled project, limits keep 20 per project and 100 per owner, delete removes the row from disk, hooks stay off, and no handler calls the network or a model. By default all agent tokens of one instance share one project opt-in and one pool of lessons (`AGENT_ENV_INSTINCTS_SHARED=0` restores per-token isolation). Console endpoints: `GET /api/instincts`, `POST /api/instincts`, `POST /api/instincts/toggle` (`admin`), `POST /api/instincts/review` (`memory:read`), `DELETE /api/instincts/:id` (`memory:write`), all `no-store` and redacted |
| `skills` | `skill_create`, `skill_list`, `skill_read`, `skill_delete`, `skill_semantic_search` | Versioned `SKILL.md` procedures and semantic vector search |
| `files` | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete`, `doc_to_markdown`, `archive_read`, `symbol_search`, `symbol_trace`, `code_impact`, `code_health`, `repo_pack` | Workspace file operations with path-traversal protection and orchestrator write leases; `doc_to_markdown` converts PDF/DOCX/XLSX/PPTX/HTML/CSV/TSV/JSON/text files to Markdown locally, `archive_read` lists or reads zip/tar/tar.gz/gz entries without extracting to disk, `symbol_search` finds definitions and usages in TypeScript, JavaScript and Python files without running code, `symbol_trace` scans definitions, imports, exports and references of a symbol with confidence, `maxResults` and a partial flag, `code_impact` ranks dependent files and exported symbols with deterministic reasons (`direct_import`, `re_export`, `call_site`, `type_only_use`), confidence, low-confidence marks and artifact spill, `code_health` reports dead code, duplicated code, import cycles and complexity hotspots as bounded read-only static hints (optional `changedSince` Git ref, `maxFindings`, large output in the artifact store), and `repo_pack` packs a directory with a compact symbol skeleton (all read-only, no keys or extra packages); R465 retired `mcp_booster_blast_radius` into `code_impact` |
| `sandbox` | `sandbox_create`, `sandbox_list`, `sandbox_run`, `sandbox_vm_eval`, `sandbox_destroy`, `sandbox_exec`, `sandbox_info`, `sandbox_policy`, `sandbox_reset` | Isolated execution sandboxes (directory or container backend, egress allowlist, enforced limits, per-run secrets) (`shell: false`, zero-I/O V8 `node:vm`, scrubbed env, network blocking) |
| `git` | `git_status`, `git_diff`, `git_log`, `git_branch`, `git_commit` | Safe repository inspection and commit tooling via `execFile` |
| `pr` | `pr_prepare`, `pr_create`, `pr_status`, `pr_checks` | One branch to a pull request: a proposal and a secret scan, a guarded commit and push, then the review state and the checks |
| `deploy` | `deploy_plan`, `deploy_run`, `deploy_status` | One console deploy: a read-only plan with the CI runs, the versions and a wrangler dry run, a guarded build and deploy behind `confirm: true` and a fresh plan, then the history and the live version |
| `test` | `test_detect`, `test_run`, `test_failures`, `test_rerun_failed` | Test runner detection (vitest, jest, `node --test`, the project's own script, pytest, go, cargo) and structured results: counts, one entry per failure with file, line and message, a timeout, and a rerun of only the failures |
| `trajectory` | `trace_mine`, `skill_candidate`, `skill_candidate_list`, `skill_candidate_accept`, `skill_usage` | Compile a trajectory into a skill: `trace_mine` finds short tool paths that repeat in the trace log and ended `ok`, with the trace ids as proof; `skill_candidate` re-reads the log for a given sequence and writes a candidate (name, description, numbered steps, when to use it, SKILL.md body, evidence) or refuses with `insufficient_evidence`; `skill_candidate_accept` activates it through the same gate as `skill_promote`; `skill_usage` counts the ledger entries that name the skill and reports calls, wins, losses, success rate, Wilson bound and the split by version |
| `evaluation` | `golden_task_list`, `golden_task_save`, `eval_run`, `eval_judge`, `eval_compare`, `eval_schedule` | Golden tasks as files: a task names a prompt, the command that proves it, the expected exit code, an optional stdout fragment, a timeout and a scope (skill, version, model). `eval_run` executes the tasks for real and reports per task `passed`, `durationMs` and a detail, plus `total`, `passed`, `failed`, `passRate`, duration and p95; it stores the run in `$AGENT_ENV_HOME/golden/runs.jsonl` and writes an outcome ledger entry with `source: "eval"`, which is the proof the promotion gate reads. `eval_compare` shows two versions side by side, the difference in points, the tasks that changed verdict, the run history and a `regression` verdict above 3 points. `eval_schedule` stores the nightly window; the server's background tick runs it when it is due. `eval_judge` grades a caller rubric and draft through a configured inference provider and stores an advisory `eval_judge` outcome with the judge model, prompt hash, rubric, score, reasons and quoted evidence; deterministic checks still win and no provider means a clear off error, never an invented score ([docs/eval-judge.md](docs/eval-judge.md)) |
| `routing` | `model_price_list`, `model_price_save`, `model_route`, `route_receipt`, `route_report` | Model routing with a receipt. The price list is `$AGENT_ENV_HOME/routing/prices.json` (three sample tiers are copied on first read): input and output USD per 1M tokens, a tier and a note per model, and the baseline model the saving is measured against. `model_route` decides from measured data — golden runs from `eval_run` name a model in their scope, receipts name a model, a class and a verdict — keeps every model within 3 points of the best pass rate and picks the cheapest; a cheaper model further behind is `regression_excluded`, no data gives `no_data_fallback`, and `ab: true` sends 10% of calls to the cheapest model. Each decision has `routeId`, `reason`, the alternatives with their numbers, `estimatedCostUsd` against the baseline and `savingPct`. `route_receipt` costs a finished call from the price list (`costUsd`, `baselineCostUsd`, `savingPct`, `durationMs`, verdict, `routeId`, the ledger entry), refuses a model without a price (`unknown_model`) and records `regression` when the chosen model measures more than 3 points below the baseline. `route_report` sums the receipts, states the measured saving in percent and whether it reaches 20%, and gives the A/B verdict (`significant`, `no_effect`, `no_effect_yet`) |
| `budget` | `budget_set`, `budget_status`, `budget_forecast`, `budget_check`, `budget_report` | Budget envelopes for a task or an agent. `budget_set` writes a USD limit and a token limit in `$AGENT_ENV_HOME/budgets.json` with the share that starts the degradation (default 80%) and the share that stops the run (default 100%); every change is a line in `budgets.jsonl`. Spend is the sum of the C6 receipts that name the same task or agent, never an estimate. `budget_forecast` estimates a task from the median cost and tokens of the receipts for its class, times the steps, and warns with `over_budget` before anything starts. `budget_check` is the gate: when spend plus the estimate passes the stop it refuses with `isError: true` and `budget_exceeded`, writes a C1 ledger entry `source: "budget"`, `kind: "budget_refusal"` with `workStarted: false`, and records a `refusal` event. Between 80% and the stop it allows the call with `policy: "degrade"`, and `model_route` with `budgetTaskId` then takes the cheapest priced model under the reason `budget_degrade`. `budget_report` settles the envelope: spend, used percent, what is left, calls, per-model split, state and refusals, read from disk so it answers after a restart |
| `optimization_advice` | `optimization_advice`, `optimization_advice_history` | Say when optimizing is not worth it, with numbers. `optimization_advice` reads the C6 receipts, the C6 price list and the C7 envelopes and answers `optimize` or `do_not_optimize` with a code: `short_task` (fewer tokens than the routing threshold, default 1000), `overhead_above_limit` (the routing decision costs 3% or more of the task), `high_variance` (the cost of the class swings more than 100% around its mean), `no_data`, `budget_exhausted`, `no_saving`; `worth_it` and `budget_degrade` say yes. The answer carries the task cost, the cheapest cost, the expected saving, the overhead share and the variation. A skip goes to the C1 ledger as `source: "optimization"`, `kind: "optimization_skip"`, outcome `success` with `workPerformed: false`, so "not worth it" never reads as "failed". `model_route` applies the same token threshold and keeps the baseline model with `routing: "disabled"` and the reason `routing_disabled: short_task`. Decisions are lines in `$AGENT_ENV_HOME/optimization/advice.jsonl` |
| `promotion` | `skill_promote`, `skill_demote`, `skill_compare` | Promotion gate for skill versions: a candidate needs a passing eval, at least 5 runs with a known verdict and a Wilson lower bound (two-sided 95%) above the version it replaces. Each cited run id is resolved in the outcome ledger; an invented id, too few runs, no eval or a weaker bound is refused with `evidence_not_found`, `insufficient_runs`, `no_evaluation` or `low_confidence`, and the refusal is stored with its reason. `skill_demote` restores the previous version in one call; `skill_compare` shows the same numbers and the decision history without writing |
| `reflections` | `reflection_grounded_save`, `reflection_grounded_list`, `reflection_verify`, `reflection_evidence` | Grounded reflections: a lesson is stored only with a reference that resolves in the outcome ledger or the trace log. A reference that does not exist, a claim shorter than 10 characters, a rationale shorter than 20, or an `expectOutcome` the record does not carry makes the entry rejected, stored with its reasons and returned as an error. A grounded entry links to its run or trace in the graph. Rejected entries stay listed, so a wrong lesson is visible. `reflection_verify` re-checks against the current stores without writing |
| `outcomes` | `outcome_record`, `outcome_query`, `outcome_summary` | Append-only outcome ledger: one JSONL line per finished run with its evidence (run id, project, counts, failures, exit code, timeout), filters by source, kind, outcome, project, run id and time, and a trend with green, red, unknown, success rate, streak, last failure and median duration. `test_run` and `test_rerun_failed` append to it themselves |
| `mcp_apps` | `mcp_apps_status`, `mcp_apps_diff`, `mcp_apps_budget` | Read-only tools with optional MCP Apps views (`io.modelcontextprotocol/ui`, specification 2026-01-26). Each tool returns normal text plus `structuredContent` on every host; when the host declares the extension, `tools/list` also carries `_meta.ui.resourceUri` pointing at `ui://mcp-aio/server-status`, `ui://mcp-aio/diff` or `ui://mcp-aio/budget` (`mimeType: text/html;profile=mcp-app`). R220 adds the focused resources `ui://mcp-aio/token-budget` and `ui://mcp-aio/oob-approvals` (five views over the same three tools) with per-token period budgets and forecasts (admin only) and pending OOB approvals with Approve/Reject (admin only, safe fields, no secrets). The console offers an admin-only preview at `?view=mcp-apps`. Self-contained HTML, no external origins, `prefers-reduced-motion`. Missing `path` on `mcp_apps_diff` uses the R3 `input_required` elicitation path. Disable per host by not declaring the extension, or server-wide with `AGENT_ENV_MCP_APPS=off`. See [docs/mcp-apps.md](docs/mcp-apps.md) |
| `sqlite` | `db_list`, `db_schema`, `db_query`, `db_execute` | Parameterized SQLite schema & query tooling |
| `rag` | `rag_collections`, `rag_ingest_text`, `rag_index_workspace`, `rag_search`, `rag_delete_document` | Hybrid workspace code indexing and line-cited search |
| `workflows` / `prompts` / `processes` | `workflow_*`, `prompt_*`, `process_*` | Deterministic pipelines, MCP prompt templates, and supervised background processes |
| `inference` / `mcp_bridge` / `automations` | `ai_*`, `mcp_bridge_*`, `cron_*`, `webhook_*` | Multi-provider LLM inference, external MCP federation, and generic triggers |
| `browser` / `http` / `web` | `browser_*`, `http_request`, `web_fetch` | Headless Chromium CDP automation and secret-injected HTTP requests; `http_request` can also validate a workspace JSON OpenAPI 3.0/3.1 request/response (`openapiPath`, `operationId`, `validateResponse`) and return a `dryRun` preview without sending |
| `tasks` / `handovers` / `secrets` / `tokens` / `apps` / `cloudflare` | `task_*`, `planning_notebook`, `handover_*`, `secret_*`, `token_*`, `app_*`, `pages_*` | Task coordination, planning notebook (short notes with task id, state and optional hypothesis link), handovers, encrypted vault, token scopes, Docker apps, and Cloudflare Pages
| `sources` / `agents` / `gateway` / `goals` / `optimization_journal` / `artifacts` | `source_*`, `skill_browse`, `agent_*`, `swarm_*`, `tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`, `goal_*`, `optimization_journal_*`, `artifact_*` | Source import, the agent registry and inbox, the gateway, goals, the optimization journal, and spilled artifacts | |

`trace_optimize_prompt` uses the same skill catalog and approval checks as Dojo.
Set `autoSelectSkill: false` to skip automatic recommendations. To request a specific
version, pass both `skillSlug` and `skillVersion` (for example `"v2"`). An explicit
selection takes precedence over automatic matching. An unavailable pin returns
no skill recommendation and never falls back to another version.

The server also exposes native **MCP resources (`resources/list`)** under `agentenv://...` (`agentenv://overview`, `agentenv://memory`, `agentenv://skills`, `agentenv://rag/collections`, `agentenv://workflows`, `agentenv://providers`) and **MCP prompts (`prompts/list`)**.

---

Tool discovery on `gateway`: `tool_search` accepts a natural-language query and returns up to 8 compact hits (name, one-sentence description, when to use), `tool_describe` returns the full input schema and an example call for up to 5 names, and `tool_dispatch` runs the chosen tool. A typical search answer is about 467 tokens, and the current `tools/list` is 2,554 schema tokens for gateway against 188,586 for the full profile. See [docs/tool-discovery.md](docs/tool-discovery.md) for an example, the frozen 48-query evaluation cost table and the accuracy results.

---

### Using multiple workspaces

Set the primary directory with `AGENT_ENV_WORKSPACE_DIR` and add approved directories with `AGENT_ENV_EXTRA_ROOTS` (comma-separated absolute paths). Relative paths always resolve in the primary directory. Use an absolute path for another workspace. If a relative path is rejected, the server stops without retrying it in another directory.

Pass the paths returned by `fs_grep` and `symbol_search` unchanged to file tools. Matches in additional workspaces include the root so that a same-named file in the primary project stays untouched. `fs_delete` refuses to remove a workspace root, the sandbox root, or any directory containing one of these roots. These rules do not grant any additional tool permissions.

## 4. Multi-Provider AI Inference Router

The inference layer supports three native API formats across any number of configured provider profiles:
- **Google Gemini (`@google/genai`)** — function calling, structured JSON responses, and vector embeddings (`gemini-embedding-2`).
- **OpenAI-Compatible (`/v1/chat/completions`, `/v1/models`)** — presets for OpenAI, OpenRouter, Nous Research (Hermes 4), UnoRouter, Mistral AI, DeepSeek, Groq, Together AI, Fireworks, xAI, and local Ollama / vLLM instances.
- **Anthropic Messages API (`/v1/messages`)** — native Claude integration with MCP tool schema conversion.

Provider API keys live exclusively on the server (inside AES-256-GCM encrypted `SecretStore` or whitelisted environment variables) and are never exposed to the browser.

---

## 5. Security Model & AI-Execution Separation

1. **Independent Policy Gate (`PolicyStore`)** — AI models only propose tool calls; deterministic server code checks rules (`always`, `http_mutating`, `workspace_write`, `git_mutating`) and enforces `allow`, `require_approval`, or `deny` (including `pol_dojo_scheduler` for scheduled task mutations).
2. **Cryptographic Parameter Binding (`paramsHash`)** — each approval grant is bound to a canonical **SHA-256** digest of `{ tool, target, args }`, session ID, and TTL. Any argument mutation invalidates prior consent.
3. **AES-256-GCM Vault & Global Response Redaction** — secrets in `secrets.json` are encrypted with AES-256-GCM, and every API response passes through `sendRedactedJson` + `redactText`.
4. **Scoped Auth & Memory-Only UI Sessions** — operator passcodes use `scrypt`, agent tokens (`aenv_*`) store only SHA-256 hashes with explicit scopes (`memory:read`, `traces:read`, `mcp:invoke`, `admin`), and UI bearer tokens reside solely in browser JS memory.
5. **System & Network Boundary Guards** — file operations enforce `resolveInside` against symlink escapes, Git/process tools avoid shell interpolation (`shell: false` / `execFile`), SQLite blocks multi-statement/ATTACH attacks, and bridges/AI providers guard against cloud metadata SSRF.
6. **Hardened Console Perimeter** — a narrow scope list is never widened by the `admin` role, `/api/auth/login` answers `429` after 10 failed guesses per client, every response carries a CSP (`script-src 'self'`), `nosniff`, frame and referrer headers, and `operator-auth.json`, `tokens.json`, `secrets.json` and `.secret-key` are mode 0600. The review of 2026-12-12, with every finding, its weight and its regression test, is in [`agent-env-mcp-server/docs/security.md`](../agent-env-mcp-server/docs/security.md).
7. **Repository Scan Boundary (R379)** — the `.gitattributes` scan reads only tracked paths from `git ls-files` (no directory walk), uses the named cap `MAX_TRACKED_ATTRIBUTE_PATHS = 1,000,000`, and reports `capHit` with the cap value in `gitAttributesScan`. Secret scanners resolve tracked Git LFS pointer files through local `git cat-file` first and then `.git/lfs/objects` (`aa/bb/<oid>` and legacy flat `<oid>`), always with `GIT_NO_LAZY_FETCH=1`, no network and the same byte limit; a missing local object is listed in `skippedFiles` with its reason and is not counted as clean.

---

## 6. Quick Start & Installation

### Requirements
- **Node.js** `>= 22.13` (the built-in `node:sqlite` module needs no flag from 22.13; 22.5–22.12 need `--experimental-sqlite`, and Node 20 has no SQLite at all)
- **npm** `>= 10`
- Optional: **Git**, **Docker** (for `app_*`), **Chromium / Chrome** (for `browser_*`)

### Development Setup

Before you add a tool or a host, or change a documented number, read the [contributor guide](docs/contributing.md). It lists the real commands and limits from the workflows, scripts and tests.

```bash
git clone https://github.com/LukaszZAtos/mcp-aio.git
cd mcp-aio/console
npm ci                 # or npm install
cp .env.example .env   # optional: every variable in it can stay empty
npm run dev
```

The console is its own app inside this repository, so every command runs from `mcp-aio/console/`. The server listens on `http://localhost:3000`:
- Operator Web Console: `http://localhost:3000`
- Streamable HTTP MCP Endpoint: `http://localhost:3000/mcp`
- Health Endpoint: `http://localhost:3000/api/health`

On first visit to the Web UI (if `AGENT_ENV_UI_TOKEN` is unset), an onboarding form creates the local operator passcode. With `AGENT_ENV_UI_TOKEN` set, the claim is refused and that token logs you in.

### Production Build

```bash
npm run build                          # client to dist/, server bundle to dist-server/
NODE_ENV=production npm start          # node --enable-source-maps dist-server/server.mjs
```

`npm run build` runs `build:client` (Vite, output `dist/`) and `build:server` (esbuild, output `dist-server/server.mjs` and `dist-server/stdio.mjs` with linked source maps). `npm start` runs `node --enable-source-maps dist-server/server.mjs`: production needs no `tsx` and no TypeScript transpilation at startup, and error stacks point at the original TypeScript files. The runtime files the server reads (`routing/prices.json`, `golden/tasks/`, `docs/proof-agent-ux/eval.json`) are copied into `dist-server/` by the build. The Docker image runs the same command and carries only `package.json`, `dist/` and `dist-server/`; it has no `node_modules` and no TypeScript sources. `npm run dev` stays `tsx server.ts` with the Vite middleware and HMR.

`NODE_ENV=production` matters: without it `server.ts` starts the Vite dev middleware instead of serving `dist/`. The port comes from `PORT` and defaults to `3000`:

- Operator Web Console: `http://localhost:3000/`
- Health check: `http://localhost:3000/api/health`
- Streamable HTTP MCP Endpoint: `http://localhost:3000/mcp`

Browser requests for extensionless HTML console routes fall back to `dist/index.html`, so a refresh on a deep link is not a 404. Missing files or assets and unknown `/api/*` or `/mcp/*` endpoints return HTTP 404 (`Cache-Control: no-store`). `public/favicon.svg` and `public/favicon.ico` are copied into `dist/` by the build.

### Interface

For the operator path — restarting the preview on port 3000 after the machine restarts, setting the operator passcode, minting the MCP token and running the three audit skills — read [docs/operator-runbook.md](docs/operator-runbook.md). Changes to this app are listed in [CHANGELOG.md](CHANGELOG.md).

The console ships eight colour themes: `phosphor` (the default CRT terminal), paper, graphite, sand, nord, contrast, solarized and pastel. Open `Motyw` at the bottom of the sidebar to pick one in Ustawienia; the choice is saved in `localStorage` and applied before the first paint, on every route and on the login screen. A theme is only a set of colour tokens, mapped onto the utility palette and the chart series; no view carries a `dark:` variant. See [themes](docs/themes.md) for the token list, the contrast figures and the four steps that add a theme. Press `C` to cycle the three phosphor variants inside the phosphor theme.

The console speaks Polish (the default), English, German, Spanish, Ukrainian and French. Open the language button under the theme button, or `Settings → Language`, or use the language picker on the login screen: the choice is saved under `console.lang` next to the theme, applied to `<html lang>` and the tab title before the first paint, and switches without a reload. `?lang=es` pins the language for one load, and `view`, `q` and `tab` survive the switch. Every word comes from `src/lib/locales/pl.ts`, `en.ts`, `de.ts`, `es.ts`, `uk.ts` and `fr.ts` through `t('key', { slots })`, plurals use `Intl.PluralRules`, and dates and numbers use `Intl` with `pl-PL`, `en-GB`, `de-DE`, `es-ES`, `uk-UA` or `fr-FR`. The i18n suite in `tests/self-improvement.test.ts` fails when a key is missing on any side, when a slot differs, when a non-Polish catalog carries Polish letters or guard words, when a key is unused or unknown, or when a file carries more Polish than `docs/i18n-backlog.json` records. Every screen is translated in all six languages. See [languages](docs/i18n.md) for the rule set and [i18n proofs](docs/proof-i18n/README.md) for the measured numbers.

---

## 7. MCP Client Configuration (`stdio` & `Streamable HTTP`)

### Option A: Local `stdio` MCP Server (Claude Code, Cursor, Windsurf, Desktop)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/mcp-aio/agent-env-mcp-server/src/index.ts"],
      "env": {
        "AGENT_ENV_HOME": "/absolute/path/to/mcp-aio/.agent-env",
        "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/to/your/project"
      }
    }
  }
}
```

### Self-setup for AI agents (R135)

The server tells an agent how to connect before it tries anything. The
`initialize` and `server/discover` responses start with a short English
first-connection recipe in `instructions`: use profile `gateway`, authenticate
with OAuth 2.1 (DCR/CIMD via `/.well-known/oauth-protected-resource`) or
`Authorization: Bearer <token>`, call `tool_search` before any tool lookup, and
use `submit_feedback` when something is missing. `/server-card` and
`/.well-known/ai-catalog.json` carry the same facts in
`_meta["io.github.LukaszZAtos/agent-env/connection"]` (`mcpUrl`, `mcpPath`,
`recommendedProfile`, `authMethods`, `oauth`, `bearer`, `startUrl`,
`readmeUrl`). First-contact errors (401, unknown profile, tool outside the
profile) keep their R114 codes and add `next_step` with the next tool to call.
See [docs/self-setup.md](docs/self-setup.md).

Diagnostics (**not on npm yet**: `npx agent-env-mcp-server ...` answers `E404` until the release is published; from a checkout use `node agent-env-mcp-server/dist/index.js ...`, or from the console/Docker use `node console/bin/entrypoint.mjs ...`):
```bash
node agent-env-mcp-server/dist/index.js setup --print --json   # detect host / show candidates (dry-run default)
node agent-env-mcp-server/dist/index.js setup --host cursor --apply --json  # remote OAuth entry, no token
node agent-env-mcp-server/dist/index.js doctor --host cursor    # entry present? endpoint answers?
node agent-env-mcp-server/dist/index.js doctor                  # Node, AGENT_ENV_HOME, state, schema versions, migration, port, token, /mcp, tools/list
# after the npm release is published, the npx forms work:
npx agent-env-mcp-server doctor       # Node, AGENT_ENV_HOME, state, schema versions, migration, port, token, /mcp, tools/list
npx agent-env-mcp-server doctor --json # same checks and schema state as JSON
npx agent-env-mcp-server state export state.json  # whole state, checksum, no raw tokens
npx agent-env-mcp-server upgrade --check        # latest version, date, CHANGELOG entries
npx agent-env-mcp-server upgrade --dry-run      # show upgrade steps without writes
npx agent-env-mcp-server upgrade                # backup state, install, doctor, rollback on fail
npx agent-env-mcp-server support --out support.tar.gz  # local support bundle, secrets hashed
node agent-env-mcp-server/dist/index.js config claude-code   # all 20 hosts; add --oauth for remote URL; npx works after publication
# hosts: claude-code, codex, cursor, vscode, windsurf, gemini-cli, copilot-cli, goose, inspector, claude-desktop, zed, continue, hermes, kiro, openclaw, opencode, antigravity, grok-build, postman, microsoft-365-copilot
npx tsx agent-env-mcp-server/src/index.ts --check
npx tsx agent-env-mcp-server/src/index.ts --config
```

`doctor` prints one `ok`, `warn` or `fail` line per check, then one `Next:` action; it exits `0` without failures and `1` on any `fail`. It works offline: `/mcp` then shows `warn` with the reason. `config <host>` prints a ready snippet named `mcp-aio` for all twenty hosts (JSON, TOML for `codex`, YAML for `goose`/`hermes`, CLI command for `inspector`); `setup` has a write plan for 18 of 20 hosts (12 direct merge, 6 host CLI; measured by `scripts/clean-machine.mjs`, see [docs/proof/r403-host-write-plans.md](docs/proof/r403-host-write-plans.md)); `postman` and `microsoft-365-copilot` have no local config file and `env_overview.manualSetup` gives one manual line for each. `--oauth`/`--remote` prints the remote URL + OAuth variant, and `--token-env <VAR>` only an environment reference. `setup` detects a host, defaults to OAuth with no token and dry-run, and writes only with `--apply`; `doctor --host <id>` reports whether the entry exists and whether the endpoint answers without printing header values or secrets. An unknown host lists all twenty. `setup` and `doctor --host` cover all hosts from the table in [docs/hosts/README.md](docs/hosts/README.md), including Claude Desktop (`claude_desktop_config.json`, `mcpServers`), Zed (`settings.json`, `context_servers`), Continue (`~/.continue/config.json`, `mcpServers`), Hermes Agent (`~/.hermes/config.yaml`, `mcp_servers` YAML; alias `hermes-agent`, detected from the `hermes` command or config path) and Kiro (`~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json`, `mcpServers` JSON with `{ url, headers }`; aliases `kiro-cli`/`kiro-ide`, detected from the config path or the `kiro-cli` command). Hermes defaults to `auth: oauth`; the token variant is explicit (`--auth token`, writing only `${AENV_TOKEN}`, never a secret; `--auth token` on other hosts is rejected). Kiro writes OAuth `url` only by default and the token variant writes `Authorization: "Bearer ${AENV_TOKEN}"`; `--auth client-credentials` is accepted for Kiro CLI 3.10.1+ and explained in `notes`. `setup` merges YAML/JSON without touching other servers or keys and never runs interactive `hermes mcp add` or `kiro-cli mcp add`; the commands appear only in `notes`. See [docs/hosts/hermes.md](docs/hosts/hermes.md), [docs/hosts/kiro.md](docs/hosts/kiro.md), [claude-desktop.md](docs/hosts/claude-desktop.md), [zed.md](docs/hosts/zed.md) and [continue.md](docs/hosts/continue.md). Both commands finish in under 3 s on an empty directory. See [docs/doctor.md](docs/doctor.md) for sample output, the check list and Docker one-command usage.

OpenTelemetry is optional and opt-in: with `AGENT_ENV_OTEL=1` every tool call exports one MCP-convention span (`mcp.method.name`, `gen_ai.operation.name`, `gen_ai.tool.name`, RPC status, `error.type`) and the `mcp.server.operation.duration` histogram over OTLP/HTTP JSON, linked to the caller through `traceparent`/`tracestate` in `_meta`. Tool arguments, results, error messages and secrets are never exported. Configuration, the attribute mapping and bucket boundaries are in [docs/operator-runbook.md](docs/operator-runbook.md) section 34 (OpenTelemetry: MCP conventions, attributes and metrics).

`doctor` also shows every state file's schema version and the last migration result; `npx agent-env-mcp-server doctor --json` prints the same checks and `state` object as JSON. State files are versioned and migrated at startup, and `npx agent-env-mcp-server state export <file>`, `state verify <file>` and `state import <file>` (with `--force` and a `state-backup-<time>/` copy on a non-empty home) move the whole home as one archive with checksum; exports keep only token hashes unless `--with-secrets` is passed with a warning. See [docs/state.md](docs/state.md) for the file/version table and migration rules. `npx agent-env-mcp-server upgrade --check` shows the latest version, its date and marked CHANGELOG entries; `upgrade --dry-run` prints the steps without writes; `upgrade` exports the state to `state-backup-<time>/state.json` first, installs the latest version, runs `doctor`, and on `doctor` failure reinstalls the previous version and restores the state byte for byte (exit `2`). Steps print to stderr with timestamps and the result is one sentence. See [docs/upgrade.md](docs/upgrade.md). When something is wrong, run `doctor` first, then `support`. `npx agent-env-mcp-server support [--out <file>] [--yes]` builds one local `tar.gz` with `README.txt`, system and tool/profile details, `doctor.json`, state file names with sizes and schema versions, the last 200 log lines and configuration; keys, tokens and private addresses are replaced by `sha256:` digests, the entry list with sizes prints to stderr before writing, stdout carries the archive without `--out`, and nothing leaves the machine. See [docs/support.md](docs/support.md).

### Option B: Remote `Streamable HTTP` MCP (`/mcp`)

1. Open **Access & Secrets** in the Operator Console and create a scoped token (e.g., `memory:read`, `traces:read`, `mcp:call`), or mint one from the command line. Both writers share `$AGENT_ENV_HOME/tokens.json`:
   ```sh
   curl -s -X POST http://127.0.0.1:3000/api/tokens -H "Authorization: Bearer $SESSION" \
     -H 'Content-Type: application/json' \
     -d '{"label":"operator-cli","role":"admin","scopes":["admin"]}'

   cd ../agent-env-mcp-server && AGENT_ENV_HOME=/tmp/console-e2e \
     npx tsx src/index.ts --token-create "operator-cli" --role admin --scopes admin
   ```
   The console reads both token shapes, so either one works on `/mcp`.
2. Configure your MCP client:

```json
{
  "mcpServers": {
    "mcp-aio-remote": {
      "type": "streamable-http",
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer aenv_your_generated_token"
      }
    }
  }
}
```

### MCP Apps views and host setup

Three read-only tools in the `mcp_apps` group (`mcp_apps_status`, `mcp_apps_diff`, `mcp_apps_budget`) can display interactive views when the host declares the official MCP Apps extension (`io.modelcontextprotocol/ui`). They always return text and `structuredContent`; the views are an addition. There are ten `ui://` resources: server status, diff, budget envelopes, focused token cost and budget (day/week/month periods, `limitTokens`, `limitUsd`, `warningPct`, forecast), focused OOB approvals (Approve/Reject, safe fields, no secrets), the R232 focused views attached to existing read-only tools (`task_list` with `mcp_apps_status`, `knowledge_context` / `memory_list` / `skill_list` / `knowledge_vault_list` / `rag_collections`, and `test_failures` / `sandbox_list`): approvals and tasks board, memory and knowledge explorer, test and sandbox inspector (safe fields only), and the R477 focused views attached to `code_health` and `secret_scan`: code health hints and security scan findings (static hints and redacted matches only; no raw source lines, full secrets or file contents). Token budget and approval data are admin-only. The console preview is the admin-only `?view=mcp-apps` view. Read [docs/mcp-apps.md](docs/mcp-apps.md) for the negotiation, CSP, fallback, admin gating and how to disable it (`AGENT_ENV_MCP_APPS=off` or a profile without `mcp_apps`). Host-specific steps: [ChatGPT](docs/hosts/chatgpt.md) and [Claude](docs/hosts/claude.md).

---

## 8. Environment Variables

All variables are optional for local startup (see `.env.example` for defaults):

| Variable | Description | Default |
| :--- | :--- | :--- |
| `PORT` | HTTP server & Web UI port | `3000` |
| `AGENT_ENV_BIND_HOST` | HTTP listener address. Set to `127.0.0.1` behind a local reverse proxy. | `0.0.0.0` |
| `AGENT_ENV_HOME` | Directory for persistent state, SQLite, and logs | `./.agent-env` |
| `AGENT_ENV_WORKSPACE_DIR` | Workspace directory exposed to `fs_*` and `git_*` | current working directory |
| `AGENT_ENV_UI_HOST` | Bind address of the HTTP server | all interfaces |
| `AGENT_ENV_UI_TOKEN` | Optional fixed operator admin token (refuses the first-run claim) | *(unset — claim via UI)* |
| `AGENT_ENV_PUBLIC_URL` | Public base URL of the deployment; its host is allowed in the `/mcp` `Host` header (fallback to `APP_URL` and the configured deploy URL) | *(unset)* |
| `AGENT_ENV_HTTP_ALLOWED_HOSTS` | Extra comma-separated hostnames allowed in the `/mcp` `Host` header, besides loopback and configured public hosts (no wildcard) | empty |
| `AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED` | `tools/call` rate limiter switch (`0`/`false`/`off` disables it) | `1` |
| `AGENT_ENV_TOOLS_RATE_LIMIT_BURST` | Token-bucket burst size for each token and each `(token, tool)` bucket | `600` |
| `AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE` | Token bucket refill rate in calls per minute for one token | `1200` |
| `AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE` | Token bucket refill rate in calls per minute for one `(token, tool)` pair | `300` |
| `AGENT_ENV_SECRET_KEY` | AES-256-GCM encryption key for `SecretStore` | generated locally in `.agent-env` |
| `GEMINI_API_KEY` | API key for Gemini inference & embeddings | *(optional)* |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` / `NOUS_API_KEY` / `MISTRAL_API_KEY` | Optional provider API keys (or store encrypted in UI Secret Vault) | *(optional)* |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | Credentials for Cloudflare Pages Direct Upload | *(optional)* |
| `AGENT_ENV_PAID_TOOLS_ENABLED` | Paid tool preflight switch (`1` enables; `0` leaves every tool unchanged) | `0` |
| `AGENT_ENV_PAID_TOOLS_FILE` | Price catalog for paid tools (`maxAmount`, `currency`, `validUntil`) | `$AGENT_ENV_HOME/paid-tools.json` |
| `AGENT_ENV_PAID_MAX_AMOUNT` | Per-call paid price limit in `AGENT_ENV_PAID_CURRENCY` | `1` |
| `AGENT_ENV_PAID_CURRENCY` | Currency of the paid limit and matching budget envelopes (ISO 4217) | `USD` |
| `AGENT_ENV_PAID_CONSENTS_FILE` | Append-only one-time paid consents | `$AGENT_ENV_HOME/paid/consents.jsonl` |
| `AGENT_ENV_PAID_RECEIPTS_FILE` | Append-only paid-call receipts | `$AGENT_ENV_HOME/paid/receipts.jsonl` |
| `AGENT_ENV_PAID_CONSENT_TTL_MS` | Lifetime of one paid consent in ms (clamped 1 s to 7 days) | `600000` |
| `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` | Comma-separated hostnames allowed in URL-mode elicitation; empty allows every HTTPS host | empty |
| `AGENT_ENV_SERVER_MANIFEST_SIGNING` | Optional Ed25519 signature on the Server Card and `/.well-known/mcp-server` manifest (`1` enables; off leaves both documents unchanged) | `0` |
| `AGENT_ENV_UNTRUSTED_PROVENANCE` | HMAC-SHA256 provenance for untrusted markers and trusted resources (`0`/`false`/`off` disables it) | `1` |
| `AGENT_ENV_UNTRUSTED_KEY_FILE` | Local HMAC key for untrusted-content provenance | `$AGENT_ENV_HOME/untrusted-provenance.key` |
| `AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` | TTL in seconds for `authorization_code` access tokens (`expires_in`; operator tokens unchanged) | `3600` |
| `AGENT_ENV_OAUTH_REFRESH_ENABLED` | Opt-in `grant_type=refresh_token` switch (`0` hides it from grants/metadata) | `0` |
| `AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS` | Refresh token TTL in seconds (30 days) | `2592000` |
| `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED` | Opt-in `grant_type=client_credentials` switch with secret and `private_key_jwt` auth (`0` hides the grant, auth methods, `ES256`/`RS256` signing-alg list and the `io.modelcontextprotocol/oauth-client-credentials` extension from metadata, `server/discover` and the Server Card). Set `1` for Copilot CLI headless setup (`setup --host copilot-cli --auth client-credentials --oauth-client-id <id> --oauth-scopes "mcp:call"`); add the machine client to `$AGENT_ENV_HOME/oauth-clients.json` (`client_id`, `client_secret_hash` or `jwks`, `scopes`, optional `resource`). The host keeps the secret in its keychain; the server stores only `client_secret_hash`, never the secret in the host file, argument or log. | `0` |
| `AGENT_ENV_OAUTH_CIMD_ENABLED` | OAuth CIMD kill switch (`0`/`false`/`off` disables it; DCR stays) | `1` |
| `AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP` | Test only: allow fetching a CIMD document over plain HTTP | `0` |
| `AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE` | Test only: allow CIMD fetches to private/loopback addresses | `0` |
| `AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS` | CIMD metadata fetch timeout in ms | `3000` |
| `AGENT_ENV_OAUTH_CIMD_MAX_BYTES` | Maximum CIMD metadata document size in bytes | `5120` |
| `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` | CIMD in-memory cache TTL in ms | `300000` |
| `AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES` | Maximum CIMD clients kept in the cache (LRU) | `100` |
| `AGENT_ENV_OAUTH_IDJAG_ENABLED` | OAuth ID-JAG token exchange kill switch (`0` removes the grants and metadata) | `0` |
| `AGENT_ENV_OAUTH_IDJAG_ISSUERS` | Trusted ID-JAG issuers (comma/space list, exact `iss`) | empty |
| `AGENT_ENV_OAUTH_IDJAG_AUDIENCE` | Expected ID-JAG `aud` | resource issuer (`<base>`) |
| `AGENT_ENV_OAUTH_IDJAG_JWKS_URL` | JWKS URL or `issuer=url` list; empty uses `<issuer>/.well-known/jwks.json` | empty |
| `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS` | Clock tolerance for `exp`/`nbf`/`iat` in seconds | `30` |
| `AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS` | Server TTL cap for issued ID-JAG tokens | `3600` |
| `AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS` | JWKS in-memory cache TTL in ms | `300000` |
| `AGENT_ENV_OAUTH_IDJAG_CACHE_MAX_ENTRIES` | Maximum JWKS entries kept in the cache (LRU) | `20` |
| `AGENT_ENV_OAUTH_IDJAG_TIMEOUT_MS` | JWKS fetch timeout in ms | `3000` |
| `AGENT_ENV_OAUTH_IDJAG_MAX_BYTES` | Maximum JWKS document size in bytes | `65536` |
| `AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP` | Test only: allow a JWKS fetch over plain HTTP | `0` |
| `AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE` | Test only: allow JWKS fetches to private/loopback addresses | `0` |
| `AGENT_ENV_OAUTH_DPOP_ENABLED` | DPoP binding for ID-JAG tokens kill switch (`0` ignores `DPoP`, issues Bearer and hides DPoP metadata) | `0` |
| `AGENT_ENV_OAUTH_DPOP_REQUIRED` | When DPoP is enabled, require a valid proof for ID-JAG exchange (`0` keeps Bearer fallback) | `0` |
| `AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS` | Maximum DPoP proof `iat` age in seconds (1–86400) | `300` |
| `AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS` | Future clock skew allowed for DPoP proof `iat` in seconds (0–3600) | `30` |
| `AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS` | Replay-cache TTL for a DPoP proof `jti` in seconds (1–86400) | `300` |
| `AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES` | Maximum serialized public `jwk` size in a DPoP proof header in bytes (128–65536) | `4096` |
| `AGENT_ENV_OTEL` | Optional OTLP/HTTP JSON export of MCP spans and metrics (`1` enables; off means zero `fetch`) | `0` |
| `AGENT_ENV_OTEL_ENDPOINT` | OTLP/HTTP collector endpoint; a base gets `/v1/traces` and `/v1/metrics` | `http://127.0.0.1:4318/v1/traces` |
| `AGENT_ENV_OTEL_SERVICE_NAME` | `service.name` resource attribute for exported telemetry | `mcp-aio` |
| `AGENT_ENV_OTEL_TIMEOUT_MS` | Timeout of one OTLP export request in ms | `1000` |
| `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED` | SEP-2848 out-of-band approval requests (`1` enables; off keeps MRTR and old refusals) | `0` |
| `AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS` | Lifetime of one out-of-band approval request in ms (1000–86400000) | `900000` |

---

## 9. REST API & SSE Streaming Overview

All operational endpoints (except `/api/health`, `/api/auth/status`, `/api/auth/claim`, `/api/auth/login`, and token-verified webhooks `/api/hooks/:slug`) require `Authorization: Bearer <token>`:

- **Auth & SSE**: `GET /api/auth/status`, `POST /api/auth/claim`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/events/ticket`, `GET /api/events?ticket=...`
- **Dojo, Orchestrator, Interaction Log & Dojo Scheduler**:
  - `GET /api/runs`, `POST /api/runs`, `GET /api/runs/:id`, `POST /api/runs/:id/cancel`
  - `GET /api/orchestrator/projects`, `POST /api/orchestrator/projects`, `PATCH /api/orchestrator/projects/:id`, `DELETE /api/orchestrator/projects/:id`, `POST /api/orchestrator/projects/:id/workstreams`, `POST /api/orchestrator/projects/:id/auto-partition`, `POST /api/orchestrator/projects/:id/contracts`, `POST /api/orchestrator/projects/:id/messages`, `POST /api/orchestrator/projects/:id/workstreams/:wsId/launch-dojo`, `POST /api/orchestrator/projects/:id/trigger-scheduled`
  - `GET /api/orchestrator/governor`, `PATCH /api/orchestrator/projects/:id/governor`, `POST /api/orchestrator/projects/:id/governor/enforce`, `POST /api/orchestrator/projects/:id/governor/restore`
  - `GET /api/collaborations`, `POST /api/collaborations`, `GET /api/collaborations/:id`, `POST /api/collaborations/:id/message`, `POST /api/collaborations/:id/cancel`
  - `GET /api/interaction-logs` (supports `?collaborationId=...&projectId=...&speaker=...&kind=...&q=...`)
  - `GET /api/dojo-scheduler/tasks`, `POST /api/dojo-scheduler/tasks`, `PATCH /api/dojo-scheduler/tasks/:id`, `POST /api/dojo-scheduler/tasks/:id/trigger`, `POST /api/dojo-scheduler/tick`, `DELETE /api/dojo-scheduler/tasks/:id`
- **Telemetry, Replay, Memory Fusion & Snapshots**:
  - `GET /api/profiler/report`, `POST /api/profiler/apply`, `POST /api/profiler/estimate-cost`
  - `GET /api/training/sessions`, `GET /api/training/checkpoints/:id/diff`, `POST /api/training/checkpoints`
  - `GET /api/inference/latency-monitor`, `POST /api/inference/latency-monitor/probe`
  - `GET /api/analytics/performance-heatmap`, `GET /api/agents/health`
  - `GET /api/snapshots`, `POST /api/snapshots`, `PUT /api/snapshots/config`, `POST /api/snapshots/:id/verify`, `POST /api/snapshots/:id/restore`
  - `GET /api/timeline/sessions`, `GET /api/timeline/sessions/:id`, `POST /api/timeline/sessions/:id/replay`
  - `GET /api/memory-fusion/graph`, `POST /api/memory-fusion/cross-pollinate`, `POST /api/memory-fusion/auto-fuse`
  - `GET /api/traces`, `GET /api/traces/prompt-optimizer`, `POST /api/traces/prompt-optimizer/optimize`, `GET /api/reflections`, `POST /api/reflections/generate`
- **Policies, Sandboxes, Skills, Evals, RAG & Infrastructure**:
  - `GET /api/policies`, `PUT /api/policies/:id`, `POST /api/policies/simulate`, `POST /api/approvals/:id/decide`
  - `GET /api/sandboxes`, `POST /api/sandboxes`, `POST /api/sandboxes/:id/run`, `GET /api/sandboxes/:id/files/read`
  - `GET /api/skills`, `POST /api/skills`, `POST /api/skills/semantic-search`, `GET /api/evals`, `POST /api/evals/suites/:id/run`
  - `GET /api/instincts?projectId=...`, `POST /api/instincts`, `POST /api/instincts/toggle` (`admin`), `POST /api/instincts/review` (`memory:read`), `DELETE /api/instincts/:id?projectId=...` (`memory:write`); opt-in project instincts (`AGENT_ENV_INSTINCTS_ENABLED=1`), `Cache-Control: no-store`, redacted responses
  - `GET /api/graph`, `POST /api/graph/search`, `GET /api/memory`, `POST /api/memory`, `POST /api/rag/search`, `GET /api/workflows`, `POST /api/workflows/:id/run`
  - `GET /api/tools/catalog`, `POST /api/tools/invoke`, `GET /api/git/status`, `GET /api/sqlite/databases`, `GET /api/automations`, `GET /api/processes`, `GET /api/browser/sessions`

---

## 10. Repository Directory Structure

```text
mcp-aio/console/                       # run every console command from here
├── server.ts                          # Express HTTP server, /mcp gateway, SSE hub & REST API
├── src/
│   ├── App.tsx                        # Operator Console shell (50 sections, eight colour themes)
│   ├── types.ts                       # Shared TypeScript contracts across UI and API
│   ├── components/                    # AuthGate, AgentProfiler & Cost Estimator, AgentDependencyGraph
│   ├── views/                         # Domain views (Orchestrator, Interaction Log, Dojo Scheduler, Dojo, D3 views…)
│   └── server/
│       ├── ai-engine.ts               # AgentRunnerManager, Eval evaluator, reflections & SSE hub
│       ├── dojo-scheduler.ts          # DojoTaskSchedulerService (persistent cron/offline background execution)
│       ├── resource-governor.ts       # Global Resource Governor (per-project token/memory throttling)
│       ├── training-sessions.ts       # Skill evolution checkpoints store & D3 trajectory analytics
│       ├── latency-monitor.ts         # Real-time tok/s, TTFT & p50/p95 model endpoint telemetry
│       ├── memory-fusion.ts           # Multi-agent knowledge namespaces & cross-pollination
│       ├── trace-prompt-optimizer.ts  # Execution trace analysis & automated prompt optimization
│       ├── batch-runner.ts            # Parallel DAG wave runner
│       ├── collab-runner.ts           # Dual-agent Alpha + Beta shared session orchestrator
│       ├── timeline-debugger.ts       # Frame-by-frame timeline reconstruction & Dojo Replay forks
│       ├── inference-router.ts        # Multi-provider Gemini / OpenAI-compatible / Anthropic router
│       ├── skill-semantic.ts          # Semantic skill vector indexing & search
│       ├── agent-health.ts            # 30-day agent health & p95 metrics aggregation
│       └── seed.ts                    # Initial workspace seeding when .agent-env is empty
├── agent-env-mcp-server/
│   └── src/
│       ├── index.ts                   # CLI stdio MCP server entry point (--check / --config)
│       ├── runtime.ts                 # UnifiedStores & McpServer factory
│       ├── prompts.ts / resources.ts  # Native MCP prompts and agentenv:// resources
│       ├── lib/                       # File locks, AES/Ed25519 crypto, profiler, vectors, tracing
│       ├── store/                     # Atomic stores (orchestrator, interaction-log, dojo-scheduler, sandboxes…)
│       └── tools/                     # Zod-validated MCP tools across 53 groups
└── tests/
    └── self-improvement.test.ts       # End-to-end unit, security & REST/MCP integration test suites
```

---

## 11. Automated Tests & Verification

The test suite boots the full platform in isolated temporary directories alongside local mock servers for AI providers and Cloudflare, verifying domain rules, cryptography, path boundaries, SQLite, RAG, Batch DAGs, Profiler, Cost Estimator, Policy Simulator, Timeline/Dojo Replay, Memory Fusion, Project Orchestrator + Governor, Agent Interaction Log, and offline Dojo Task Scheduler execution:

```bash
# Run full integration and security test suite
npm test

# TypeScript typechecking
npm run lint

# Build production frontend bundle
npm run build
```

All 88 suites pass with no API key, no network access, no Docker daemon and no browser. Provider and Cloudflare calls are answered by local stand-in servers, and every store is written to a temporary folder that is deleted afterwards. The end-to-end run also includes `tests/host-smoke.test.ts`, the real SDK client smoke over Streamable HTTP (see [docs/host-smoke.md](docs/host-smoke.md)).

Federation live checks are separate from the 88 offline suites. The nightly `.github/workflows/live-upstream.yml` workflow keeps the full DeepWiki probe. Pull requests add one bounded step: `AGENT_ENV_LIVE_UPSTREAM_PR=1` tries one public upstream once with a 5 s probe timeout and a hard 20 s step timeout, reuses a fresh cached successful probe, skips with a clear reason on a network miss or timeout, and fails only on a contract break (wrong tool shape or wrong error shape). A manual `ci.yml` dispatch forces the same step with `force_live_upstream=true` and can set `live_upstream_url` to prove the network-miss SKIP path. See [docs/upstream-probes.md](docs/upstream-probes.md).

What the suite therefore does not prove, and what stays a manual check:

- a real reply from OpenAI, Anthropic, Gemini, Ollama or another provider — the model-backed runner, reflections and semantic embeddings stay off until a key is set, and the console reports them as “not configured” instead of failing;
- a real Cloudflare Pages deploy or DNS change — those need `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
- a real Docker container for `app_*` — that needs a running Docker daemon.

---

## 12. Agent Playbooks

The MCP server ships ready-made macro prompts ("playbooks") for common tasks,
so an agent knows which tools to call and in what order. The start
instructions (`server/discover` / `initialize`) carry only the short title list
with resource URIs — the full body is read on demand, which keeps the context
small.

- `first-run` — **First run**: orient with `env_overview`,
  `env_check`, `fs_list`, `knowledge_context`, then plan with `task_add` and
  finish with `handover_save`.
- `fix-test` — **Fix a failing test**: `test_detect`, `test_run`, `test_failures`,
  `fs_grep`, `fs_read`, `fs_edit`, `test_rerun_failed`, `test_run`.
- `research-rag` — **Research with RAG**: `rag_collections`,
  `rag_index_workspace`, `rag_search`, `fs_read`, `web_fetch`,
  `mcp_booster_scan_injection`, `memory_set`.
- `deploy` — **Deploy**: `deploy_plan`, `git_status`, `git_diff`, `deploy_run`
  with `confirm: true` and `planId`, `deploy_status`.
- `triage-pr-issue` — **Triage PR/issue**: `git_status`, `git_diff`,
  `pr_prepare`, `pr_status`, `pr_checks`, `test_run`, `task_add`.
- `security-owasp` — **Security / OWASP audit**: `policy_status`,
  `sandbox_policy`, `secret_list`, `fs_grep`, `mcp_booster_scan_injection`,
  `audit_bundle`, `audit_verify`, `memory_set`.

Each playbook states the goal, 3–8 ordered steps with tool names, the
definition of done, common pitfalls, one tip and which tool replaces which
(for example `tool_search` before `tool_dispatch`, or `fs_edit` instead of
`fs_write`).

Read them on demand:

- `agentenv://playbooks` — JSON index (id, title, goal, step count, tool names).
- `agentenv://playbooks/<id>` — full Markdown playbook, e.g.
  `agentenv://playbooks/fix-test`.
- `agentenv://manual` — the manual section "Playbooks (start here for common
  tasks)".

Tests: `tests/playbooks.test.ts` (part of `npm test`) verifies that at least
six playbooks exist, every mentioned tool name resolves to `TOOL_GROUPS`, the
start instructions stay within a token budget, and a real MCP client reads the
index and every playbook. Full guide: [docs/playbooks.md](docs/playbooks.md).
