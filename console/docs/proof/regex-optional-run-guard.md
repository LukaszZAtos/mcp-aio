# Repeated optional quantifier ReDoS guard gap — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `af2526c8`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

The shared synchronous regex guard treated `?` and `{0,1}` as non-risky and
did not include `?` in the nested-quantifier group check. These patterns
passed `unsafeRegexPatternReason` with `null` and hung `RegExp.test` on a
plain string:

```text
$ node -e "new RegExp(process.argv[1]).test('a'.repeat(28)+'c')" 'a?a?...a?b'
EXIT:124 (3 s timeout)
$ npx tsx -e "unsafeRegexPatternReason('(a?){20}b')"
null
```

The 28-optional-atom form has exponential backtracking when the literal after
the run does not match. Affected the same synchronous paths: `fs_grep` regex
mode, declarative tool hooks and artifact grep.

## 2. Fix

`console/agent-env-mcp-server/src/lib/regex-safety.ts`:

- `parseRegexQuantifier` now reports `optional` (`?`, `{0,1}`) separately from
  `risky` (`*`, `+`, unbounded/`n>1` `{m,n}`);
- `overlappingQuantifiedRunReason` rejects a repeated optional quantifier on
  the same atom (`a?a?`, `a{0,1}a{0,1}`) as well as existing risky adjacent
  overlapping atoms;
- nested-quantifier regex now includes `?` inside the group
  (`(a?){20}`, `(a|b?)+`);
- ordinary patterns remain accepted: `a?b?`, `.*a?`, `\s*\w+`,
  `mcp-[0-9]+`, `foo.*bar.*baz`.

Regression extends the `unsafePattern` list in
`console/tests/multi-workspace.test.ts` with the 28-optional-atom pattern and
`(a?){20}b`; the safe list remains asserted.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx -e "import { unsafeRegexPatternReason } ..."
a?a?...a?b => repeated optional quantified atoms are not allowed
(a?){20}b => nested quantifiers are not allowed
a?b? => null
.*a? => null
mcp-[0-9]+ => null
foo.*bar.*baz => null
\s*\w+ => null
^(a+)+$ => nested quantifiers are not allowed
$ cd console && npx tsx tests/multi-workspace.test.ts
PASS multi-workspace tests
(exit 0)
$ cd console && npx tsx tests/tool-hooks.test.ts
PASS tool-hooks tests (pre block, post observe receipt, fail-open regex, persistence, delete)
(exit 0)
```

## 4. Limits

Static analysis remains a heuristic; `/api/utils/run` keeps its worker 250 ms
timeout as the hard backstop. No thresholds, tool counts, profiles, suites or
version changed.
