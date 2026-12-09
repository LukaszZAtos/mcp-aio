# First session

From an empty machine to a session that remembers: register the server with Claude Code, open a briefing, save a note, read it back, leave a handover. One host, one path, no options.

This page is not a description of what should happen. `npm test` connects to this server over stdio with a home directory that does not exist yet, runs every step below in order, and re-reads this file: every line printed here inside a `text` block has to come out of that run, or the suite fails. If a fragment below is wrong, the build is red.

Two failures are worth telling apart before you start, because they look nothing alike and the fix is different:

- **The server never registered.** No process is running, so the host shows a failed server and no tools. Node exits with a module error. See [The server never registered](#the-server-never-registered).
- **The server runs and a tool refused.** The call comes back as an error with a hint, and the next call still works. See [The server runs and a tool refused](#the-server-runs-and-a-tool-refused).

## 1. Register the server once

Node.js 20 or newer and Claude Code are the only things you need. `npx` fetches the published package and runs it from its cache; nothing is installed globally.

Print the registration line — from the checkout today, from npm once 0.2.0 is published:

```sh
# today, from this repository (0.2.0 is packed and tested, not on npm)
cd agent-env-mcp-server
npm ci && npm run build
node dist/index.js --print-host-config claude-code

# after the npm release is published
npx agent-env-mcp-server --print-host-config claude-code
```

The `claude mcp add …` line in that output is the command to run, verbatim — it points at the `dist/index.js` you just ran: your checkout path today, the npx cache once the package is on npm:

```sh
claude mcp add agent-env -- node "/…/.npm/_npx/<hash>/node_modules/agent-env-mcp-server/dist/index.js"
```

Paste the line it printed rather than this copy: the cache path contains a hash that changes when the cache is cleared. `--print-host-config claude-code` also prints a form with explicit roots, which is what you want when the data must not live in the current folder:

```sh
claude mcp add agent-env \
  --env AGENT_ENV_HOME="/absolute/path/agent-data" \
  --env AGENT_ENV_WORKSPACE_DIR="/absolute/path/your-project" \
  -- node "/…/node_modules/agent-env-mcp-server/dist/index.js"
```

Check that the path in the command you pasted exists, and that it runs on its own:

```sh
node "/…/node_modules/agent-env-mcp-server/dist/index.js" --version
```

```text
agent-env 0.2.0
```

That is the whole registration. From here the host starts the same file over stdio.

## 2. Open the session

Restart Claude Code (or run `/mcp`), and pick `agent-env`. The server prints one line on stderr as it comes up, which is what a working start looks like:

```text
agent-env 0.2.0 ready | session=… agent=claude-code workspace=… traces=…
```

The host's `/mcp` view lists `agent-env` as connected with 88 tools. The first thing to ask for is the briefing — it is a prompt, not a tool, and it lays out the roots, the plan, the secret names, the skills, the newest handovers and the working rules:

> Use the `briefing` prompt with the goal "remember the stack of this project".

On a fresh home it answers like this (paths shortened):

```text
# Briefing

Goal: remember the stack of this project

## Environment
- memory: …/data/memory (0 notes)
- skills: …/data/skills (0 skills)
- workspace: …/project
- sandbox: …/data/sandbox (shell: bash, timeout: 30000 ms)

## Plan
- empty; put the first step on it with task_add

## Handovers
- none yet; write one with handover_save before this session ends

## Memory
- nothing saved yet
```

Read the empty state, not just the headings: `0 notes`, `nothing saved yet` and `none yet` are the proof that this is a new home and not somebody else's data.

## 3. Save a note

> Save to memory that this project is Bun + Vite and deploys to Workers.

That is `memory_set` with `key`, `value` and optional `tags`:

```json
{"key": "first-session/stack", "value": "Bun + Vite, deployed to Workers.", "tags": ["project"]}
```

It answers with the saved record, not with an echo of the arguments:

```text
{"status":"saved","key":"first-session/stack","tags":["project"],"chars":32,"author":"claude-code","authors":["claude-code"],"sessionId":"…","createdAt":"…","updatedAt":"…"}
```

`author` is the label the host runs with, so a shared home can tell who wrote what; `authors` grows when another agent appends to the same key. On disk the note is one JSON file whose name comes from the key:

```
.agent-env/memory/first-session-stack.json
```

## 4. Read it back

> What stack does this project use?

The cheap path is `memory_search` (ranked keys and 200-character snippets), the exact path is `memory_get` with the key:

```json
{"key": "first-session/stack"}
```

```text
{"key":"first-session/stack","value":"Bun + Vite, deployed to Workers.","tags":["project"],"author":"claude-code","authors":["claude-code"],"sessionId":"…","createdAt":"…","updatedAt":"…"}
```

A new session, a new context window, the same value — that is the whole point of the store.

## 5. Leave a handover

> Before you stop, write a handover: what you did, what is next.

```json
{"title": "First session on this project", "summary": "Registered the server and saved the stack.", "done": ["memory_set"], "next": ["read the plan"], "artifacts": ["first-session/stack"]}
```

```text
{"status":"created","id":"…","sessionId":"…","title":"First session on this project","updatedAt":"…","counts":{"done":1,"next":1,"blockers":0,"artifacts":1}}
```

The handover is filed under the session id, next to the traces of the calls that produced it:

```
.agent-env/handovers/<session-id>.json
.agent-env/traces/events.jsonl
```

The next session opens with `briefing` and finds it under `## Handovers`, and the dashboard's **Handovers** tab shows it beside those traces.

## The server never registered

What you see: `/mcp` shows `agent-env` as failed, `claude mcp list` marks it as not connected, and the agent has no `memory_set` at all. There is no tool error, because no server is running.

The usual cause is a path that does not exist — a stale npx cache, a checkout that moved, a snippet edited by hand. Run the `node` half of the registered command yourself:

```sh
node "/…/gone/dist/index.js"
```

```text
Error: Cannot find module '/…/gone/dist/index.js'
```

The process exits with code 1 before it ever speaks the protocol. Fix: print the line again and paste it whole — from the checkout today, from npm after the release.

```sh
node dist/index.js --print-host-config claude-code        # from agent-env-mcp-server/
npx agent-env-mcp-server --print-host-config claude-code  # after the npm release
```

If the command runs but the host still shows a failed server, the host is starting a different environment: `--print-host-config` writes `AGENT_ENV_HOME` and `AGENT_ENV_WORKSPACE_DIR` into the snippet, and a data folder the user cannot write is the next thing to check.

## The server runs and a tool refused

What you see: the tools are listed, one call comes back as an error, and the session keeps working. Ask for a key that was never saved:

```json
{"key": "first-session/missing"}
```

```text
Error: No memory stored under "first-session/missing".

Run memory_list to see every stored key, or memory_search with a word from the note.
```

That is the shape of every refusal in this server: `isError` set, the fact, and the next command. Nothing crashed and nothing is corrupted; `memory_list` shows what does exist. The difference matters because only the second case has a tool result to read — in the first there is nothing to read at all.

## Where it landed

```
.agent-env/
  memory/first-session-stack.json   # the note, one file per key
  handovers/<session-id>.json       # the handover
  traces/events.jsonl               # every tool call, one JSON line each
```

Plain files: `cat` them, `tar` them, `rm` them. With no `AGENT_ENV_HOME` set, `.agent-env` is created in the folder the host was started from — [Configuration](configuration.md#variables) explains how to pin it somewhere stable.

## Next

- [Getting started](getting-started.md) — the install routes, the dashboard, the token model
- [Tool reference](tools.md) — all 88 tools: arguments, returns, errors
- [Memory](memory.md) — ranking, snippets, export and import
- [Coordination](coordination.md) — leases on tasks and mail between agent labels
- [Troubleshooting](troubleshooting.md) — symptom → cause → fix
