# AI assistance

`ai_summarize`, `diff_review`, `commit_message`, `explain_error` and
`changelog_draft` are the calls an agent reaches for when it has material it
cannot afford to read whole, or when it has to say what it just did or what
broke: a log, a file, a diff, a stack trace, a range of commits.

Each one is two tools in one. **Without `provider` and `model` it runs locally**:
deterministic heuristics over the text, no key, no network, no account, so it
works on a fresh install and in an air-gapped CI box. **With a provider and a
model** the same input goes through [`ai_chat`](ai.md)'s layer and the model's
answer comes back with its token usage.

The local mode is not a stub that pretends to be a model. It does one honest
thing — it selects sentences, matches patterns, or derives a type from paths —
and the result says so.

## `ai_summarize`

Extractive summary: the highest-scoring sentences, in their original order,
joined. It cannot invent a fact; it can only leave one out.

```text
ai_summarize text="…the release notes…" max_points=4
```

```json
{
  "mode": "local",
  "source": {"kind": "text"},
  "stats": {"chars": 812, "words": 121, "sentences": 8, "truncated": false, "original_chars": 812},
  "summary": "The release pipeline builds the server on every push. …",
  "points": ["The release pipeline builds the server on every push.", "…", "…"],
  "keywords": [{"term": "pipeline", "count": 3}, {"term": "smoke", "count": 2}],
  "hint": "Local extractive summary: 3 sentence(s) selected from 8. …"
}
```

Scoring, per sentence: the summed frequency of its own content words (stopwords
in English and Polish removed), divided by the square root of its length so a
long sentence does not win by volume, plus 2 for the first sentence and 1 for the
second — a document usually states its subject at the start. The top `max_points`
are kept, then put back into reading order.

`path` reads a workspace file instead of a `text` argument; exactly one of the
two is required. `max_chars` caps how much of the input is read (20 000 by
default) and `stats.truncated` / `stats.original_chars` say what was left out.
Nothing is written anywhere.

## `diff_review`

The working tree of the workspace repository, or the index with `staged: true`,
reviewed for the things that should not reach a commit:

| Rule | Severity | What it catches |
| --- | --- | --- |
| `merge-marker` | high | `<<<<<<<`, `=======`, `>>>>>>>` left in the file |
| `private-key` | high | `-----BEGIN … PRIVATE KEY-----` |
| `secret` | high | `api_key`, `secret`, `token`, `password`, `access_key` assigned a quoted value of 8+ characters |
| `debug` | medium | `console.log` / `console.debug` / `debugger`, `print(`, `fmt.Print`, `System.out.print`, `dbg!` |
| `skipped-test` | medium | `.skip(`, `.only(`, `@pytest.mark.skip`, `#[ignore]` |
| `env-file` | medium | an `.env` file in the change (once per file) |
| `todo` | low | `TODO`, `FIXME`, `XXX`, `HACK` |
| `wide-change` | low | more than 400 changed lines, which is easier to review in parts |

Every finding carries the file, the line in the new file and the added line
itself (up to 160 characters). The first matching rule wins, so a hardcoded key
is reported as a key rather than as the debug line that contains it.

```json
{
  "mode": "local",
  "root": "/workspace/project",
  "stats": {"files": 2, "additions": 41, "deletions": 3, "truncated": false, "original_chars": 1840},
  "findings": [
    {"severity": "high", "rule": "secret", "file": "app.js", "line": 2, "detail": "const apiKey = 'sk-live-…'"},
    {"severity": "medium", "rule": "debug", "file": "app.js", "line": 3, "detail": "console.log('debugging', apiKey)"}
  ],
  "counts": {"high": 1, "medium": 1, "low": 0},
  "summary": "2 finding(s) in 2 changed file(s): 1 high, 1 medium, 0 low."
}
```

A clean tree is a **success** with `findings: []` and a summary saying so —
"there is nothing to review" is an answer, not a failure. A folder outside the
workspace, a missing `git` and a folder that is not a repository are errors, and
each names the fix.

The rules are patterns, not judgement. They find leftovers; they cannot tell
whether the change is correct. Run the tests.

## `commit_message`

```text
commit_message staged=true
```

```json
{
  "mode": "local",
  "type": "docs",
  "subject": "docs: update README",
  "body": "- README.md (+4/-0)\n\nSummary: 1 file(s), +4/-0.",
  "files": [{"path": "README.md", "additions": 4, "deletions": 0}],
  "stats": {"files": 1, "additions": 4, "deletions": 0, "truncated": false, "original_chars": 240}
}
```

The type comes from the paths, in this order: every file in
`.github/workflows/` → `ci`; every manifest (`package.json`, lockfiles,
`tsconfig.json`, `Dockerfile`) → `build`; every test file → `test`; every
Markdown, README, CHANGELOG or LICENSE → `docs`; a removal-only change →
`chore`; deletions more than twice the additions → `refactor`; anything else →
`feat`. The subject names the file when one changed, or the count of files and
their common top-level folder when several did, and is cut at a word boundary to
`max_length` (72 by default). The body lists every path with `(+added/-removed)`.

The message is a proposal. Nothing is staged, committed or pushed, and no file
is written — the commit itself stays a `sandbox_exec` command the user can see.
The local mode knows what changed and where; edit the subject if you know why.

## `explain_error`

A pasted stack trace, build log or test output becomes the facts of the failure:

```text
explain_error text="TypeError: x is not a function\n    at main (src/app.js:1:1)\nProcess completed with exit code 1"
```

```json
{
  "mode": "local",
  "signal": {
    "error": {"type": "TypeError", "message": "x is not a function"},
    "errors": [{"type": "TypeError", "message": "x is not a function", "line": 1}],
    "command": null,
    "exit_code": 1,
    "frames": [{"raw": "at main (src/app.js:1:1)", "file": "src/app.js", "line": 1, "column": 1, "exists": false, "in_workspace": false, "in_repo": false, "internal": false}],
    "code_frames": []
  },
  "causes": [{"rule": "undefined-access", "confidence": "high", "evidence": ["…"], "next": "…"}],
  "clean": false,
  "summary": "TypeError: x is not a function · 0 code frame(s) · 1 candidate cause(s)"
}
```

What the local mode reads out of the text:

| Field | What it takes | Examples |
| --- | --- | --- |
| `error` / `errors` | The first, and up to five, error lines | `TypeError: …`, `AssertionError: …`, `error TS2345: …`, `error[E0382]: …`, `ModuleNotFoundError: …`, `npm ERR! code ELIFECYCLE` |
| `frames` | Stack frames and `file:line:column` references | `at fn (/path/file.ts:12:34)`, `File "x.py", line 12, in main`, `src/app.ts(12,5): error TS2345`, `❯ src/app.test.ts:12:18` |
| `command` | The command the log shows it ran | `Command failed: …`, a CI `Run npm test` step, `$ …`, `> …` |
| `exit_code` | The status when one is stated | `Process completed with exit code 1` |

Every frame is resolved on disk against the repository root, the folder the call
ran in and the workspace: `exists: true` means the path was found, and `file` is
then relative to the workspace (or to the repository root when the file sits
outside it). `in_workspace`, `in_repo` and `internal` (`node:`, `internal/`,
`node_modules/`) separate code you can open from runtime internals. Frames that
were not found keep exactly what the log said, with `exists: false` — no path is
invented. `code_frames` keeps the resolved workspace frames in stack order, which
is what a console turns into links.

`causes` is a ranked reading of the patterns — the table below — most specific
first, at most five, each with the lines that matched and one next step. A bare
non-zero exit is reported only when nothing more specific matched, because it is
a symptom rather than a diagnosis.

| Rule | Confidence | Matches |
| --- | --- | --- |
| `module-not-found` | high | `Cannot find module`, `MODULE_NOT_FOUND`, `ModuleNotFoundError`, `Could not resolve` |
| `type-error` | high | `error TS2345`, `is not assignable to type`, a `tsc`/`mypy` failure |
| `assertion` | high | `AssertionError`, `expected … to be`, `toBe(`, a `FAIL`ing test file |
| `network` | high | `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `fetch failed`, a timeout |
| `permission` | high | `EACCES`, `EPERM`, `Permission denied` |
| `missing-file` | medium | `ENOENT`, `no such file or directory` |
| `syntax` | high | `SyntaxError`, `Unexpected token` |
| `address-in-use` | high | `EADDRINUSE`, `address already in use` |
| `undefined-access` | high | `Cannot read properties of undefined` |
| `out-of-memory` | medium | `JavaScript heap out of memory`, `ENOMEM` |
| `exit-code` | medium | a non-zero exit and nothing more specific |

A log with no error is an answer, not a failure: `clean: true`, `signal.error:
null`, `causes: []` and a summary saying there is no signal. In model mode the
signal and causes are sent — never the whole log — and the reply is kept in
`explanation` and `next_step`, separate from the local extraction; prose instead
of the JSON the prompt asked for still comes back as `explanation` with
`parsed: false`.

## `changelog_draft`

```text
changelog_draft from="v1.2.0" path="src"
```

```json
{
  "mode": "local",
  "range": {"from": "v1.2.0", "to": "HEAD", "kind": "explicit"},
  "counts": {"commits": 5, "breaking": 1, "conventional": 5},
  "breaking": [{"short": "a1b2c3d", "scope": null, "description": "drop node 16 support", "breakNote": null}],
  "sections": [
    {"type": "feat", "title": "Features", "entries": [{"short": "d4e5f60", "scope": "api", "description": "add the /health endpoint"}]},
    {"type": "fix", "title": "Fixes", "entries": [{"short": "b2c3d4e", "scope": null, "description": "handle a missing token"}]}
  ],
  "markdown": "## Breaking changes\n\n- drop node 16 support (`a1b2c3d`)\n\n### Features\n…"
}
```

Each commit is parsed as `type(scope)!: description`. The `!` and a
`BREAKING CHANGE:` paragraph both mark a commit as breaking, and the paragraph's
text is kept as `breakNote` so the line says why. The scope is inherited from the
prefix (`feat(api):` → `api`). Sections are emitted in a fixed order —
`feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `chore`, `other` — with
`build`, `ci`, `style` and `revert` folded into `chore`, and a commit whose
subject is not conventional lands in `other` with its whole subject as the
description.

Ranges:

| `from` | `to` | Range |
| --- | --- | --- |
| given | `HEAD` or given | `from..to`, `kind: "explicit"` |
| omitted, a tag exists | `HEAD` | the last tag..`HEAD`, `kind: "tag"` |
| omitted, no tag | `HEAD` | the newest `limit` commits, `kind: "recent"` |

`path` is passed to git as a pathspec, so `src`, `src/**/*.ts` or one file all
work. `markdown` is ready to paste into a release body or `CHANGELOG.md`.

Nothing is written: no tag, no commit, no file. An empty range returns zero
commits and a Markdown note saying so; a repository with no commits yet is the
same, and staged changes are not history, so they never appear. In model mode the
grouped commits are sent for rewording: `sections`, `breaking` and the order stay
exactly as git produced them, `markdown` is the model's wording and
`local_markdown` keeps the original for comparison.

## Model mode

Naming both `provider` and `model` sends the same input to that provider. The
prompt is fixed, the diff or text is inserted between markers, and the key is
read the way `ai_chat` reads it — environment first, encrypted store second,
never returned, never traced.

```text
diff_review cwd="." provider="anthropic" model="claude-…"
commit_message staged=true provider="openai" model="gpt-…" max_length=60
ai_summarize path="logs/build.log" provider="ollama" model="llama3.2" max_points=6
```

`diff_review` asks for JSON (`{summary, findings: [{severity, rule, file, line,
detail}]}`) and parses it. A reply that is not that JSON is **not dropped**: it
comes back as `review` with `parsed: false` and `findings: []`, so the agent sees
what the model said instead of a silent empty list. `ai_summarize` keeps the
whole reply in `summary` and fills `points` from bullet or numbered lines.
`commit_message` takes the first non-empty line as the subject, the rest as the
body, and derives `type` from the subject's prefix when the model used one.
`explain_error` sends only the extracted signal — never the whole log — and keeps
the reply in `explanation` and `next_step`, beside the local `signal` and
`causes`. `changelog_draft` returns the model's Markdown in `markdown` and keeps
the untouched version in `local_markdown`, while `sections` and `breaking` remain
exactly what git produced.

Naming only one of the two is an error: a provider without a model says to pick
one with `ai_models`, a model without a provider needs `AGENT_ENV_AI_PROVIDER`.
Silently falling back to the local mode would answer a question nobody asked.

```text
ai_summarize text="…" provider="openai"
  → Error: Name the model: a provider was given but no model id.
```

A missing key, a wrong model, a quota stop or a timeout comes back as the
provider's own message with the usual hint, and the error suggests calling again
without `provider`/`model` for the local mode. A cancelled call returns
`{cancelled: true}`; tokens may already have been counted remotely, and nothing
local was written.

## The console's Assist tab

All five tools are reachable from the dashboard, without `curl`:

```sh
node dist/index.js --ui      # then open the Assist tab
```

- **Tool picker.** `GET /api/assist` returns the five tools with their fields, a
  one-line description of the local and model modes, and whether a provider is
  configured (`ready_providers`, `model_mode`).
- **File picker.** `GET /api/assist/files` lists workspace files (four levels
  deep, 400 entries) for an `explain_error` or `ai_summarize` `path`; the text
  box is for pasting a log.
- **Run.** `POST /api/assist/{tool}` takes the same fields the MCP tool takes and
  calls **the same function** (`ai/assist-runner.ts`), so the console cannot
  drift from the tools. The result panel shows the `local`/`model` badge, the
  provider and model when one answered, input/output tokens, truncation, the
  findings, causes, explanation, next step or Markdown, and the raw JSON.
- **No provider?** The provider picker offers only `local (no provider)` and the
  panel says so: every tool still runs. Naming a provider and a model switches
  that one run to the model.
- **Scopes.** The local modes need `memory:read`; a run that names a provider
  needs `admin`, because it spends the user's quota. Nothing is written to disk
  by either path.

## What is not here

- **No summarisation of the live conversation.** The tool summarizes the text
  or file it is given; it does not read the transcript, because the server does
  not have one.
- **No rewriting or "improve this text".** That is `ai_chat` with a prompt; the
  local mode deliberately cannot paraphrase.
- **No linting, type checking or test running.** `diff_review` reports patterns
  in a diff. `sandbox_exec` runs the tools that actually decide whether code is
  correct.
- **No commit, stage or push.** `commit_message` writes nothing; `git_status`,
  `git_diff`, `git_log`, `git_branch` and `changelog_draft` remain read-only, and
  git commands that write stay in `sandbox_exec`.
- **No file writes for summaries.** The result is the answer; saving it is
  `memory_set`, `fs_write` or a handover.
- **No reproduction of a failure.** `explain_error` reads the log you give it; it
  does not re-run the command, install a missing module or open a debugger.
- **No fix applied.** Neither explain nor review changes code. The next step is
  advice, and the tests decide.

## Limits

- The local summary selects sentences; it never adds a connective, so a summary
  of a list of unrelated sentences reads like a list.
- Stopwords are English and Polish. Other languages get a weaker score, not a
  wrong one: every content word still counts, and the sentence order is kept.
- `diff_review` reads added lines only. A deleted test, a removed guard or a
  changed constant is invisible to the local rules; the model mode sees the
  whole diff, deletions included.
- Both diff tools read at most 20 000 characters of the patch by default
  (`max_chars` in `diff_review`, fixed in `commit_message`); `truncated` says
  when a patch was cut.
- `explain_error` reads 40 000 characters of a log by default and keeps the first
  eight frames (`max_chars`, `max_frames`); a stack trace cut in the middle loses
  its later frames, and `truncated` says so.
- `changelog_draft` reads commits, not file contents: a subject that says nothing
  produces a note that says nothing. It does not decide the version number and
  does not compare two tags' contents.
- A model call spends the user's quota and sends the diff, text, signal or commit
  list to that provider. The local mode sends nothing.

## What is tested

`npm test` builds a throwaway repository in the workspace and drives both modes
against the local AI stand-in:

- **Local summary:** three points from eight sentences, shorter than the input,
  keywords filled, no request made.
- **File source:** `path` reads the workspace file and names it in `source`.
- **Refusals:** neither `text` nor `path`, both at once, and a path outside the
  workspace are errors before anything is read or sent.
- **Truncation:** `max_chars` cuts the input and `stats.truncated` /
  `original_chars` report the loss.
- **Local review:** debug output, a secret, a merge marker, a skipped test and a
  TODO are found with file and line; a clean tree returns no findings and a
  summary saying so; a folder outside the workspace is refused.
- **Local commit message:** a docs-only change becomes `docs: update README`
  with the file in the body; `staged: true` describes the index; a clean tree is
  refused with "nothing changed".
- **Model mode:** `ai_summarize` sends the text and returns the reply with
  usage; `diff_review` returns prose as `review` with `parsed: false` and still
  sends the diff; `commit_message` takes the subject from the reply.
- **Provider without a model** is refused instead of quietly going local.

- **Explain:** a realistic vitest log yields `AssertionError`, the missing-module
  error as a second entry, the command, exit code 1, one frame resolved inside the
  workspace, one `node:` frame and one relative frame that does not exist; the
  module and assertion causes rank first with evidence; a clean log returns
  `clean: true` and no causes; a path outside the workspace, a missing log and a
  provider without a model are refused; model mode sends the signal (not the
  `Require stack` block) and keeps the reply in `explanation`.
- **Release notes:** a repository with five conventional commits groups into
  `feat,fix,docs,chore` with the breaking change first and the `api` scope kept; a
  pathspec narrows to one commit; an explicit `from..to` is honoured; an empty
  range and a repository with only staged files return zero commits; a tagged
  repository defaults to `tag..HEAD`; `--all` is refused as a revision; model
  mode keeps the git sections and returns the model's Markdown; a provider
  without a model is refused.
- **Console:** `/api/assist` lists five tools and the provider state,
  `/api/assist/files` lists workspace files, `POST /api/assist/ai_summarize`,
  `.../explain_error` and `.../changelog_draft` return local results with
  `mode: "local"`, an unknown tool is named in a 400, and the page has an Assist
  tab.

No paid API is called. `ai_providers` with real keys is the way to check a live
setup.
