# Capability map (R11)

Comparison of common agent task categories against the 372 tools in 50 groups.
Sources for the categories: the official MCP registry categories and the most
used community servers (filesystem, fetch, git, memory, sequential thinking,
time, MarkItDown, Context7, Playwright/Chrome DevTools, GitHub, Serena, n8n,
MCP Toolbox for databases). Status uses only the names and descriptions from
`docs/proof-agent-ux/tools-snapshot.json` and `src/tools/env.ts`.

Status meanings:

- **full**: a keyless tool in this repo performs the task.
- **partial**: a tool covers part of the task or needs an external service.
- **none**: no tool covers the task.
- **out of scope**: needs an API key or a third-party service; not closable by
  a local tool.

Group links point at the source file that registers the group. The catalogue
table is in [README.md](../README.md#3-mcp-tool-catalog-372-tools-across-50-groups).

| Task category | Example agent jobs | Our tools | Status | Group |
| --- | --- | --- | --- | --- |
| Web fetch and HTTP | Fetch a page, call an API, download a file | `web_fetch`, `http_request`, `web_download` | full | [web.ts](../agent-env-mcp-server/src/tools/web.ts) |
| Web search engine | Search the web for current pages | none (needs a search API or service) | out of scope | — |
| Files and source navigation | List, read, edit, grep, delete files | `fs_list`, `fs_read`, `fs_edit`, `fs_grep`, `fs_delete` | full | [workspace.ts](../agent-env-mcp-server/src/tools/workspace.ts) |
| Document conversion to Markdown | Read PDF, Word, Excel, PowerPoint, HTML, CSV, JSON as Markdown | `doc_to_markdown` (R11) | partial: selectable text only, no OCR | [documents.ts](../agent-env-mcp-server/src/tools/documents.ts) |
| Archives and compression | Inspect zip, tar, tar.gz, gz; read one entry | `archive_read` (R11) | full for read-only listing and entry reads; no archive creation | [documents.ts](../agent-env-mcp-server/src/tools/documents.ts) |
| Time and time zones | Current time, convert deadlines, DST, offsets | `time_convert` (R11) | full | [time.ts](../agent-env-mcp-server/src/tools/time.ts) |
| Git and pull requests | Status, diff, log, commit, prepare a PR | `git_*`, `pr_*` | full for local work; remote GitHub API is out of scope | [git.ts](../agent-env-mcp-server/src/tools/git.ts) |
| Code intelligence | Symbol skeleton, repo search, code execution | `agent_efficiency_symbol_skeleton`, `fs_grep`, `code_mode_exec` | partial: no full language-server index | [optimization-journal.ts](../agent-env-mcp-server/src/tools/optimization-journal.ts) |
| Browser automation and devtools | Open pages, click, inspect console and network | `browser_*`, `browser_devtools_*` | full for local Chromium; no hosted browser cloud | [browser.ts](../agent-env-mcp-server/src/tools/browser.ts) |
| Tests and quality gates | Detect runner, run tests, parse failures, rerun | `test_*`, `security_scan` | full | [test.ts](../agent-env-mcp-server/src/tools/test.ts) |
| Memory, notes and RAG | Save facts, search memory, build context | `memory_*`, `rag_*`, `knowledge_context`, `graph_*` | full | [memory.ts](../agent-env-mcp-server/src/tools/memory.ts) |
| Planning and tasks | Task list, goals, handovers, sequential steps | `task_*`, `goal_*`, `handover_*`, `agent_efficiency_hypothesis_ledger` | partial: a hypothesis ledger exists, but no standalone sequential-thinking scratchpad | [tasks.ts](../agent-env-mcp-server/src/tools/tasks.ts) |
| Multi-agent orchestration | Claims, leases, contracts, handoffs, inbox | `orchestrator_*`, `agent_*`, `dojo_*` | full | [orchestrator.ts](../agent-env-mcp-server/src/tools/orchestrator.ts) |
| Traces, cost and observability | Record calls, measure latency, cost reports | `trace_*`, `cost_attribution_*`, `product_metrics` | full | [telemetry.ts](../agent-env-mcp-server/src/tools/telemetry.ts) |
| Skills and learning | Create, search, evaluate and promote skills | `skill_*`, `eval_*`, `reflection_*` | full | [skills.ts](../agent-env-mcp-server/src/tools/skills.ts) |
| Sandbox and process execution | Run code and shell commands in isolation | `sandbox_*`, `process_*` | full for local backends | [sandbox.ts](../agent-env-mcp-server/src/tools/sandbox.ts) |
| Databases | Run SQL, inspect schema | `sqlite_*` | partial: local SQLite only; external databases need a service | [sqlite.ts](../agent-env-mcp-server/src/tools/sqlite.ts) |
| Cloud deploy and artifacts | Plan, deploy, inspect live status; store artifacts | `deploy_*`, `cloudflare_*`, `artifact_*` | partial: tools exist, the deploy credential is user-supplied | [deploy.ts](../agent-env-mcp-server/src/tools/deploy.ts) |
| Workflows, prompts and playbooks | Save prompts, run workflows, read playbooks | `workflow_*`, `prompt_*`, `playbook_*` | full | [workflows.ts](../agent-env-mcp-server/src/tools/workflows.ts) |
| Live documentation lookup | Fetch current library docs | `web_fetch` only | out of scope: Context7-style service needs a remote server | [web.ts](../agent-env-mcp-server/src/tools/web.ts) |
| Email, calendar, chat, payments, maps, media generation | Send mail, book events, charge cards, generate images | none | out of scope: all need external accounts or API keys | — |

## Gaps closed in R11

Three gaps had no duplicate in the 372-entry registry and needed no API key or
new service:

1. **Time and time zones** (`time_convert`, group `environment`). The official
   Time server is a reference server; keyword checks in the snapshot found no
   clock or timezone tool. Input: optional `time` (ISO, local date/time or
   `HH:MM`), `timezone`, `fromTimezone`. Output: UTC ISO, local date/time,
   weekday, offset, epoch milliseconds, DST flag and warnings.
2. **Document conversion to Markdown** (`doc_to_markdown`, group `files`).
   MarkItDown is the most-starred community server; our catalogue had no
   document-to-Markdown conversion. Input: `path`, `scope`, `maxChars`. Output:
   Markdown plus detected format, character count, truncation flag and
   warnings. Parsers use only Node built-ins (`zlib` and XML text extraction)
   for PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON and plain text.
3. **Archive inspection** (`archive_read`, group `files`). No tool touched zip,
   tar, tar.gz or gz archives. Input: `path`, `scope`, optional `entry`,
   `maxBytes`, `maxEntries`. Output: entry list with sizes, and for one entry
   UTF-8 text or base64 with truncation flag. It is read-only and never writes
   extracted files to disk.

Checked for duplicates before adding: no existing tool name or description in
the snapshot covers timezone/clock, document-to-Markdown conversion or archive
reading. `agent_efficiency_symbol_skeleton` already covers single-file code
outlines, so no code-outline tool was added. `agent_efficiency_hypothesis_ledger`
and the task/goal tools cover part of sequential reasoning, so no second
reasoning ledger was added.
