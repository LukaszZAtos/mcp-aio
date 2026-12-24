# Repeated quantified atom ReDoS guard gap — proof

Date: 2026-12-24. Repository: `mcp-aio`, branch `main`, based on `dfb5b24d`.
Console version unchanged (`0.1.75`); this fix adds no tools (397 tools in 53
groups on current main).

## 1. Problem

The shared synchronous regex guard added in `5923e7e4` rejected groups with
nested quantifiers, overlapping alternatives and repeated quantifier tokens,
but did not reject adjacent quantified atoms outside groups. These patterns
pass `unsafeRegexPatternReason` (returned `null`) and hang `RegExp.test` on a
plain string:

```text
$ for p in 'a*a*a*a*a*a*b' '.*.*.*.*.*X' 'a{1,1000}a{1,1000}a{1,1000}b'; do
    timeout 3s node -e "console.log(new RegExp(process.argv[1]).test('a'.repeat(5000)+'c'))" "$p"
  done
PATTERN a*a*a*a*a*a*b      -> EXIT:124
PATTERN .*.*.*.*.*X        -> EXIT:124
PATTERN a{1,1000}a{1,1000}a{1,1000}b -> EXIT:124
```

That left `fs_grep` regex mode, declarative tool hooks and artifact grep
exposed to catastrophic backtracking despite the guard.

## 2. Fix

`console/agent-env-mcp-server/src/lib/regex-safety.ts`:

- added `parseRegexAtom` / `parseRegexQuantifier` /
  `overlappingQuantifiedRunReason`, called from `unsafeRegexPatternReason`
  before the group checks;
- treats `*`, `+`, `{n,}`, `{m,n}` with `n > 1` as risky; skips lazy `?`
  suffixes; ignores finite `?`/`{1}` quantifiers;
- flags a run only when two adjacent risky quantified atoms can overlap:
  identical atom, either side `.`, or two character classes;
- ordinary patterns remain accepted: `mcp-[0-9]+`, `foo.*bar.*baz`,
  `\s*\w+` all return `null`, as do the existing accepted cases.

Provider paths use the same helper (`fs_grep` in `console/agent-env-mcp-server/src/tools/workspace.ts`,
`console/agent-env-mcp-server/src/lib/tool-hooks.ts`, `console/agent-env-mcp-server/src/store/artifacts.ts`).

Regression in `console/tests/multi-workspace.test.ts`: after the existing
`^(a+)+$` assertion, loops over `a*a*a*a*a*a*b`, `.*.*.*.*.*X` and
`a{1,1000}a{1,1000}a{1,1000}b` with `fs_grep` `regex: true` and asserts
`isError === true` and `/ReDoS/`.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx -e "import { unsafeRegexPatternReason } ..."
a*a*a*a*a*a*b => repeated overlapping quantified atoms are not allowed
.*.*.*.*.*X => repeated overlapping quantified atoms are not allowed
a{1,1000}a{1,1000}a{1,1000}b => repeated overlapping quantified atoms are not allowed
mcp-[0-9]+ => null
foo.*bar.*baz => null
\s*\w+ => null
^(a+)+$ => nested quantifiers are not allowed
(a|aa)+$ => overlapping alternatives under a quantifier are not allowed
(a)\1+ => backreferences are not allowed
a** => repeated quantifiers are not allowed
$ cd console && npx tsx tests/multi-workspace.test.ts
PASS multi-workspace tests
(exit 0)
$ cd console && npx tsx tests/tool-hooks.test.ts
PASS tool-hooks tests (pre block, post observe receipt, fail-open regex, persistence, delete)
(exit 0)
$ cd console && npx tsx tests/rdap-and-data-utils.test.ts
PASS rdap-and-data-utils tests (RDAP domain/IP/SSRF, csv_to_json, json_to_csv, yaml_to_json, ip_cidr, regex timeout)
(exit 0)
```

## 4. Limits

The scanner is a heuristic: overlap detection for escapes/classes other than
identical atoms is conservative, and `/api/utils/run` keeps its worker 250 ms
timeout as the hard backstop. No thresholds, tool counts, profiles, suites or
version changed.
