# Edit replacement text literal — proof

Date: 2026-12-26. Repository: `mcp-aio`, branch `main`, based on `91903e6c`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

Two exact-match editors called `String.prototype.replace(string, string)` with
user-supplied replacement text:

- `fs_edit` in `console/agent-env-mcp-server/src/tools/workspace.ts`:
  `existing.replace(args.oldText, args.newText)`.
- `fuzzyPatchFile` exact branch in
  `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts`:
  `sourceContent.replace(input.targetBlock, input.replacementBlock)`.

JavaScript interprets `$&`, `$$`, ``$` ``, `$'` and `$n` in the replacement
string when the pattern is a string. Editing a file to insert literal `$&` or
`$$` therefore injected the matched old text, a literal `$`, or the text after
the match instead of the requested bytes. `replaceAll` used `split`/`join` and
was already literal.

## 2. Fix

- `fs_edit`: locate the match with `indexOf` and splice
  `existing.slice(0, matchIdx) + args.newText + existing.slice(matchIdx + args.oldText.length)`.
- `fuzzyPatchFile`: use the already computed `beforeOffset` and splice around
  `input.targetBlock` the same way.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/multi-workspace.test.ts
PASS multi-workspace tests
(exit 0)
$ cd console && npx tsx tests/efficiency-integrity.test.ts
PASS empty efficiency metrics, legacy demo removal, real usage preserved after restart, bounded workspace reads, R451 grounding checks
(exit 0)
```

Both suites include a file whose replacement text contains `$&`, `$$`, `$1`
and ``$` `` and assert exact byte-for-byte content.

## 4. Limits

Only exact single-match replacement changed; `replaceAll` semantics and matching
rules are unchanged. No thresholds, tool counts, profiles, suites or version
changed.
