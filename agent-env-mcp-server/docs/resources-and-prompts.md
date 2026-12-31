# Resources and prompts

Tools are actions; resources are data a host can attach to the conversation without the agent asking for it. This server exposes four resource kinds and one prompt.

## Resources

| URI | MIME type | Contents |
| --- | --- | --- |
| `agentenv://manual` | `text/markdown` | The environment manual: roots, the working loop, memory key conventions, skill format, sandbox rules, the browser, Docker hosting, traces and handovers, tokens and the dashboard, path rules. A short summary of it (not the whole text) is sent as the server's `instructions` at initialize. |
| `agentenv://setup` | `application/json` | The connection recipe, the same shape as `GET /.well-known/mcp-setup.json` in the console: `version: 1`, `server`, `headers`, `auth` (OAuth 2.1, scope `mcp:call`), `profile` (`gateway`), `resources` and `next`. The base URL comes from `APP_URL` or `AGENT_ENV_DEPLOY_URL` (default `https://your-server.example`), the version from this package; no token, tool list or host names. |
| `agentenv://memory/{key}` | `application/json` | One memory record: `key`, `value`, `tags`, `author`, `authors`, `sessionId`, `createdAt`, `updatedAt`. |
| `agentenv://skills/{name}` | `text/markdown` | One skill: frontmatter, instructions, and a list of its extra files. |

The memory and skill resources are templates: `resources/list` enumerates every stored note and skill, and the templates support completion (a host can autocomplete a key or a skill slug while the user types).

```ts
// Reading one, from a client
const manual = await client.readResource({ uri: 'agentenv://manual' })
const setup = await client.readResource({ uri: 'agentenv://setup' })
const note = await client.readResource({ uri: `agentenv://memory/${encodeURIComponent('project/stack')}` })
const skill = await client.readResource({ uri: 'agentenv://skills/release-checklist' })
```

Keys containing `/` must be percent-encoded in the URI (`project%2Fstack`); the server decodes them.

## Prompt: `briefing`

Arguments: `goal` (optional, ≤1000), `focus` (optional, ≤200).

Produces a single user message containing:

- the resolved roots and how many notes and skills exist
- the plan: how many tasks are open and the first dozen of them, with their ids
- the secrets: how many are stored and their names, never a value, plus how to spend one (`{{secret:name}}` in `http_request`)
- the skill index (`name: description` for each)
- the workspace top level
- the three newest handovers with their next action
- the eight memory notes most relevant to `focus` (or `goal` when `focus` is absent), or the ten most recent when neither is given
- the working rules: search memory and skills first, read before editing, run builds through the sandbox and read `exit_code`, persist decisions, stay inside the roots, record steps outside the tools and close the session with a handover, read `trace_analyze` when something feels slow
- how many trace events and sessions are already on record

Use it as the first message of a session, or bind it to a command in your host:

```ts
const prompt = await client.getPrompt({ name: 'briefing', arguments: { goal: 'ship the release', focus: 'release' } })
```

## Why both

A resource is passive data: the host decides whether to include it. A prompt is a ready-made opening context. The tools stay the only way to change anything — resources and prompts are read-only.
