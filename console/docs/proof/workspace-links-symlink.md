# Workspace Markdown link validator symlink read — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `08178e7a`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

`validateWorkspaceLinks` in
`console/agent-env-mcp-server/src/lib/workspace-links.ts` resolved a relative
Markdown link with `resolve(dirname(file), target)`, checked only a lexical
`relative` containment, then used `existsSync` and `readFile` on that path.
A workspace symlink (`leak.md -> /tmp/outside.md`) pointing outside the root
was therefore followed and its content read for the heading-anchor check.
Reproduction before the fix:

```text
$ npx tsx /tmp/repro-links.ts
{"brokenCount":0,"broken":[]}
```

The validator returned success instead of reporting the link, after reading
an outside file through the symlink. This is the same symlink-escape class as
the earlier workspace/read-path fixes.

## 2. Fix

- `workspace-links.ts`: after the existing lexical `escapes_workspace` check,
  every target is resolved with `resolveInsideReal(rootAbs, targetAbs)`.
  A symlink component or real-path escape reports `escapes_workspace` and
  the target is not read. Existing files are checked with `existsSync`; for a
  Markdown anchor check the target is statted first and read only when it is a
  regular file no larger than `MAX_FILE_BYTES`.
- `console/tests/links-and-import-graph.test.ts`: creates an outside Markdown
  file with heading `## Secret Top`, a workspace symlink `leak.md` to it and
  a `README` link `leak.md#secret-top`; asserts the broken reason is
  `escapes_workspace` and not `missing_anchor`.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/links-and-import-graph.test.ts
PASS links-and-import-graph tests (broken file/anchor/escape, fenced ignore, hubs, orphans, cycles)
(exit 0)
$ npx tsx /tmp/repro-links.ts
{"brokenCount":1,"broken":[{"file":"README.md","line":3,"target":"leak.md#secret-top","reason":"escapes_workspace"}]}
```

## 4. Limits

Legitimate links to files inside the selected root remain unchanged; a symlink
inside the root is now refused just like other `resolveInsideReal` callers.
No thresholds, tool counts, profiles, suites or version changed.
