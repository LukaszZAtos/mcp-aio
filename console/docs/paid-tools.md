# Paid tool preflight (R116)

R116 implements gap L5 from the round 12 research
(`docs/research/round12-2026-12.md`): a price, a limit and operator consent
before a paid tool runs. There is **no wallet, no payment key and no automatic
payment** in the server. The server only quotes, checks limits, asks for a
one-time consent and reports a provider challenge as `payment_required`.

The switch is off by default (`AGENT_ENV_PAID_TOOLS_ENABLED=0`), so every
existing tool keeps its old behaviour and no tool is added to `tools/list`
(378 tools in 52 groups; gateway five entries, 2,443 measured tokens).

## Contract

- **Price metadata before the call.** A paid tool is listed in the price
  catalog (`$AGENT_ENV_HOME/paid-tools.json`, `AGENT_ENV_PAID_TOOLS_FILE`) with
  `maxAmount`, `currency`, `validUntil` and optional `validFrom` / `provider`.
  When the switch is on, `tools/list` adds `_meta.paid` to that tool with the
  maximum price, currency and validity period; the tool count does not change.
  No tool is paid unless it has a valid catalog row; an invalid row is skipped
  and a damaged file is treated as an empty catalog.
- **Limits before any request.** A call above the per-call limit
  (`AGENT_ENV_PAID_MAX_AMOUNT`), in another currency than
  `AGENT_ENV_PAID_CURRENCY`, with an expired/not-yet-valid price, or above the
  hard stop of a matching budget envelope is refused with `isError: true` and
  a stable code (`PAID_LIMIT_EXCEEDED`, `PAID_CURRENCY_MISMATCH`,
  `PAID_PRICE_EXPIRED`, `PAID_PRICE_NOT_YET_VALID`, `PAID_BUDGET_EXCEEDED`).
  The guard runs before the handler, so no network request leaves the process.
  Envelope spend is the C6 receipts plus paid calls already charged; the
  envelope rules (hard stop, degrade share) and the `budget_*` tools stay
  unchanged.
- **402 / MPP / x402 is `payment_required`.** When the provider answers with
  HTTP 402 or a payment challenge (`x402Version`, `accepts`, `payment_required`,
  `WWW-Authenticate` with x402/MPP), the tool result is an MCP error with code
  `PAYMENT_REQUIRED`. Its `payment_required` object carries the tool, amount,
  currency, maximum price, scheme, network, resource, description, expiry and
  the allowlisted `terms` from the challenge, plus `autoPay: false`,
  `paid: false` and `budgetCharged: false`. The server never pays
  automatically. A 402 does **not** consume the budget; only a successful paid
  call is recorded with `budgetCharged: true`.
- **URL-mode elicitation for paid challenges (R150, L4).** The MCP
  2026-07-28 specification forbids form mode for payment data and requires
  URL mode (`mode: "url"`, `message`, `url`). A modern client that declares
  `capabilities.elicitation.url` (`{ url: {} }` or `{ form: {}, url: {} }`)
  receives `input_required` with one `elicitation/create` in URL mode and a
  signed `requestState` when the 402/MPP/x402 challenge carries a safe
  checkout or authorization URL (`url`, `checkoutUrl`/`checkout_url`,
  `paymentUrl`/`payment_url`, `authorizationUrl`/`authorization_url`, or an
  approval/verification URI). The existing `PAYMENT_REQUIRED` payload stays in
  `structuredContent` with `autoPay: false`, and the client shows the domain
  before the user opens the page. The server never fetches the URL. Only
  `https:` URLs without userinfo and without tokens, keys or other secret
  values in the query or fragment are accepted; an optional allowlist
  (`AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS`, default empty = every HTTPS host)
  limits provider hostnames. Unsafe URLs are rejected with a clear reason and
  are never shown. Clients without `url` (form-only, no elicitation such as
  Hermes, or legacy) keep `PAYMENT_REQUIRED` with a textual `next_step`.
  Returning from the URL does not assume payment: the next call runs the
  normal preflight and needs a fresh one-time consent. The challenge URL is
  never written to receipts, traces or state.
- **Completion notification for URL mode (R158, L8).** Each URL-mode
  `elicitation/create` carries one `elicitationId` (also stored in the signed
  `requestState` as `eid`). When the modern URL-capable client answers that
  elicitation with `accept`, `decline` or `cancel`, or when its state times out,
  the server sends `notifications/elicitation/complete` with the same
  `elicitationId` once; the notification has no URL, state or secret. Clients
  without `elicitation.url` receive no notification and keep the
  `PAYMENT_REQUIRED` fallback at the URL-filter fallback. The answer still
  runs the normal preflight, so returning from the URL never pays
  automatically.
- **One-time operator consent.** A paid call needs a consent bound to the
  tool, the maximum amount, the currency, the exact parameter fingerprint
  (`paramsHash` = SHA-256 of tool, target and arguments) and the caller
  identity (hashed with SHA-256, so raw tokens never reach the file). It has a
  TTL (`AGENT_ENV_PAID_CONSENT_TTL_MS`, default 10 minutes, clamped 1 s to 7
  days) and is consumed once. A different caller (for example token B), wrong
  parameters, a wrong amount or currency, an expired consent and a used consent
  are refused with `PAID_CONSENT_REQUIRED` and the reason in the message
  (`no_consent`, `params_mismatch`, `amount_mismatch`, `currency_mismatch`,
  `expired`, `consumed`).
- **Audit without secrets or headers.** Every attempt writes one receipt with
  the tool, amount, currency, consent id and grantor, parameter fingerprint,
  hashed caller, task/agent, provider, result (`paid`, `payment_required`,
  `refused`, `error`), reason and `budgetCharged`. The receipt is appended to
  `$AGENT_ENV_HOME/paid/receipts.jsonl` (`AGENT_ENV_PAID_RECEIPTS_FILE`) and
  copied to trace event `meta.paid.receipt`. It never contains tool arguments,
  raw tokens, provider keys or header names/values.

## Environment

| Variable | Description | Default |
| --- | --- | --- |
| `AGENT_ENV_PAID_TOOLS_ENABLED` | Turn the paid preflight on (`1`/`true`/`yes`); `0` keeps every tool unchanged | `0` |
| `AGENT_ENV_PAID_TOOLS_FILE` | Price catalog with `tools.<name>.maxAmount`, `currency`, `validUntil`, optional `validFrom`, `provider` | `$AGENT_ENV_HOME/paid-tools.json` |
| `AGENT_ENV_PAID_MAX_AMOUNT` | Maximum price of one paid call in `AGENT_ENV_PAID_CURRENCY` | `1` |
| `AGENT_ENV_PAID_CURRENCY` | Currency of the per-call limit and matching budget envelopes (ISO 4217) | `USD` |
| `AGENT_ENV_PAID_CONSENTS_FILE` | Append-only one-time consents (latest line per id wins) | `$AGENT_ENV_HOME/paid/consents.jsonl` |
| `AGENT_ENV_PAID_RECEIPTS_FILE` | Append-only paid-call receipts | `$AGENT_ENV_HOME/paid/receipts.jsonl` |
| `AGENT_ENV_PAID_CONSENT_TTL_MS` | Lifetime of one consent in ms (clamped 1 s to 7 days) | `600000` |
| `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` | Comma-separated hostnames allowed in URL-mode elicitation; empty allows every HTTPS host | empty |

## Price catalog example

```json
{
  "version": 1,
  "tools": {
    "paid_search": {
      "maxAmount": 0.05,
      "currency": "USD",
      "validUntil": "2027-01-01T00:00:00.000Z",
      "validFrom": "2026-12-17T00:00:00.000Z",
      "provider": "example-pay"
    }
  }
}
```

When the switch is on, `tools/list` shows:

```json
{
  "name": "paid_search",
  "_meta": {
    "paid": {
      "maxAmount": 0.05,
      "currency": "USD",
      "validUntil": "2027-01-01T00:00:00.000Z",
      "validFrom": "2026-12-17T00:00:00.000Z",
      "provider": "example-pay"
    }
  }
}
```

## Operator consent

```bash
agent-env-mcp --paid-consent list [--tool <name>] [--all]
agent-env-mcp --paid-consent grant --tool paid_search --amount 0.05 \
  --currency USD --params <paramsHash> --caller <caller-id> --ttl 10m --by operator
```

The refusal hint prints the exact `--params` fingerprint and asks the agent to
give it to the operator. The grantor name is kept in the receipt; the raw
caller id is hashed. The same command shape works from the source tree with
`npx tsx agent-env-mcp-server/src/index.ts`.

## Budget interaction

- A successful paid call is recorded as a charged receipt, so the next call
  against the same task or agent envelope sees the spend and the hard stop can
  refuse it before the handler.
- A `payment_required` answer (402), a preflight refusal and a provider error
  carry `budgetCharged: false` and do not reduce the envelope.
- `budget_report` reads C6 receipts; paid receipts live in their own file and
  are named in the trace receipt. Full settlement, automatic top-up, invoices
  and an AP2-style signed mandate are **not** implemented; they need a product
  decision on the payment provider and settlement chain.

## Tests

The existing `console/tests/token-budget.test.ts` suite (no new suite; still
88 in the all-in-one suite) runs a simulated paid provider with no real network
and no real keys: metadata before the call and the unchanged tool count;
over-limit envelope and per-call limit send no request; 402/x402 becomes
`payment_required` with terms and `autoPay: false`; a 402 does not charge the
budget while a successful call does; missing consent, retry after grant,
one-time use, TTL expiry, wrong parameter fingerprint, token A/B separation;
runtime refusal before the handler, trace receipt and switch-off
compatibility; and no raw token, key, argument or header data in consents,
receipts or the payment response. R150 adds URL-mode checks in
`console/tests/execution-security.test.ts` and `console/tests/mcp-apps.test.ts`
(same 88 suites): URL-only clients get `input_required` with `mode: "url"`
and one `elicitationId`, accepted/declined answers send one
`notifications/elicitation/complete` with the same id and no URL, timeout sends
it once, and clients without `url` get no notification;
form-only and no-elicitation clients keep `PAYMENT_REQUIRED` with `next_step`,
HTTP/credential/query-token/allowlist failures fall back without showing the
URL, a resumed call needs a fresh consent, and audit/state/trace files contain
no secrets or challenge URLs.
