# Public site demo: dry-run and description/metadata gate (R584)

The product page has a lazy `#demo` section (`src/sections/Demo.tsx` backed by
`src/demo-data.ts`) that shows the dry-run preview and the description/metadata
gate without a backend, account, network call, cost or side effect.

## What the demo does

- **Tool selection**: three representative tools (`memory_list`, `file_write`,
  `http_request`) with their schema fields, required flags and agent-facing
  descriptions.
- **Arguments**: an editable JSON object pre-filled with a valid sample; the
  reset button restores the sample.
- **Validation**: JSON parse, JSON object check, required fields, types,
  string length bounds, number bounds, regex pattern, enum values and
  undeclared fields. Validation runs before any preview and returns localized
  messages.
- **Dry-run response**: `tools/call` preview with `ok`, `dryRun: true`,
  `executed: false`, `network: false`, `sideEffects: false`, parsed arguments
  and an MCP-shaped `content` response. Invalid arguments return an error
  response and still execute nothing.
- **Description/metadata gate (R581/R582)**: compares the baseline definition
  with a candidate definition over title, description, annotations and
  input/output schemas. A changed definition hash blocks until the visitor
  clicks the simulated approval button; changed fields (`description`,
  `annotations`, `inputSchema` for `memory_list`) and the metadata scan findings
  (hidden character, injection pattern, annotation/description contradiction)
  are shown. The scan stays advisory, like on the server.
- **Simulated approval**: stores the candidate hash in component state only
  (this tab, nothing saved). It does not call any endpoint and does not approve
  anything on a real server.

## Guarantees

- No network: no `fetch`, `XMLHttpRequest`, WebSocket or beacon in the section
  or its data module.
- No account: the section renders with the page language provider alone and
  needs no login, token or cookie.
- No cost and no side effects: no tool executes, no file changes, no secret is
  stored, nothing is written to `localStorage` or `sessionStorage`.
- Deterministic: the demo digest is a local FNV-1a 64-bit canonical JSON hash,
  not a production security hash; the same definition always gives the same
  digest.
- Six languages: `en`, `pl`, `de`, `es`, `fr`, `uk` copy lives under `demo` in
  `src/i18n/copy/lazy-*.ts`; Polish uses non-breaking spaces, Polish quotes and
  plural forms for changed fields, scan findings and character counts.
- Accessible: labelled select/textarea, native buttons, `aria-live` result
  panel, keyboard operable, no motion dependency.

## Tests

`console/tests/r584-public-demo.test.ts` (in the console test plan) checks:

1. dry-run has no side effects, validates arguments and is deterministic;
2. the gate blocks an unapproved changed definition and allows it only after
   approval of the candidate hash, with advisory scan findings;
3. the section renders and works without an account or network, including the
   invalid-JSON, blocked, approve and allowed states;
4. all six languages have the same complete copy shape, translated titles,
   Polish typography and plural forms.
