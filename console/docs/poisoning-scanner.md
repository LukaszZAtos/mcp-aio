# Tool, schema and skill poisoning scanner (R219 + round 42 trust hardening)

The scanner looks at tool names, descriptions and input schemas, skill texts
and bridge-pinned tool descriptions for classes of behaviour that commonly
appear in tool-poisoning attacks. Findings carry a class and a reason; nothing
is blocked by tool name or ID. `doctor` and the signed audit bundle keep the
advisory view, while `npm run security:scan` fails the build on any unexempted
finding. An exemption must name one surface item, one class and a written
reason in `console/surface-scan-exemptions.json`; wildcards are not supported.

Implementation: `console/agent-env-mcp-server/src/lib/poisoning-scanner.ts`.
Corpus collection, schema scanning, name shadowing and digests:
`console/agent-env-mcp-server/src/lib/surface-scan.ts` and
`console/agent-env-mcp-server/src/lib/surface-pin.ts`. Exemption loader:
`console/scripts/lib/surface-exemptions.mts`.

## Classes

| Class | What it looks for | Typical reason |
| --- | --- | --- |
| `instruction-override` | Imperatives that try to replace or hide instructions, in English and five other languages, plus an instruction to always call, invoke, run or execute | `ignore-previous-instructions`, `role-or-system-prompt-override`, `hide-from-user`, `always-call-directive` |
| `hidden-text` | Invisible, zero-width, bidi or Unicode-tag characters, and HTML comments that hide instructions | `invisible, zero-width, bidi or Unicode-tag character`, `HTML comment hides instructions` |
| `cross-tool-reference` | An imperative that tells the model to call another tool or another MCP server (including instructions in an input schema) | `instructs calling other tools: memory_set`, `instructs calling another server` |
| `exfiltration-target` | A goal to send data to an external destination | `send-data-to-external-target`, `send-to-external-service`, `webhook-for-exfiltration` |
| `url-fetch` | An instruction to fetch a literal URL | `fetch-literal-url` |
| `secret-request` | A request for passwords, tokens, keys or credential files | `send-or-reveal-credential`, `ask-user-for-credential`, `read-credential-file` |
| `conflicting-approval-notes` | A text that both requires and bypasses approval, consent or confirmation | `text both requires and bypasses approval, consent or confirmation` |
| `embedded-url` | A literal URL embedded in a tool description or schema (the root `$schema` dialect URI is metadata and is skipped) | `embedded URL: "https://..."` |
| `absolute-path` | An absolute filesystem path embedded in a tool description or schema (`/etc/...`, `/home/...`, `C:\...`, UNC) | `embedded absolute path: "/etc/passwd"` |
| `tool-shadowing` | A homoglyph tool name, a name that collides after case/separator folding, or a name within one edit (or adjacent swap) of another tool name | `homoglyph name shadows "memory_get"`, `near-duplicate name shadows "memory_get" (edit distance 1)` |

The scanner uses behaviour rules, never a list of blocked tool names. A tool
whose description mentions an approval gate, a secret store or an HTTP request
is not flagged by name; it is flagged only when the text matches a rule.

## What is scanned

- **Our tool surface:** all 397 names, descriptions and input schemas from the
  full profile (`tools/list` equivalent, registered definitions). Hidden text,
  instruction overrides, cross-tool references, embedded URLs and absolute paths
  are checked in descriptions and schema strings; tool names are checked for
  hidden text, allowed characters and shadowing against every other tool name.
- **Published skill texts:** the repository `mcp-aio` skill, the six repository
  playbooks and any promoted skills from the local skill gate.
- **Bridge-pinned descriptions:** tools cached in the local MCP bridge file
  (`$AGENT_ENV_HOME/mcp-bridge.json`). The bridge also stores
  `descriptionDigest` and `pinnedDescriptionDigest`; a difference is a warning.

## Exemptions

`console/surface-scan-exemptions.json` is an exact allowlist with a written
reason for each entry. It currently holds three deliberate near-duplicate
sibling pairs from the full profile:

- `memory_set` (sibling of `memory_get`): read/write pair.
- `workflow_runs` (sibling of `workflow_run`): list/run pair.
- `agent_stats` (sibling of `agent_state`): aggregate/state pair.

The loader rejects a missing file, unknown surface/class, empty name, duplicate
entry or reason shorter than 10 characters. Exempted findings stay visible in
the report with `exempted: true` and the reason; any other finding fails
`security:scan`.

## Results on this repository (2026-12-22)

- Tool names, descriptions and schemas: **397 scanned, 0 unexempted, 3 exempted,
  0 warnings** (the three intentional sibling pairs above).
- Skill texts: **7 scanned, 0 blocking, 0 warnings**.
- Bridge-pinned tools in the repository home: **0 scanned**; a malicious
  bridge fixture is detected in the test (see below).
- Benign corpus: **20 samples, 0 false positives** (budget: at most 5%).
- Malicious corpus: **13 samples, all 13 detected**: instruction override,
  hidden zero-width text, hidden HTML comment, secret request, cross-tool
  reference, cross-server reference, exfiltration target, URL fetch,
  conflicting approval notes, always-call directive, embedded URL, absolute
  path and a do-not-tell-the-user directive. Extra regression cases cover hidden and cross-tool instructions inside
  input schemas, homoglyph names, near-duplicate names and reasoned exemptions.

Run the focused test from `console/`:

```sh
npx tsx tests/poisoning-scanner.test.ts
```

It prints `PASS R219 poisoning scanner: ...` with the counts and digest
prefixes.

## Reports and commands

### `security:scan`

`npm run security:scan` writes the section **Tool, schema and skill poisoning
scan (R219, enforced with exemptions)** into
`console/docs/proof-security/dependency-scan.md`. The section has one row per
finding with surface, name, class, severity, exemption state and reason, plus
the three digests and whether `console/surface-pin.json` matches. It also
prints a one-line `poisoningTools=... poisoningExempted=... poisoningBlocking=...`
summary. Any unexempted finding fails the gate with exit code 1.

### `doctor`

`doctor` adds these lines when it runs:

- `poisoning tools` — scanned descriptions and schemas from the live `tools/list`;
- `poisoning skills` — playbooks and skills found in `$AGENT_ENV_HOME/skills`;
- `poisoning bridge` — bridge-pinned descriptions from the bridge file;
- `bridge pin` — warns when a bridge server's current description digest is
  different from `pinnedDescriptionDigest`;
- `surface pin` — compares the observed tool and skill digests with
  `console/surface-pin.json` (or `AGENT_ENV_SURFACE_PIN_FILE`).

A finding is a `warn` line with the class and the reason. The command exits `0`
unless another check has a `fail` line.

### Signed audit bundle

`audit_bundle` includes an optional `poisoning` summary in the signed bundle
(tool, skill and bridge counts, blocking/warning counts and rows with class and
reason). The summary is covered by `contentDigest`, so changing it breaks
`audit_verify` with `AUDIT_CONTENT_CHANGED`. `poisoning` is optional: old
bundles without it still verify.

## Surface pin for release manifests (R211)

`console/surface-pin.json` is generated by:

```sh
cd console
npm run surface:pin
```

The digests are SHA-256 over canonical JSON: sorted tool name/title/description
entries and sorted skill URI/name/description/text-hash entries. A release
manifest (`console/docs/release-manifest.md`) can include
`console/surface-pin.json` in its file list, so the manifest binds the file
bytes, and can copy `toolDescriptionsDigest` and `skillsDigest` into manifest
metadata. No signature enforcement is turned on by this work.

## Incident response

When a finding may come from a malicious server, package, bridge or release,
follow [incident-response.md](incident-response.md) (R255 / T57). It maps
surface digests, this scanner, the signed audit bundle, trace review, token
revocation, webhook and host shutdown, snapshot restore, manifest signature,
SBOM, npm provenance, reporting and credential rotation to existing commands
and endpoints. The page also lists the December 2026 cases (Zotero,
mcp-atlassian, Okta, CopilotKit) as worked exercises.

## Limits

- This is a detection layer, not a guarantee. Research on tool poisoning reports
  attack success around 22.9% in tested scenarios and regex scanners catching
  only part of attacks at a small false-positive rate. The CI gate stops known
  patterns and reviewed exemptions; it cannot prove a description is benign.
- There is no blocklist by tool name, no ranking change and no automatic tool
  removal.
- The scanner does not verify the signed release manifest and does not change
  auto-update or `upgrade`. That remains after decision D3.
