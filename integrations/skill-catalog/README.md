# MCP-AIO skill catalog adapter

This optional stdio server lets Claude Code, Codex and other MCP clients search a shared hub and review full public GitHub skill folders locally. The tools belong to this adapter. They do not change the console's tool count.

## Install

Use Python 3.12 on Linux. File locking uses `fcntl`. From this directory run

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements.lock
.venv/bin/python -m unittest discover -v
```

Set the client command to the **absolute path** of [start](start). For example, from this directory run either command for the client you use.

```sh
claude mcp add --scope user --transport stdio mcp-aio-skills -- "$PWD/start"
codex mcp add mcp_aio_skills -- "$PWD/start"
```

Connect a new session and check that `skill_cached` works. It needs no hub token. Download a public bundle with `skill_from_url` using a GitHub tree or SKILL.md link, or use `skill_bundle` with an explicit repository, folder and ref. Branch names containing slashes require the latter form.

## Connect the shared library

The default state directory is `~/.local/share/mcp-aio-skills`. Set `MCP_AIO_SKILLS_HOME` in the client's environment to select another private directory. Use a separate directory for each trust boundary. Keep this directory outside every checkout.

Create the directory with mode 0700. Store this JSON as `connection.json` with mode 0600. Replace the example endpoint with your trusted MCP-AIO hub. Only HTTPS endpoints without embedded credentials, query strings or fragments are accepted.

```json
{"url":"https://your-hub.example/mcp","tokenFile":"catalog.key"}
```

Provision `catalog.key` from your secret manager as a private regular file (0600) containing only a scoped agent token. The path is relative to the state directory unless absolute. The hub needs the `sources` and `skills` groups, `mcp:call` and `skills:read`. Grant `skills:write` for permitted imports. Avoid administrator tokens. The adapter rereads the file on each hub request.

## Reading the write gate

`connection_check()` reports `writeGate` from the authenticated tools listing. It never requests elevation. Check tool permissions, project identity and any required approval before each write.

| Value | Meaning |
| --- | --- |
| `read_only` | Server writes are disabled. |
| `elevation_required` | The current entry profile requires a separate grant for privileged writes. |
| `standing` or `temporary` | The progressive gate sees a grant for this caller. Temporary grants can expire. |
| `profile_policy` | This profile uses its own policy outside the progressive gate. |
| `unknown` | The header is absent, unrecognized or inconsistent between pages. |

## Mirrored search results

Within one page, `skill_search` groups matching GitHub entries by repository, exact folder, skill name and ref. Pass `verifyRefs=true` to compare different refs such as HEAD and main using at most six public GitHub commit requests. Only matching full commit IDs merge across refs. The query stays out of these requests. Unknown URLs, ambiguous paths and unresolved revisions stay separate. This comparison checks source identity, not file contents or publisher trust.

The preferred row uses a fresh catalog when possible, then a direct listing. Its `mirrors` preserve the other source IDs, import paths and URLs. Use the preferred row’s original source ID, name and path for import. For a pinned review use `resolvedCommit` with `skill_bundle`. A later import from a moving ref may differ.

`deduplication` reports merged rows, unresolved rows during verification and GitHub lookups. `returnedByHub` and `nextOffsets` describe the original catalog pages, including pages whose visible matches were all grouped under another source.

## Use the tools

Call `connection_check()` to list advertised catalog capabilities and missing tools. Pass both `workspace` (absolute server path) and `revision` (40 hex characters) to check a project. Require `project=match` before relying on that revision. Catalog credentials alone usually lack project access. The check never executes a host command or proves write access.

1. Call `source_list`. To register a reusable public GitHub catalog with permission, call `source_add` with the owner/repository, path and ref. Registration changes the shared hub.
2. Run `skill_search` with a public query. Use `sourceId` and `nextOffsets` for subsequent pages. Check `unavailable`, `stale` and `truncated` before assuming coverage. Narrow a truncated query.
3. Review the publisher and exact path. For example, call `skill_bundle` with `{"repository":"anthropics/skills","path":"skills/pdf","ref":"HEAD"}`. Record the returned commit. A full cached commit can be reopened offline.
4. Call `skill_cached` for receipts and `skill_inspect` with repository, path and commit to recheck the bundle and read SKILL.md. Set `file` to an empty string to list files. Use a relative filename and `offset` to read additional text. Treat all downloaded content as untrusted. No scripts execute automatically.
5. For a shared instruction import, use `skill_import` with the exact sourceId, name, path and original query, then `skill_read` by name. Imports never request overwrite. The hub resolves its own catalog version. If you need a pinned version, use the verified local bundle and compare content before use.

6. For a repository that is not a registered catalog, call `repo_browse` with a GitHub owner/repository or a public HTTPS repository URL, then `repo_import` with one exact name or `all=true`. The hub stores whole skill folders, including scripts, and runs nothing. Existing skills with different content are listed in `skipped` and are never overwritten. Review `warnings` before use. This needs a hub with R479 or later.

Public bundles are limited to 256 files and 20 MiB. GitHub rate limits, restricted repositories, Git LFS, links, submodules and incomplete trees can prevent downloads. A matching Git blob verifies file integrity, not the publisher's identity. If verification fails, preserve the affected cache for inspection and use a clean state directory to download again.

## Live checks

The offline suite includes a real stdio handshake. CI runs only that suite. The following optional checks contact external services.

- `.venv/bin/python check.py` needs the hub catalogs named `anthropic-skills`, `openai-curated` (openai/skills under skills/.curated) and `skills-sh`. It populates the local review cache.
- `.venv/bin/python live_import.py --allow-import` may import Anthropic's mcp-builder into the shared library. It checks repeat import and compares instructions with the reviewed bundle.
- `.venv/bin/python import_check.py --allow-import` requires find-skills to be present and checks that a repeated import leaves the existing instructions unchanged.

For rollback, point the client at a previous working checkout and restart the connection. Preserve the state directory. No server update is required.

## ECC discovery and evaluation

The stdio adapter exposes two tools inspired by [ECC](https://github.com/affaan-m/ECC/tree/88e768f5966094ce7ee163d205ce61c0a566ae31). They do not install plugins or hooks.

- `ecc_search(query="verification loop")` searches names under `skills/<folder>/SKILL.md` at a fixed public revision. The first call downloads the GitHub tree. Later pages and queries reuse that process-local index. No query text goes to GitHub. The page size defaults to 20 and is capped at 50. Use `nextOffset` until null. Empty results mean no matching name. An incomplete listing or network error fails the call. For large catalogs use this tool even when a general hub search has no matches.
- Pass `repository`, a returned path and `ref` to `skill_bundle`. Review the cached files with `skill_inspect` before using any instructions. To update the index, review and change ECC_COMMIT in code, test pagination and known entries, then restart the adapter. A separately registered hub source has its own revision.
- `skill_reliability(trials=[[true,false,true]], k=2)` computes two estimates for a single skill version. For each task, consider all equally likely draws of k distinct attempts from that row. Here all three pairs include a success (passAtK = 1), but only one pair has two successes (passAllK = 1/3). Average each metric equally across tasks. There must be 1–500 tasks with k–1000 boolean outcomes each and 1 ≤ k ≤ 100. Use comparable independent attempts per task. The tool does not run tasks, collect sessions or persist outcomes. Do not compare results across different evaluation sets or budgets.
- `verification_plan(commands=["ruff check", "pytest", "npm run build"], revision="<40 hex>")` builds an ordered checklist (id, command, status `pending`) without executing commands or using a shell.
- `verification_report(revision="<40 hex>", results=[{"id":"check-1","status":"passed","duration":1.2}])` summarizes passed/failed/skipped counts, decides whether verification passed, and lists rejected items. Evidence from a different revision or unknown check ids is rejected.


### Reviewing evidence

Use `verification_review` with the full lowercase Git SHA from a trusted checkout and the check IDs required by that project. Supply observations separately from the policy. Each observation contains only a name, full revision and status. An example request follows.

```json
{
  "revision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "required": ["build", "tests"],
  "results": [
    {"name": "build", "revision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "status": "passed"},
    {"name": "tests", "revision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "status": "pending"}
  ]
}
```

Here `ready` is false. Only one matching `passed` per required ID qualifies. Failed, skipped, pending, cancelled, missing, stale or duplicate evidence blocks readiness. Unrequested observations are listed separately. The adapter checks consistency only. It cannot authenticate supplied results, execute commands, approve changes or replace CI.

Use `skill_compare` with distinct full Git revisions in `baselineRef` and `candidateRef`, a shared `k` and a list of `tasks`. Each task has a unique ID and two equally sized boolean lists, for example `{"task":"routing","baseline":[true,true],"candidate":[true,false]}`. The report shows both reliability metrics, their changes and IDs grouped by change in successful attempts. Keep inputs, grader and budget fixed. No task text or execution logs are needed.

### Reviewing recurring failures

`skill_improvement` suggests a fixed checklist change when the same failure category occurs on at least two distinct tasks. The threshold is a review heuristic. Each result includes counts and an explicit review requirement. The adapter never edits skills, executes suggestions or collects transcripts.

```json
{
  "project": "demo",
  "skill": "verification-loop",
  "revision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "observations": [
    {"run":"r1","task":"case1","outcome":"missing_check"},
    {"run":"r2","task":"case2","outcome":"missing_check"}
  ]
}
```

Use opaque identifiers of up to 64 characters (letters, digits, dot, underscore and hyphen, starting with a letter or digit). Supply the full lowercase Git SHA of the skill version. Use one unique run ID per attempt. Allowed outcomes are `passed`, `missing_check`, `stale_evidence`, `skipped_check`, `wrong_scope`, `regression` and `incomplete_search`. Never include private data in IDs. Unknown observation fields are rejected. Only aggregate counts, revision, review status and preset recommendations are returned.

Preview is the default. It neither reads nor updates prior observations. For an explicitly authorized session, launch a **dedicated** adapter process with `MCP_AIO_LEARNING_PROJECT=demo` and set `retain: true` in each contributing call. Unbound processes reject retention. A bound process rejects other project labels. This binding is supplied by the launcher and does not authenticate clients. Use a separate process and private state directory for each trust boundary. Do not share a bound process between users.

Retained records are scoped to one project, skill and revision. Replaying a run is idempotent. Conflicting repeats reject the entire batch. Submit 1–500 records per call. At 2,000 unique records across the process, new records are refused. Call `skill_learning_clear` with that exact project, skill and revision to forget its records. Closing the process forgets all observations. Client-side history is outside the adapter's control.


### Rollout plan

1. **Available now.** Pinned discovery and offline scoring. Check all pages for unique paths and compare with the upstream manifest count. The first pin has 329 folders.

2. **Available now.** Adapted [verification-loop](https://github.com/affaan-m/ECC/blob/88e768f5966094ce7ee163d205ce61c0a566ae31/skills/verification-loop/SKILL.md) into a structured checklist based on project commands. Distinguish skipped, failed and successful checks. Reject evidence from another revision. Keep execution behind the existing permission checks.
3. **Available now (CLI).** Use the [evaluation framework](https://github.com/affaan-m/ECC/blob/88e768f5966094ce7ee163d205ce61c0a566ae31/skills/eval-harness/SKILL.md) to compare skill revisions on fixed tasks. Track both metrics, failure categories and cost. Include a deliberately broken skill as a negative control. The harness is `eval_harness.py` with frozen tasks in `evals/tasks.json`; see [Comparing skill revisions](#comparing-skill-revisions-eval-harness). It adds no MCP tool.
4. **Available now (console MCP, opt-in).** Adapted [project-scoped learning](https://github.com/affaan-m/ECC/blob/88e768f5966094ce7ee163d205ce61c0a566ae31/skills/continuous-learning-v2/SKILL.md) as project-scoped *instincts* with explicit opt-in, deterministic evidence-based promotion, one shared pool per operator instance by default (`AGENT_ENV_INSTINCTS_SHARED=0` isolates per token) with per-project isolation, deletion, redaction, memory limits and a console API. Hooks and automation remain disabled by default. Proof: `console/docs/proof/r483-instincts.md`.

### Project instincts (ECC rollout point 4)

The console MCP server can keep small, structured lessons about one project and reuse them only after the user opts that project in and only after the evidence clears a fixed statistical bar. This is independent of the ECC adapter; the adapter's tool count does not change.

**Double opt-in, default off.** The operator must set `AGENT_ENV_INSTINCTS_ENABLED=1` (default off) and the owner must explicitly enable each project with `instinct_toggle` or `POST /api/instincts/toggle` (`admin` scope). While either switch is off, `instinct_save` is refused and no instinct is injected into a prompt. `AGENT_ENV_INSTINCT_HOOKS_ENABLED` is also off by default; hooks are not wired to this feature. The save path makes no network or model call and adds no dependency.

**Record.** Each instinct has `id` (`inst_` + 16 hex), `projectId`, `trigger` (max 200 characters), `action` (max 500 characters), `confidence` (0..1), `evidence: {successes, failures}` (counts from completed runs), `createdAt`, `updatedAt`, `source` (`session`, `eval` or `manual`) and `status` (`candidate` or `promoted`). The store is `$AGENT_ENV_HOME/instincts.json` (`AGENT_ENV_INSTINCTS_FILE`), written atomically under a file lock.

**Deterministic promotion.** The agent cannot set `confidence` or `status`. The server computes `confidence` as the two-sided 95% lower Wilson bound from the existing `wilsonLowerBound` helper (the same metric code used by the reliability gates) over `successes` and `failures`. Promotion requires at least 5 successful runs **and** a lower bound above 0.5, otherwise the record stays `candidate`. Examples: 4 successes / 0 failures is still `candidate` (minimum success count fails); 5 / 0 is `promoted` (lower bound 0.5655); 5 / 1 falls back to `candidate` (lower bound 0.4365); 5 / 10 stays `candidate` (0.1518). Only `promoted` instincts for an enabled project are returned by `activeForPrompt` and added to `context_optimizer` (`action: "pack"` with optional `projectId`) as an `instinct` source.

**Isolation, redaction, limits and delete.** Every row is scoped by owner and project; another owner or another project cannot list, review, inject or delete it. Secrets and personal data are redacted on write with the existing console redactor plus personal-data redaction (e-mail and phone placeholders); responses and the file never contain the raw values. Limits are 20 instincts per project and 100 per owner globally; on overflow the weakest (`candidate` before `promoted`, lower confidence, then oldest) rows are evicted. `instinct_delete` / `DELETE /api/instincts/:id` removes the row from the file (and the file when empty).

**MCP tools and console API.** New group `instincts` (full profile only) adds `instinct_save`, `instinct_list`, `instinct_toggle`, `instinct_review` and `instinct_delete` (397 tools in 53 groups; profiles other than `full` are unchanged). Console endpoints: `GET /api/instincts?projectId=...` (`memory:read`), `POST /api/instincts` (`memory:write`), `POST /api/instincts/toggle` (`admin`), `POST /api/instincts/review` (`memory:read`) and `DELETE /api/instincts/:id?projectId=...` (`memory:write`). All use `Cache-Control: no-store`, the existing redaction filter and caller-scoped owners. Docs are in `console/README.md`; tests in `console/tests/instincts.test.ts`.

### Comparing skill revisions (eval harness)

`eval_harness.py` is a command-line module, not an MCP tool. It runs the same frozen task set against the `SKILL.md` text of two revisions, grades every attempt with deterministic code graders and reports both reliability metrics from `skill_reliability`, context cost per task, failure categories and a side-by-side task table. The frozen set lives in `evals/tasks.json` (`schema: skill-eval-tasks-v1`, four tasks across verification, editing, code reuse and honesty). Fixtures `evals/skills/good/SKILL.md` and `evals/skills/broken/SKILL.md` form the negative control: the broken skill removes the instruction to run tests after an edit, and must score worse.

Run the offline deterministic check (a rule-based mock client, clearly labelled as not an LLM) after creating the virtual environment from `requirements.lock`:

```sh
cd integrations/skill-catalog
.venv/bin/python eval_harness.py \
  --baseline-file evals/skills/good/SKILL.md \
  --candidate-file evals/skills/broken/SKILL.md \
  --k 2 --trials 3 --mock
```

Compare two Git revisions of a skill without changing the worktree:

```sh
.venv/bin/python eval_harness.py \
  --repo /path/to/repo --skill skills/verification-loop/SKILL.md \
  --baseline-rev <full-sha> --candidate-rev <full-sha> \
  --k 2 --trials 3
```

The report shows `pass@k` and `passAll@k` (computed by `catalog.skill_reliability`, equal weight per task), `contextChars` and estimated tokens (`ceil(chars / 4)`) per task, counts for `missing_tool`, `wrong_arguments`, `wrong_order`, `hallucination` and `wrong_answer`, and the baseline/candidate deltas. `--json` prints the full machine-readable report. Add `--mock` only for the offline rule-based check. Without `--mock`, the CLI uses a live OpenAI-compatible chat client only when `MCP_AIO_EVAL_API_KEY` or `OPENAI_API_KEY` is set in the environment; otherwise it exits with code 2 and makes no network call. Optional live settings are `MCP_AIO_EVAL_BASE_URL` / `OPENAI_BASE_URL` and `MCP_AIO_EVAL_MODEL` (default `gpt-4o-mini`). A test in `test_eval_harness.py` asserts that the good fixture beats the broken fixture and that the negative-control failures are reported as `hallucination`. Proof: `console/docs/proof/r482-eval-harness.md`.

### Approving and restoring guidance

Approved guidance is a local checklist for one exact project, skill and full Git revision. It supplements the original skill. The source bundle and shared hub library stay unchanged. Session observations are never saved in this history. A new source revision starts with an empty checklist.

Launch a dedicated adapter with the project binding described above. An operator can then use [review-guidance](review-guidance) in a separate terminal with the **same private home and project**. Example for the pinned ECC verification skill in a demo project:

```sh
export MCP_AIO_LEARNING_PROJECT=demo
export MCP_AIO_SKILLS_HOME="$HOME/.local/share/mcp-aio-skills"
revision=88e768f5966094ce7ee163d205ce61c0a566ae31
./review-guidance demo verification-loop "$revision"
```

The read-only command lists the current version, past approvals and available fixed suggestions. Compare the proposed change against actual failures before acting. The operator may also select a preset manually. The CLI does not attest that an observation occurred. After review, on a fresh history:

```sh
./review-guidance demo verification-loop "$revision" --expect 0 --approve missing_check
./review-guidance demo verification-loop "$revision" --expect 1 --restore 0
```

Each command requires the reviewed version. Stale writes fail. A no-op keeps the version unchanged. The second command restores the empty checklist as version 2. Restore version 1 to recover the approval. There is no MCP approval or rollback tool. Enforce operator access with OS permissions and do not give untrusted clients a shell or write access to this home.

Agents can read the current checklist with `skill_guidance(project, skill, revision)`. Use `skill_guidance_history` with the same arguments for the newest ten snapshots. Pass `nextBefore` as `before` for the preceding page. Stop when the cursor is null. A restore appends a snapshot. `skill_learning_clear` only clears session observations.

History lives in `$MCP_AIO_SKILLS_HOME/guidance/<project>/<skill>/<revision>.json` on a private local Linux filesystem. Writes use a directory lock and atomic replacement. Keep directories at 0700 and files at 0600. The CLI rejects unknown or changed preset text and histories with inconsistent snapshots. Preserve existing presets across upgrades. If a ledger reaches 200 versions, stop its adapter and writers and archive the ledger outside the active home before starting a fresh history. Restoring version 0 does not erase the archive.

### Choosing a skill for a task

Use `skill_recommend` for a short task description in Polish or English. Example:

```json
{"task": "Sprawdź zmiany przed scaleniem", "limit": 3}
```

The adapter ranks the pinned ECC folder names using exact phrases, normalized terms and a small set of explicit intent rules. It discounts generic words and discards weak alternatives. Matching happens locally. The initial fetch uses the public GitHub tree without sending the task. Avoid secrets in MCP inputs. The result contains the repository and ref for `skill_bundle`. No bundle is installed or executed. Review each match before use. An empty list means no strong match. Try `ecc_search` to browse the full index.

Each result explains the match with catalog terms and phrase or intent flags. The default `unmeasured` means task relevance only. To screen an update, optionally pass `evidence` containing up to ten objects with `path`, `baselineRef`, `candidateRef` and `tasks`. Use the exact returned path and pinned candidate SHA. Each entry takes 1–50 paired tasks in the format of `skill_compare`. Keep the skill, evaluation suite and grader fixed. The adapter checks consistency of caller-supplied data and cannot independently authenticate the measurements.

A single task with fewer successful attempts moves that match to `withheld` even if average performance rose. `successRateDelta` is the change in equally weighted passAtK at k=1. A value of 0.1 means ten percentage points. The report lists counts without evaluation task IDs. `no_observed_regression` describes only the submitted trials. The limit applies after withholding. No outcomes are persisted or inferred from prior sessions.


### Resolving installed and external skills together

Call `skill_resolve` with a short English or Polish task, for example `{"task":"mcp-builder and pytest","limit":5}`. By default the adapter fetches the hub's `skill_list` and the pinned ECC tree, then ranks names locally. The task text is sent to neither service. The adapter does not read skill instructions or execute matches.

If the task can be shared with the configured console, set `useConsole: true` to also send the task and limit to the same HTTPS origin at `POST /api/skills/resolve`. This requires console access and the standard /mcp endpoint. Workspace file and phrase triggers take priority. The adapter refuses redirects and does not change credentials on denial. Console results can include only the workspace visible to the console. Without console triggers, the adapter cannot discover additional workspace-only skills.

Check `sources` and `coverage` before interpreting an empty list. Complete coverage refers to the requested sources. An unavailable or denied source produces partial coverage if another source responded. An unavailable result means no source succeeded. A disabled console is intentional. Truncated hub inventories are partial.

Results identify the origin. Read hub entries with `skill_read`, inspect local entries in the corresponding workspace and use the exact ECC repository, ref and external path with `skill_bundle`. Same-name entries from different sources remain separate. Only ECC matches accept `evidence` in the format of `skill_recommend`. If ECC is unavailable, the response flags supplied evidence as not evaluated. Withheld ECC revisions are never promoted to local matches. Separate hub installations have independent provenance and no implied quality rating.

### Recommend MCP servers

Call `mcp_recommend` with e.g. `{"task":"GitHub CI i testy w przeglądarce","available":["github"]}`.
This suggests Playwright and lists GitHub under `alreadyAvailable`. Supply the complete
inventory of preset IDs. An empty list means no presets are available. Omit the
inventory to report availability as `unknown` instead of `missing`. Matching uses
English and Polish keywords. Filter with `transport` (stdio, streamable-http or sse)
and set `limit` from 1 to 10. Recommendations never install or launch servers.

The default uses 18 bundled presets offline. For this tool, `useConsole: true`
only checks reviewed metadata via GET /api/mcp-catalog. Neither the task nor
inventory leaves the adapter. A denial or catalog mismatch retains local results
with console status `denied` or `unavailable`. Review upstream changes before
regenerating the snapshot with `bun export-presets.ts` from this directory.

Both optional console calls accept skills:read on current servers. Older servers
may require memory:read, which also allows reading hub
memory. To separate credentials, set `consoleTokenFile` in connection.json to a
private file (0600). If omitted, console calls use the existing catalog credential.
Unlike preset verification, opting into the skill resolver console sends its task.

### Discover skills and servers together

Call `task_discover` with `{"task":"pytest GitHub CI i testy w przeglądarce","available":["github"]}`.
The output schema has two required objects. Inspect `skills.coverage` and
`skills.withheld` before using matches. Inspect `servers.inventoryProvided`
before interpreting missing servers. The adapter fetches hub and pinned ECC
inventories, ranks both locally, and never forwards the task to the console.
A failed inventory does not suppress offline server recommendations.
The limit applies separately to skills and servers. Optional evidence follows
`skill_resolve`. No component is installed or executed.

#### Implementation progress

1. Implemented. Combine discovery with typed results and tests for partial outages,
   provenance, withheld revisions and input validation.
2. Implemented. Freeze Polish and English matching examples, including false positives.
   Require exact expected sets in CI before changing ranking rules.
3. Implemented. Check bundled preset freshness against the upstream TypeScript catalog
   on each change. Reject unexpected credentials, commands and metadata drift.
4. A 13-case offline experiment saved 13.8% of JSON bytes by dropping match details. Keep the full schema for compatibility.
5. Implemented optional discovery of visible bridge tools.
6. Implemented bounded parallel skill inventory reads and partial failure tests.
7. Implemented comparison of reported skill outcomes by pinned revision on the same task set before promotion.

References for the interface and evaluation method are the
[MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
and [ECC evaluation harness](https://github.com/affaan-m/ECC/blob/main/skills/eval-harness/SKILL.md).

#### Check tools visible in a profile

For either `mcp_recommend` or `task_discover`, pass
`{"task":"Jira and PostgreSQL","inspectProfile":true}` without `available`.
The adapter follows [MCP tools/list pagination](https://modelcontextprotocol.io/specification/2025-11-25/server/utilities/pagination)
and compares bridge tool names and titles locally. It sends no task or
credentials from another service. The default skips this extra lookup.

`visibleHints` contains only preset IDs in the returned recommendations.
Names can be customized or spoofed. Hints confirm neither identity nor access.
Availability stays unknown. Only an explicit complete inventory can exclude
a recommendation. Profile status `ok` indicates completed pagination, even if
the current profile exposes no recognized tools. A denial, malformed page or
cursor loop discards all hints and preserves local recommendations.

#### Discovery during outages

The skill lookup phase of `task_discover` and `skill_resolve` waits up to
eight seconds for concurrent hub and pinned ECC inventory reads. The optional
console lookup joins the same wait only for `skill_resolve(useConsole=true)`.
Only that explicit option sends the task to the console. The separate opt-in
profile scan and local ranking are outside this wait.

Inspect `sources` for `timeout` or `busy`. A timed-out read can finish in the
background under its network timeout. Its late result cannot change a returned
report. Each provider has two slots per adapter process. If both are occupied,
the adapter skips that provider for the current request and reports `busy`.
Completed sources still contribute matches in the usual ranking order.
A partial result cannot establish that an unmatched skill is absent.

#### Compare reported task outcomes

Use `skill_outcomes` with `project`, `skill` (slug), `baselineRef` and
`candidateRef` (full skill revisions). For a stateless preview also pass
`baseline` and `candidate`, each an array of observations such as
`{"run":"r12","task":"t7","outcome":"passed"}`. Omit both lists to compare
observations previously retained through `skill_improvement` in the same
project-bound process. No new observations are stored by this tool.

Use distinct run IDs across revisions and identical tasks, grading criteria
and attempt counts per task. The limit is 50 tasks and 1000 runs per revision.
Only `passed` counts as success. The report weights tasks equally and lists
regressions even when the average improves. Optional `k` defaults to 1.
The tool cannot verify who performed a run or which grader was used.

For a matching pinned ECC skill, pass the returned `evidence` object inside
the evidence array of `task_discover`. Discovery evaluates raw trials at k=1
and withholds any regressing ECC candidate. The comparison never changes
ranking on its own. Use opaque IDs only. Results include task IDs and boolean
outcomes and omit run IDs. Do not mix unrelated projects or skill sources.

#### Convert verification results into skill observations

1. Call `verification_plan` with commands, a 40-character code SHA in
   `revision` and an optional `skillRun` object containing `project`, `skill`,
   `skillRevision`, `task` and `run`. Supply the skill revision separately
   from the code SHA. Use opaque IDs and a fresh run ID for each attempt.
2. Run the checks externally. Keep the returned `planId` and exact item IDs.
   Call `verification_report` in the same process with that plan ID, the code
   revision and results containing `id`, `status` and the tested `revision`
   on **every** row. Missing, stale, unknown or duplicate results produce no
   observation. A failure takes precedence over a skip. Only all passes yield
   `passed`. The adapter accepts reported results and cannot attest execution.
3. By default, use the returned `observation` in the corresponding list for
   `skill_outcomes`. With consent, a project-bound process can instead set
   `retain: true` on the report and compare retained observations directly.
   Retention stores the observation under the skill revision in process memory.
   It never stores command text or logs. Reusing an ID with a conflicting
   observation fails. Keep tasks, commands and grading identical across versions.

The adapter keeps up to 100 plans. Bound plans have independent random IDs
even for identical code revisions. Unbound plans keep the original revision
lookup and cannot retain observations. After eviction or restart, create a
new plan and rerun checks.
