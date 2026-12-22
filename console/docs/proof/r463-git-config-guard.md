# R463 / T188 git config guard — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, console version `0.1.75`.

Round 41 task **T188 / R463** adds an always-on, read-only `repoConfigRisk`
block to the existing `git_status` result. It adds **0 MCP tools**: the `full`
profile stays 388 entries, `coding` stays 40, all 7 profiles and 88 suites stay
unchanged. It changes `tools/list` bytes, the tools snapshot, profile token
cost, the capability map, the surface pin and the 7 prefix hashes on purpose.
Version, thresholds, budgets, memory, site UI/copy, publish steps and tags stay
unchanged.

## 1. Deliverables

- `console/agent-env-mcp-server/src/git/service.ts`: bounded, read-only
  `repoConfigRisk` parser and report in `GitService.status()`. It reads
  `.git/config`, `.gitmodules`, root `.gitattributes` (to match risky filter or
  diff names from config) and executable `.git/hooks/` file names. No network,
  no writes, no Git config commands, and no execution of reported commands.
  Includes are reported, not followed.
- `console/agent-env-mcp-server/src/tools/git.ts` and
  `console/agent-env-mcp-server/src/lib/tool-surface.ts`: updated `git_status`
  description says it reports only and does not fix or run the reported keys;
  annotations stay `readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: false`.
- `console/agent-env-mcp-server/src/lib/capabilities.ts`: capability-map copy
  for the git group updated; generated map refreshed.
- `console/tests/execution-security.test.ts`: focused T188 tests in the
  existing suite (88 suites stay 88): risky keys with file, line, masked value
  and risk text; `.gitmodules`, `.gitattributes` and hook findings; includes not
  followed; fake marker script never runs; URL/helper/short passwords masked;
  finding and character caps; clean repository with no false alarms; definition
  and annotations. The same test calls the real `git_status` handler and
  `GitService.status()`.
- `console/docs/security.md` and `console/docs/untrusted-content.md`: report
  contract, key list, masking, caps, report-only semantics and proof link.
- `console/CHANGELOG.md`: one `Unreleased` entry.
- `console/docs/research/round41-2026-12.md`: T188 marked landed; round 41
  landed count updated to 1.
- Regenerated artifacts: `tools-snapshot.json`, `profile-token-cost.md`,
  `src/profile-token-cost.generated.json`, `context-cost-prefix-hashes.json`,
  `context-cost-model.md`, `tool-discovery.md`, `README.md` profile table,
  `capability-map.md`, `host-schema-scan.md`, `surface-pin.json`, facts/site
  generated data, `src/build-id.ts`, security scan report, `eval.json`,
  `eval.md` and `tool-discovery.md` after the deliberate TOOLS/LIST change.

## 2. Tool contract

- Name stays `git_status`; input schema stays an empty object; 0 new tools.
- Actual wire description after the tool-surface rule:

  `Return Git status plus repoConfigRisk, a read-only report of risky Git config keys; it reports only and does not fix or run them. When to use: read data; not other tasks (use tool_search). Returns: outputSchema. Side effects: read-only. Retry safety: safe_read_only.`

- Annotations: `readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: false`.
- New result field: `repoConfigRisk` with `findings`, `count`,
  `totalFindings`, `omittedFindings`, `truncated`, `truncatedReason`,
  `maxFindings: 40`, `maxValueChars: 160`, `reportOnly: true`,
  `writes: false`, `executes: false`, `fixes: false` and `note`.
- Each finding has `key`, `value`, `file`, `line` (or `null` for a hook) and a
  short `risk` line.
- Reported config keys: `core.fsmonitor`, `core.sshCommand`, `core.pager`,
  `core.editor`, `core.hooksPath`, `core.attributesFile`, shell `alias.*`
  (`!`), `include.path`, `includeIf.*.path`, `url.*.insteadOf` /
  `pushInsteadOf`, `credential.helper` (and URL-scoped helpers),
  `filter.*.clean`/`smudge`/`process`, `diff.*.textconv`/`command`,
  `diff.external`, `gpg.program`, `lfs.*` helpers, `remote.*.url`/`pushurl`
  with `ext::`, shell `submodule.*.update`, `submodule.*.url` with `ext::` or
  embedded credentials, `merge.*.driver`, `mergetool.*.cmd`, `safe.directory`
  and present executable hook files.
- Bounds: 40 findings, 160 characters per key or value, 2,000 scanned config
  entries and 512 KiB per file. When a bound is hit, `truncated` is `true` and
  `truncatedReason` names what was cut.
- Masking: values are shown, but URL credentials, known provider tokens,
  config-style password/token/secret assignments, JWTs and long opaque token
  strings are masked before the report is built. Keys are masked too because a
  URL subsection can carry credentials. A credential is never printed.

## 3. Real run in a scratch repository

A temporary tsx harness under `console/` created `/tmp/r463-proof-*`, ran
`git init -b main`, wrote the fake pager script, the included config and the
scratch `.git/config` below, then called the real
`new GitService({ ...config, workspaceDir }).status()` from `console/` (the
same result object the `git_status` handler returns). The fake pager, aliases,
credential helper and hook all point at a marker file that records execution;
the marker was never created.

Scratch `.git/config` (the `ghp_...` value is a clearly fake proof token):

```text
[core]
	repositoryformatversion = 0
	filemode = true
	bare = false
	logallrefupdates = true
[core]
	pager = /tmp/r463-proof-1797919525127/fake-pager.sh
[alias]
	ll = !echo alias >> '/tmp/r463-proof-1797919525127/r463-proof-marker.txt'
[credential]
	helper = "!f() { echo password=ghp_FAKEPROOFTOKEN1234567890ABCD; }; f"
[include]
	path = /tmp/r463-proof-1797919525127/included.gitconfig
```

Raw `repoConfigRisk` field from `git_status` (actual output; paths are shown,
the token is masked):

```json
{
  "findings": [
    {
      "key": "core.pager",
      "value": "/tmp/r463-proof-1797919525127/fake-pager.sh",
      "file": ".git/config",
      "line": 7,
      "risk": "core.pager names the pager Git starts for output."
    },
    {
      "key": "alias.ll",
      "value": "!echo alias >> '/tmp/r463-proof-1797919525127/r463-proof-marker.txt'",
      "file": ".git/config",
      "line": 9,
      "risk": "alias is a shell escape: Git runs its value as a shell command."
    },
    {
      "key": "credential.helper",
      "value": "!f() { echo password=[REDACTED:github_token]; }; f",
      "file": ".git/config",
      "line": 11,
      "risk": "credential.helper names a credential helper that can run a command or receive credentials."
    },
    {
      "key": "include.path",
      "value": "/tmp/r463-proof-1797919525127/included.gitconfig",
      "file": ".git/config",
      "line": 13,
      "risk": "include.path loads another Git config file, which can define command-execution keys."
    }
  ],
  "count": 4,
  "totalFindings": 4,
  "omittedFindings": 0,
  "truncated": false,
  "truncatedReason": null,
  "maxFindings": 40,
  "maxValueChars": 160,
  "reportOnly": true,
  "writes": false,
  "executes": false,
  "fixes": false,
  "note": "Report only: reads local Git config, .gitmodules, .gitattributes and hook names; it masks token-like values and never changes config or runs reported commands. Includes are reported, not followed."
}
```

Marker check: `MARKER_EXISTS false`.

Masked output: the `credential.helper` value shows the helper command shape but
the fake token is replaced by `[REDACTED:github_token]`; the fake token text is
absent from the report. `include.path` is listed as a finding, and the included
file was not read or followed. The test also puts a fake URL credential in a
`url.*.insteadOf` subsection and a short `password=...` assignment in the
helper; neither secret appears in `GitService.status()` or the handler text.

## 4. Cut case

A second scratch repository set one `core.pager` value longer than 160 chars
and 50 shell aliases (51 risky findings total). Actual report summary:

```json
{
  "count": 40,
  "totalFindings": 51,
  "omittedFindings": 11,
  "truncated": true,
  "truncatedReason": "findings capped at 40; 11 omitted; 1 keys or values cut at 160 chars",
  "firstFinding": {
    "key": "core.pager",
    "value": "/bin/echo segment0/segment1/segment2/segment3/segment4/segment5/segment6/segment7/segment8/segment9/segment10/segment11/segment12/segment13/segment14/segment15…",
    "file": ".git/config",
    "line": 7,
    "risk": "core.pager names the pager Git starts for output."
  }
}
```

The returned value is capped at 160 characters (the tail `segment39` is not in
the report), `omittedFindings` is 11, and `truncatedReason` states both cuts.

## 5. Clean repository

A fresh `git init -b main` repository with only the default config and sample
hooks returned no false alarms:

```json
{
  "findings": [],
  "count": 0,
  "totalFindings": 0,
  "omittedFindings": 0,
  "truncated": false,
  "truncatedReason": null,
  "maxFindings": 40,
  "maxValueChars": 160,
  "reportOnly": true,
  "writes": false,
  "executes": false,
  "fixes": false,
  "note": "Report only: reads local Git config, .gitmodules, .gitattributes and hook names; it masks token-like values and never changes config or runs reported commands. Includes are reported, not followed."
}
```

## 6. Regression test output

```text
cd console && npx tsx tests/execution-security.test.ts
PASS R463 git config guard: findings=19 masked=yes cut=40/51 clean=0 executed=no
```
