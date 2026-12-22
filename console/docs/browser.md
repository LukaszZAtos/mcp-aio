# Browser inspection and accessibility snapshot

`browser_inspect` reads an active local Chromium session. The default text
mode and the `mode: "aria"` accessibility snapshot mode share the same
`data-mcp-ref` element ref path used by `browser_click`, `browser_type` and
`browser_select`.

## Default text mode

Omit `mode` (or pass `mode: "text"`) to keep the existing response unchanged:
`url`, `title`, `text`, `markdown`, `truncated`, viewport and scroll fields,
console and network counts, `interactiveElements` with `@eN` refs and bounding
boxes, and optional screenshot data when requested by an internal caller.
`maxChars` defaults to 8000 and caps `text` and `markdown`.

Use text mode when you need the raw visible text or Markdown.

## Accessibility snapshot mode

Pass `mode: "aria"` to return a bounded accessibility tree with `role`,
`name`, `state`, `depth` and a stable `@eN` ref for each actionable node.

```json
{
  "sessionId": "bs_example",
  "url": "https://example.test/checkout",
  "title": "Checkout",
  "mode": "aria",
  "width": 1280,
  "height": 800,
  "preset": "desktop",
  "scrollY": 0,
  "scrollHeight": 900,
  "canGoBack": false,
  "canGoForward": false,
  "truncated": false,
  "truncation": null,
  "aria": {
    "nodeCap": 200,
    "maxChars": 8000,
    "totalNodes": 23,
    "returnedNodes": 23,
    "nodes": [
      { "ref": null, "role": "heading", "name": "Checkout", "state": { "level": 1 }, "depth": 1 },
      { "ref": "@e3", "role": "textbox", "name": "Email address", "state": { "disabled": false, "required": true, "readonly": false }, "depth": 2 },
      { "ref": "@e8", "role": "button", "name": "Place order", "state": { "disabled": false }, "depth": 2 }
    ]
  }
}
```

Pick aria mode when you need structured element refs and do not need the raw
visible text or a vision model. Keep text mode when the raw page copy matters.
Static paragraphs and non-semantic layout containers are not nodes in this
DOM-derived semantic tree.

### Inputs

- `mode`: `"text"` (default) or `"aria"`.
- `selector`: optional CSS container; the tree starts at that element.
- `maxNodes`: aria mode node cap, 1 to 400, default 200.
- `maxChars`: text mode text/Markdown cap, or aria mode serialized response
  cap, 500 to 50000, default 8000.

### Roles, names, states and refs

- Roles come from explicit `role` attributes and implicit HTML semantics:
  landmarks, headings, links, buttons, fields, lists, tables, images, status
  and progress nodes. `role="none"` and `role="presentation"` elements are
  skipped.
- Names use `aria-labelledby`, `aria-label`, associated labels, button/link
  text, `alt`, `title`, `placeholder`, field `name` or heading/list text.
- State can include `disabled`, `checked`, `expanded`, `selected`, `pressed`,
  `required`, `readonly`, `focused` and heading `level`.
- Actionable nodes receive `ref` values from `@e1` upward in tree order and
  the DOM element gets the same `data-mcp-ref` attribute. Non-actionable
  nodes carry `ref: null`. Hidden, `aria-hidden="true"` and `inert` subtrees are
  skipped.
- Any later `browser_inspect` or action call clears and reassigns refs, as the
  existing text inspect path already does. Refs returned by aria mode are found
  by the existing `[data-mcp-ref="@eN"]` lookup used by `browser_click`,
  `browser_type` and `browser_select`.

### Truncation is never silent

When `maxNodes` is reached or `maxChars` would be exceeded, the result keeps the
nodes that fit and sets:

- `truncated: true`
- `truncation.reason`: `"node_cap"`, `"max_chars"` or
  `"node_cap_and_max_chars"`
- `truncation.omittedNodes`: count of omitted accessibility nodes
- `truncation.note`: one plain sentence with the cap, counts and returned nodes
  (for example `Truncated: node cap of 6 reached; 17 of 23 accessibility nodes
  omitted (6 returned).`)
- `aria.totalNodes` and `aria.returnedNodes` for the same counts.

When neither limit is hit, `truncated` is `false` and `truncation` is `null`.

## Proof and tests

Real local fixture run and measured token/char comparison:
`console/docs/proof/r455-aria-snapshot.md` and
`console/tests/fixtures/r455-aria-fixture.html`.

Offline checks live in `console/tests/browser-probe.test.ts` (part of
`npm test`, 88 suites stay 88): jsdom evaluation of the same fixture page,
role/name/state/ref checks, hidden node exclusion, selector scoping, node cap,
`maxChars`, combined cap note, default text response shape and tool routing.
