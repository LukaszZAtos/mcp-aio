# Sharing knowledge between agents

Memory, skills and handovers are one store on disk, not a per-session cache. Any agent that points at the same folders reads what every other agent learned, and can add to it. That is how a planner's decision reaches the reviewer, and how a routine one agent worked out becomes a skill the next one follows instead of re-deriving.

Nothing needs to be started or configured for this: two MCP server processes with the same `AGENT_ENV_HOME` already share everything.

```
agent A (planner)                        agent B (reviewer)
  memory_set project/stack ──┐             memory_get project/stack  → same text
  skill_create deploy-check ─┼── .agent-env ── skill_read deploy-check → same steps
  handover_save             ─┘             handover_list             → same note
```

## Attribution: who wrote what

Every write is stamped with the agent label (`AGENT_ENV_AGENT_LABEL`, default `local`) and the session that made it, so shared knowledge stays accountable:

```json
{
  "key": "project/stack",
  "value": "Bun + Vite + Hono.\nReviewer: confirmed on Node 24.",
  "author": "reviewer",
  "authors": ["planner", "reviewer"],
  "sessionId": "s_7f3c1a90"
}
```

`author` is the agent that wrote the current value; `authors` is every agent that has ever written the key. Skills carry the same two fields in `SKILL.md` frontmatter. Handovers already record `agent` and `sessionId`.

Filter by contributor when you need to know what another agent learned:

- `memory_search { "query": "deploy", "author": "planner" }`
- `memory_list { "author": "reviewer" }`
- `skill_list` shows `author` and `authors` per skill.

The label is set by the host config, so give each agent its own one. Two agents under the same label are indistinguishable in the store.

## Several agents writing at once

Each memory key, each skill and each handover has a lock in a `.locks` folder inside the shared directory. `mkdir` is atomic, so writes take turns:

- **Appends never lose a line.** Two agents appending to the same memory key or handover at the same moment both keep their text; each sees the other's line on the next read.
- **Overwrites are last-writer-wins**, as before, but the record still lists every contributor.
- A lock left by a killed process is ignored after 15 seconds; a writer waits up to 10 seconds for a busy key, then returns an error saying nothing was changed.

The file itself is still written atomically (temp sibling, then rename), so a crash never leaves half a JSON record.

## Separate machines or a whole team

Point the three knowledge directories at a folder every machine can reach, and keep the secrets local:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["/srv/agent-env-mcp-server/dist/index.js"],
      "env": {
        "AGENT_ENV_AGENT_LABEL": "planner",
        "AGENT_ENV_MEMORY_DIR": "/srv/agent-env-knowledge/memory",
        "AGENT_ENV_SKILLS_DIR": "/srv/agent-env-knowledge/skills",
        "AGENT_ENV_HANDOVERS_DIR": "/srv/agent-env-knowledge/handovers",
        "AGENT_ENV_HOME": "/home/planner/.agent-env"
      }
    }
  }
}
```

- `AGENT_ENV_HOME` stays local: it holds tokens, traces and the default paths. Only the three knowledge directories are shared.
- A network or synced folder works if it supports atomic `mkdir` and `rename` — NFS, SMB and local disks do. Do not put the same directory on two machines through an editor sync that rewrites files in place.
- Everyone who can write to that folder can change every note and skill. Scopes apply to the HTTP API, not to the filesystem.

### Sharing through git

Memory notes are one JSON file per key and skills are folders with `SKILL.md`, so a repository is a workable shared library:

```sh
AGENT_ENV_MEMORY_DIR=~/knowledge/memory AGENT_ENV_SKILLS_DIR=~/knowledge/skills node dist/index.js
cd ~/knowledge && git add -A memory skills && git commit -m "knowledge: deploy checklist"
```

Ignore the lock folders (`.locks/`) and do not commit tokens or traces. Pull before a long session and push after it; a merge conflict is readable text and easy to resolve by hand.

## Reading from outside MCP

The dashboard API exposes the same records, including `author` and `authors`, to any token with `memory:read`:

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/memory
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/skills
```

The Memory and Skills tabs show the contributors next to each entry. The JSON API is read-only for knowledge; writes go through `memory_set`, `skill_create` and `handover_save`.

## What is shared, and what is not

| Shared through the knowledge folders | Local to one agent |
| --- | --- |
| Memory notes and their tags | Tokens and their scopes |
| Skills, their instructions and extra files | Trace log (unless you also share `AGENT_ENV_TRACES_DIR`) |
| Handovers, with agent and session | Workspace and sandbox directories |
| Attribution (`author`, `authors`) | The agent label itself |

The per-session process model does not change: there is no daemon and no server to keep alive. Sharing is the filesystem plus the lock files.
