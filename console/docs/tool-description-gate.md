# Tool description approval gate (R550)

A new or changed tool description is a supply-chain change. R550 scans every
registered description at startup and on the fly, records an alert, and in
enforce mode blocks the tool until an operator explicitly approves the
description after reviewing the full invocation parameters.

## Scanner

`console/agent-env-mcp-server/src/lib/tool-description-guard.ts` combines:

- the existing poisoning scanner (instruction override, cross-tool calls,
  exfiltration, secret requests, embedded URLs/paths, hidden HTML comments);
- hidden characters from `scanDiscoveryHiddenText` (zero-width, bidi controls,
  Unicode tag characters, variation selectors, controls);
- `detectUntrustedSignals` (multilingual and split-word prompt injection,
  base64-encoded injection, fake chat/tool JSON);
- a homoglyph check for Latin words mixed with Cyrillic/Greek lookalikes or
  confusable characters;
- an obfuscation check for escape-heavy descriptions.

Every description gets a SHA-256 hash and a list of findings
(`class`, `severity`, `reason`).

## Store and lifecycle

`console/agent-env-mcp-server/src/store/tool-description-gate.ts` stores
`$AGENT_ENV_HOME/tool-description-gate.json`:

- the first full catalogue registration seeds the approved baseline (397 clean
  tools at 0.1.75) and sets `bootstrapped: true`;
- a later unseen tool creates a `new` pending record and a `new_tool` alert; a clean new tool is allowed with the alert, a suspicious new tool is blocked;
- a changed description creates a `changed` (or `suspicious`) pending record, a
  `description_changed` alert and a `suspicious_description` alert when findings
  are high severity; it blocks calls until explicit approval;
- a blocked call records the full invocation arguments, session, token, agent
  and time on the pending record; the refusal body
  (`TOOL_DESCRIPTION_APPROVAL_REQUIRED`) also carries the full arguments;
- approval records the new hash/description and removes the pending record;
  rejection records the alert and leaves the tool blocked.

Mode:

- `enforce` (default): a pending description blocks every call;
- `log-only`: the call runs, the `log_only_would_block` alert is recorded and
  the structured log line is written (AWS AgentCore observe pattern).

Mode can be set with `PUT /api/tool-description-gate/config` (`{ "mode":
"enforce" | "log-only" }`) or overridden with the
`AGENT_ENV_TOOL_DESCRIPTION_GUARD` environment variable. Changes are written to
the configuration audit trail.

## API and console

| Method and path | Purpose |
| --- | --- |
| `GET /api/tool-description-gate` | Status: mode, approved count, pending descriptions with findings and full `invocation.arguments`, recent alerts. |
| `POST /api/tool-description-gate/approve` | Body `{ tool, note? }`; approves the pending description. |
| `POST /api/tool-description-gate/reject` | Body `{ tool, note? }`; rejects the pending description. |
| `PUT /api/tool-description-gate/config` | Body `{ mode }`; switches enforce / log-only. |

`console/src/components/ConfigAuditPanel.tsx` (lazy, in the Approvals and
policies view) shows pending descriptions, findings, the new and previous
description, the full invocation parameters in a readable JSON block, approve
and reject buttons, alerts and the mode toggle.

Tests: `tests/tool-description-gate.test.ts`. Proof:
`console/docs/proof/r550-audit.md`.
