# AI assistance

`ai_summarize`, `diff_review` and `commit_message` are the calls an agent reaches
for when it has material it cannot afford to read whole, or when it has to say
what it just did: a log, a file, a diff.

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
  `git_diff`, `git_log` and `git_branch` remain read-only, and git commands that
  write stay in `sandbox_exec`.
- **No file writes for summaries.** The result is the answer; saving it is
  `memory_set`, `fs_write` or a handover.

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
- A model call spends the user's quota and sends the diff or text to that
  provider. The local mode sends nothing.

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

No paid API is called. `ai_providers` with real keys is the way to check a live
setup.
