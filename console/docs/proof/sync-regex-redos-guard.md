# Synchronous regex ReDoS guard (`fs_grep`, tool hooks, artifact grep) — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `5e902faf`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

Several server paths evaluated a user- or config-supplied regular expression
synchronously on the Node event loop without a timeout:

- `fs_grep` with `regex: true` (`console/agent-env-mcp-server/src/tools/workspace.ts`)
  called `new RegExp(args.pattern)` with only the 300-character z.string bound
  and ran it against up to 600 files / 512 KiB each.
- declarative tool hooks (`console/agent-env-mcp-server/src/lib/tool-hooks.ts`)
  compiled `when.argPattern` (operator-provided through `/api/hooks`, not a
  syntax-validated pattern) and tested it on every matching tool call.
- artifact grep (`console/agent-env-mcp-server/src/store/artifacts.ts`) had a narrower local heuristic that did
  not cover overlapping alternatives or backreferences.

Classic catastrophic backtracking remains unbounded: `node -e` with
`new RegExp('^(a+)+$').test('a'.repeat(8000)+'b')` did not finish within 3 s
(exit 124).

## 2. Fix

- New `console/agent-env-mcp-server/src/lib/regex-safety.ts` exports
  `unsafeRegexPatternReason(pattern)` and `MAX_SYNC_REGEX_PATTERN_CHARS = 200`.
  It rejects:
  - patterns longer than 200 characters;
  - backreferences (`\1`..`\9`);
  - repeated quantifiers (`++`, `**`, `??`);
  - quantified groups containing a quantifier (`(a+)+`, `(\w*)*`, `(?:a+)+`);
  - quantified groups with overlapping alternatives (`(a|aa)+`, `(?:foo|foobar)+`).
- `console/agent-env-mcp-server/src/tools/workspace.ts`: `fs_grep` regex mode calls the guard first and returns
  an `isError` result `RegExp pattern rejected due to ReDoS risk (...)` before
  compiling the pattern.
- `console/agent-env-mcp-server/src/lib/tool-hooks.ts`: unsafe `argPattern` rules fail open like invalid regexes,
  with a `ruleErrors` entry `Unsafe argPattern regular expression (...; fail-open).`
- `console/agent-env-mcp-server/src/store/artifacts.ts`: replace the local `isUnsafeRegexPattern` helper with the
  shared guard so artifact grep covers the same classes (existing ReDoS test
  still expects a 400 error).

The `/api/utils/run` `regex_test` path keeps its worker with a hard 250 ms
timeout (commit `86089fff`), which remains the backstop for patterns that are
syntactically complex but slip past static heuristics.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/multi-workspace.test.ts
PASS multi-workspace tests
(exit 0)
$ cd console && npx tsx tests/tool-hooks.test.ts
PASS tool-hooks tests (pre block, post observe receipt, fail-open regex, persistence, delete)
(exit 0)
```

Helper behaviour:

```text
$ cd console && npx tsx -e "import { unsafeRegexPatternReason } from './agent-env-mcp-server/src/lib/regex-safety.ts'; for (const p of ['(a+)+$','(a|aa)+$','(a)\\1+','a**','mcp-[0-9]+','foo|bar']) console.log(p, '=>', unsafeRegexPatternReason(p))"
(a+)+$ => nested quantifiers are not allowed
(a|aa)+$ => overlapping alternatives under a quantifier are not allowed
(a)\1+ => backreferences are not allowed
a** => repeated quantifiers are not allowed
mcp-[0-9]+ => null
foo|bar => null
```

New regression assertions: `multi-workspace.test.ts` calls `fs_grep` with
`{ pattern: '^(a+)+$', regex: true }` and asserts `isError === true` plus
`/ReDoS/`; `tool-hooks.test.ts` evaluates an unsafe hook rule and asserts
`decision === 'allow'` and a `ruleErrors` entry matching `/Unsafe argPattern/`.

## 4. Limits

Static pattern analysis is a heuristic first line, not a proof of linear time;
it deliberately rejects common catastrophic shapes and lets complex but
benign patterns through. Any path with a strict latency requirement should run
in a worker with a timeout (as `/api/utils/run` does). No thresholds, tool
counts, profiles, suites or version changed.
