/*
  Every string on the site lives here: brand, navigation, hero, the tool
  catalogue, the savings argument, security copy, install steps and the footer.
  Numbers come from src/facts.ts, which `bun run check:facts` verifies against
  the mcp-aio repository. Change this file first; components only lay it out.
*/

import { FACTS, MEASURED, RESULTS } from './facts'

export const REPO = 'https://github.com/LukaszZAtos/mcp-aio'
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
export const DOCS = `${REPO}/tree/main/console/docs`
export const TOOL_REF = `${REPO}/blob/main/console/README.md`
export const ISSUES = `${REPO}/issues`

export const BRAND = {
  name: 'MCP-AIO',
  tagline: 'The most complete working environment an MCP agent can have',
}

export type NavItem = { label: string; href: string }

export const NAV: NavItem[] = [
  { label: 'Why it pays', href: '/#savings' },
  { label: 'Numbers', href: '/#charts' },
  { label: 'Tools', href: '/#tools' },
  { label: 'Profiles', href: '/#compare' },
  { label: 'Security', href: '/#security' },
  { label: 'Console', href: '/#console' },
  { label: 'Install', href: '/#install' },
  { label: 'Questions', href: '/#faq' },
]

export const NAV_ACTIONS = {
  docs: { label: 'Docs', href: DOCS },
  github: { label: 'GitHub', href: REPO },
}

export const HERO = {
  eyebrow: `MCP server · ${FACTS.tools} tools in ${FACTS.groups} groups`,
  titleOne: 'The most complete',
  titleTwo: 'place to work for your agent',
  sub: 'Memory, skills, files, a sandbox, goals, an orchestrator, RAG, Docker hosting, Cloudflare, AI inference and a console for the human. One MCP server, one folder on disk, and nothing to subscribe to.',
  primary: { label: 'See why it pays', href: '#savings' },
  secondary: { label: `All ${FACTS.tools} tools`, href: '#tools' },
  notes: ['No per-seat fee', 'Local first, keys stay in', 'Everything stored as plain files'],
  terminal: {
    title: 'MCP-AIO · one session',
    lines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  tools     ${FACTS.groups} groups · ${FACTS.tools} registered`, tone: 'out' },
      { text: '  browser   ready · Chromium 141', tone: 'out' },
      { text: '  docker    ready · server 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  paths 3 · workstream audit · lease 30 min', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 hit · key exact · snippet 190 chars', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 passed · 0 failed · exit 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: '  17.9% of $6.95 · forecast $5.09 over 14 days', tone: 'out' },
    ],
  },
} as const

export const NUMBERS = [
  { value: String(FACTS.tools), label: 'tools in one server' },
  { value: String(FACTS.groups), label: 'groups, from memory to audit' },
  { value: String(FACTS.suites), label: 'test suites' },
  { value: '0', label: 'seats or keys to start' },
]

export type Saving = { kicker: string; title: string; body: string; points: string[] }

export const SAVINGS: { eyebrow: string; title: string; sub: string; cards: Saving[] } = {
  eyebrow: 'Why it pays',
  title: 'The cheapest hour an agent ever works',
  sub: 'Most agent time is lost to four things: a context window that fills up, knowledge that is re-derived every session, work that has to be redone by hand, and a bill for services you already own. This server attacks all four with measurements, not slogans.',
  cards: [
    {
      kicker: 'Time',
      title: 'Knowledge that never starts from zero',
      body: 'Memory, skills, goals, the shared plan and handovers live in one folder. A new session reads the briefing and continues where the last one stopped, instead of rediscovering the project.',
      points: [
        `A briefing opens a session with roots, plan, secret names, the newest handovers and the memories that match the goal.`,
        'Skills are procedures stored once, with versions, diffs and rollback: the next agent reads the steps instead of deriving them.',
        'Two agents on the same folder share the same knowledge, with attribution per write and path leases instead of collisions.',
        'A handover with done, next and blockers is the cheapest continuation that exists.',
      ],
    },
    {
      kicker: 'Money',
      title: 'Less model spend per finished task',
      body: `Every call is traced with its size and estimated cost, a budget tool forecasts the next 14 days, and ${FACTS.profiles} client profiles expose only the groups a session needs. The assist tools run five jobs with no key and no network at all.`,
      points: [
        `The gateway profile keeps ${MEASURED.manifest.gateway.tools} meta-tools in context: ${MEASURED.manifest.gateway.tokens.toLocaleString('en-US')} tokens against ${MEASURED.manifest.full.tokens.toLocaleString('en-US')} for full, ${gatewaySavedPct}% fewer schema tokens per turn.`,
        'Profile-trimmed catalogues from gateway to full: a coding session never pays for groups it cannot call.',
        'Five local assist tools — summarize, diff review, commit message, explain error, changelog — send nothing and cost nothing.',
        'One process on your machine replaces a paid seat for memory, hosting, previews and a status page.',
      ],
    },
    {
      kicker: 'Resources',
      title: 'The strictest context budget you can enforce',
      body: 'A context window is the scarcest thing an agent spends, and every result is paid again on every later turn. Tools caps every output, the trace log records the cost, and the budget tools turn spend into a forecast.',
      points: [
        'Every tool result is capped, head and tail kept, so one runaway log cannot fill a window.',
        'usage_report and trace_analyze name the heaviest calls, the repeated calls and the tokens they wasted.',
        'Process logs are a ring with an offset cursor, so a second read appends instead of repeating.',
        'Background work is capped: processes, log characters and ended records all have a limit.',
      ],
    },
    {
      kicker: 'Risk',
      title: 'Fewer keys, fewer copies, fewer accidents',
      body: 'Keys stay encrypted and never reach the model. Files stay inside the workspace. Writes are atomic. One filtered exit redacts stored values from results, prompts, traces, logs and API responses alike.',
      points: [
        'AES-256-GCM at rest; secret_list answers with names and lengths only.',
        '{{secret:name}} is swapped inside the process, so an API key is never in a prompt.',
        'Paths are resolved inside their root: absolute paths, .. escapes and symlinks are refused.',
        'Policy rules and the consent gate put a human decision in front of a risky call.',
      ],
    },
  ],
}

export type ToolGroup = { name: string; body: string; tools: number }

/* The registry order and tool counts come from TOOL_GROUPS in the repository. */
export const TOOL_GROUPS: ToolGroup[] = [
  { name: 'Environment', tools: 2, body: 'Where am I, what do I have, what are the limits: toolchains, versions, missing tools with install hints.' },
  { name: 'Memory', tools: 5, body: 'Durable notes with tags, ranked search, append mode and per-write attribution, shared by every agent on the folder.' },
  { name: 'Skills', tools: 5, body: 'Procedures as SKILL.md folders, plus semantic search across the whole library.' },
  { name: 'Evolution', tools: 15, body: 'Version, diff and roll back a skill; propose reflections; save eval suites; profile token cost; snapshot and restore memory.' },
  { name: 'Graph', tools: 3, body: 'Link notes into a knowledge graph, walk the neighbours and pull the context around a topic.' },
  { name: 'Governance', tools: 2, body: 'Policy status and a what-if simulator, so a rule is tested before it blocks real work.' },
  { name: 'Audit', tools: 2, body: 'A signed audit bundle of traces, outcomes, consents and receipts, with an offline verifier.' },
  { name: 'Product', tools: 1, body: 'Five product metrics from records the server already keeps: time to first success, autonomy, cost per task, approval time and learning quality, with SLO alerts.' },
  { name: 'Sources', tools: 7, body: 'Import skills and MCP servers from GitHub, any git remote, a JSON index, skills.sh or the MCP registry, with provenance.' },
  { name: 'Tasks', tools: 4, body: 'One plan shared by every agent: todo, doing, done, dropped.' },
  { name: 'Agent self', tools: 3, body: 'The three inbox tools a running agent calls for its own queued commands: read, acknowledge and report the result.' },
  { name: 'Agents', tools: 19, body: 'The agent registry, tokens, activity and state, the command inbox, and swarms. The three inbox tools are shared with Agent self.' },
  { name: 'Secrets', tools: 3, body: 'API keys encrypted with AES-256-GCM, listed by name and length only.' },
  { name: 'HTTP', tools: 1, body: 'Any method with {{secret:name}} resolved in headers or body inside the process.' },
  { name: 'Web', tools: 1, body: 'Any page as text without a browser: title, text, links and status, with a size cap.' },
  { name: 'Files', tools: 6, body: 'Workspace-scoped reads, targeted edits and regex search that skips binaries and node_modules.' },
  { name: 'Git', tools: 5, body: 'Status, diff, log and branches, plus a commit tool behind the same validation as every other write.' },
  { name: 'PR', tools: 4, body: 'Prepare a branch and commit, open a pull request, read its status and check its CI results.' },
  { name: 'Deploy', tools: 3, body: 'Plan a deploy, run it and read its status; every plan names the commit and the target.' },
  { name: 'Test', tools: 4, body: 'Detect the runner, run the suite, parse the failures and rerun only what failed.' },
  { name: 'Outcomes', tools: 3, body: 'Record what a change actually achieved, then query and summarise outcomes per project.' },
  { name: 'Reflections', tools: 4, body: 'Grounded reflections with the evidence attached and a verification step, so a lesson is checkable.' },
  { name: 'Promotion', tools: 3, body: 'Promote or demote a skill on measured evidence, and compare two candidates before choosing.' },
  { name: 'Trajectory', tools: 5, body: 'Mine traces for repeated tool sequences, turn a sequence into a skill candidate and accept it when it proves out.' },
  { name: 'Evaluation', tools: 5, body: 'Golden tasks, eval runs, comparisons and schedules: a regression suite for the agent itself.' },
  { name: 'Routing', tools: 5, body: 'Save model prices, route a task to the cheapest model that fits, and keep a receipt for every decision.' },
  { name: 'Budget', tools: 5, body: 'Set a budget, check spend, forecast the next two weeks and report where the money goes.' },
  { name: 'Optimization advice', tools: 2, body: 'Advice generated from the journal, and the history of what was recommended before.' },
  { name: 'SQLite', tools: 4, body: 'List databases, read a schema, run a query and execute a statement, scoped to the home folder.' },
  { name: 'MCP bridge', tools: 7, body: 'List, add, sync, call and toggle other MCP servers, so one agent can use the tools of another.' },
  { name: 'Inference', tools: 4, body: 'Providers and models, a live connection test and one completion shape across families.' },
  { name: 'Automations', tools: 7, body: 'Cron jobs and webhooks with list, create, toggle and delete.' },
  { name: 'Sandbox', tools: 9, body: 'Isolated execution cells with policies, sessions, file checks and a reset, separate from argv.' },
  { name: 'Traces', tools: 5, body: 'Every call traced with size and cost, plus analysis, usage reports and the interaction log.' },
  { name: 'Handovers', tools: 3, body: 'The note one session leaves for the next: done, next, blockers, artefacts.' },
  { name: 'Tokens', tools: 3, body: 'Scoped dashboard tokens, hashed at rest and shown once.' },
  { name: 'Apps', tools: 5, body: 'Docker hosting: build, run, logs, control and remove, with the URL that answers now.' },
  { name: 'Cloudflare', tools: 4, body: 'Pages status, deploy, deployment history and delete, using the Direct Upload API.' },
  { name: 'Browser', tools: 9, body: 'Headless page reading, screenshots and browser sessions the agent can keep.' },
  { name: 'RAG', tools: 5, body: 'Collections, text ingestion, a workspace index and hybrid search with delete by document.' },
  { name: 'Workflows', tools: 6, body: 'Save a workflow, run it, read its runs and go back to an earlier version.' },
  { name: 'Prompts', tools: 5, body: 'Prompt templates with render, save, list and delete, shared across sessions.' },
  { name: 'Processes', tools: 4, body: 'Background processes that outlive the call: start, list, read logs from an offset, stop.' },
  { name: 'Orchestrator', tools: 10, body: 'Multi-agent workstreams: sync, path leases, contracts, handoffs and checkpoints.' },
  { name: 'Dojo scheduler', tools: 5, body: 'Scheduled practice runs for the agent: create, toggle, run now, delete.' },
  { name: 'Gateway', tools: 2, body: 'tool_dispatch and code_mode_exec; the gateway profile adds tool_search as its third meta-tool.' },
  { name: 'Goals', tools: 8, body: 'Goals with create, update, verify and close, so work has a definition of done.' },
  { name: 'Optimization journal', tools: 131, body: 'The optimisation journal and its analysis tools: insights, pruning, consolidation and the record of every change.' },
  { name: 'Artifacts', tools: 4, body: 'List, read, grep and delete artifacts the agent produced.' },
]

export const CHARTS = {
  eyebrow: 'The numbers, drawn',
  title: 'Every bar comes from the registry',
  sub: `${FACTS.tools} tools are not spread evenly. One group holds 131 of them, three hold a single tool, and a client profile decides how much of the catalogue a session pays for before it reads the task. The registry counts 367 entries because three tools sit in two groups; ${FACTS.tools} is the number of distinct tools. Nothing below is drawn by hand: the bars are generated from the registry and from measurements taken in the repository.`,
}

/*
  The comparison. Seven client profiles, each measured on the same run over
  `tools/list`. No competing product is named and no number about one is made
  up: the table compares the server with itself at seven sizes.
*/
export const COMPARE = {
  eyebrow: 'Before the first turn',
  title: 'The same server at seven sizes',
  sub: 'Tool definitions are paid on every connection, before the model reads the task. A client profile decides which groups travel with it, so a coding session does not pay for a catalogue it cannot call.',
  note: `Measured on ${MEASURED.ref}, ${MEASURED.date}, at 4 characters per token, the estimate the trace log uses. All ${FACTS.profiles} profiles ship with the server; a profile filters the catalogue, it does not start a second server. Gateway, coding, orchestrator, ops and full can write; minimal and research open read-only.`,
}

/*
  Results and errors in 0.1.64. Every number comes from
  console/docs/proof-agent-ux/results.md and results.json (15 Dec 2026, commit
  8fa860b); the API names and the elicitation list come from CHANGELOG.md and
  console/docs/operator-runbook.md section 40.
*/
export const RESULTS_FEATURE = {
  eyebrow: 'Results and errors · 0.1.64',
  title: 'Compact results, clearer errors',
  sub: `${RESULTS.tools} frequently used read and list tools return compact decision rows by default. Result tokens fall ${RESULTS.reductionPct.toFixed(1)}%, from ${RESULTS.fullTokens.toLocaleString('en-US')} to ${RESULTS.compactTokens.toLocaleString('en-US')}, and detail: "full" still returns the complete payload.`,
  stat: {
    value: `${RESULTS.reductionPct.toFixed(1)}%`,
    label: 'fewer result tokens',
    note: `${RESULTS.fullTokens.toLocaleString('en-US')} → ${RESULTS.compactTokens.toLocaleString('en-US')} tokens across ${RESULTS.tools} read/list tools.`,
  },
  points: [
    {
      title: 'Compact rows by default, full on request',
      body: 'Eleven read/list tools keep stable ids plus name/title and status in each row; detail: "full" returns the previous complete payload.',
    },
    {
      title: 'Errors carry a hint',
      body: 'Every error keeps its code and adds a hint with the repair step; schema validation names the field, type and allowed values.',
    },
    {
      title: 'Elicitation asks for one missing parameter',
      body: 'A client with the elicitation capability that omits one required read parameter gets one input_required form (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name); other clients keep the INVALID_ARGUMENTS error with a hint.',
    },
    {
      title: 'Cursor pagination',
      body: 'List tools accept cursor and limit and return a top-level nextCursor (null on the last page) plus one shared pagination object; legacy offset and limit still work.',
    },
  ],
  sourceMd: {
    label: 'console/docs/proof-agent-ux/results.md',
    href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md`,
  },
  sourceJson: {
    label: 'console/docs/proof-agent-ux/results.json',
    href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json`,
  },
  sourceRunbook: {
    label: 'console/docs/operator-runbook.md §40',
    href: `${REPO}/blob/main/console/docs/operator-runbook.md`,
  },
}

/*
  Short labels for the generated profiles in src/profile-data.ts. The group
  lists, tool counts and access levels come from the repository; only the label
  and the one-line blurb are written here.
*/
export type ProfileMeta = { id: string; label: string; blurb: string }

export const PROFILES: ProfileMeta[] = [
  { id: 'gateway', label: 'Gateway', blurb: 'Three meta-tools in context, the whole catalogue behind tool_search.' },
  { id: 'minimal', label: 'Minimal', blurb: 'Memory, skills, environment and sources. The smallest schema worth having.' },
  { id: 'coding', label: 'Coding', blurb: 'Files, git, test, sandbox, memory, skills and artifacts: 40 tools.' },
  { id: 'orchestrator', label: 'Orchestrator', blurb: 'Path leases, contracts, goals and handovers for several agents on one folder.' },
  { id: 'research', label: 'Research', blurb: 'RAG, knowledge graph, web, HTTP, prompts and sources, read-only.' },
  { id: 'ops', label: 'Ops', blurb: 'Traces, budget, workflows, automations, SQLite and the MCP bridge.' },
  { id: 'full', label: 'Full', blurb: 'Every group in the registry, with no filter at all.' },
]

/* The registry id of a group: 'Optimization advice' becomes 'optimization_advice'. */
export const groupKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')

export const FAQ = {
  eyebrow: 'Questions',
  title: 'Asked before the first install',
  sub: 'Keys, cost, data, hosts and limits, answered the way the repository answers them. Every claim has a file or a test behind it.',
  items: [
    {
      q: 'Do I need an API key to start?',
      a: 'No. Install the package, register it with your host, and every local tool works: files, memory, skills, git, tests, SQLite and the sandbox. The five assist tools — summary, diff review, commit message, error explanation and changelog — answer from the text you give them with no key and no network. A key is needed only for inference and the features that call a model.',
    },
    {
      q: 'Is the package on npm?',
      a: 'Not yet. Build it in the repository with npm pack and install the tarball, as the three steps above show. The installed copy runs from its own node_modules, so it never reaches back into the checkout.',
    },
    {
      q: 'Which hosts work with it?',
      a: 'Claude Code, Claude Desktop, Cursor and VS Code with Copilot agent mode. --print-host-config all writes registration JSON for each of them, with absolute paths already resolved.',
    },
    {
      q: 'Where does my data live?',
      a: 'In one folder, AGENT_ENV_HOME. State is JSON and SQLite, skills are folders with a SKILL.md, secrets are encrypted files with 0600 rights. Nothing hides in a database you cannot read: ls, diff, tar and rm work on it.',
    },
    {
      q: 'What does it cost to run?',
      a: 'The licence is MIT, with no seat, subscription or hosted plan. You pay for the model you already use, and the budget tools measure, cap and forecast that spend before it surprises you. The local assist tools cost nothing.',
    },
    {
      q: 'Can two agents share one folder?',
      a: 'Yes. Both read the same memory, skills, goals and handovers, and every write records the agent and the session. A path lease keeps two agents off the same files, a contract fixes the interface before either writes code, and a handover passes the work on with done, next and blockers.',
    },
    {
      q: 'Is Docker or a browser required?',
      a: 'No. Docker is needed only for the app_* hosting tools, a Chromium-family browser only for browser_*, and a Cloudflare token only for Pages. Everything else runs with Node alone.',
    },
    {
      q: 'How is it tested?',
      a: `${FACTS.suites} test suites run the server and the console against a temporary home, so real data is never touched. Separate jobs use real Docker and a real Chromium. CI runs the same suites on every push to main.`,
    },
    {
      q: 'How do I keep the context small?',
      a: `Pick a client profile: coding keeps ${MEASURED.manifest.coding.tools} tools from ${MEASURED.manifest.coding.groups} groups in context, gateway keeps ${MEASURED.manifest.gateway.tools} meta-tools instead of ${MEASURED.manifest.full.tools}. Every result is also capped, so one long log cannot fill the window.`,
    },
    {
      q: 'What are the limits?',
      a: 'Stated plainly in Proof: the sandbox is isolated by policy, not by a hypervisor; memory search is exact-word and takes about a second over 10,000 notes; the browser reads one page per call; Pages was tested against a local stand-in, not a live account.',
    },
  ],
}

export const KNOWLEDGE = {
  eyebrow: 'Memory, skills, handovers',
  title: 'A memory that outlives the window',
  sub: 'One folder holds everything the agent learned. Notes are JSON files, skills are folders with SKILL.md and a version history, handovers are one file per session. You can read them, diff them, back them up and delete them with normal tools.',
  features: [
    { title: 'Ranked, not fuzzy', body: 'Every query word must match, and the score prefers an exact key (100) over a tag (25) over the body (8). The newest note wins a tie, and each hit carries a 200-character snippet plus matched fields.' },
    { title: 'Shared by every agent', body: 'Two sessions on the same folder read and write the same notes, skills, goals and handovers. Every write records the agent and the session; appended lines are locked, so two writers never lose text.' },
    { title: 'Versioned skills', body: 'A skill keeps its versions and a diff, so a bad rewrite is one rollback away. Semantic search finds the right skill without a tag guess.' },
    { title: 'Portable by design', body: 'Point the memory, skills and handovers directories at a shared disk, an NFS mount or a git repository and the whole team shares the library. Secrets, tokens and traces stay local.' },
  ],
  bench: {
    title: 'Memory at scale, measured',
    note: 'The fixture runs through the same search path the tool uses. No index, no cache, no stale second source of truth.',
    rows: [
      { notes: '1,000 notes', p50: '97 ms', p95: '163 ms' },
      { notes: '10,000 notes', p50: '1,010 ms', p95: '1,153 ms' },
      { notes: '10,000 writes', p50: '851 ms total', p95: 'linear' },
    ],
  },
}

export const COORDINATION = {
  eyebrow: 'Several agents, one plan',
  title: 'Nothing is done twice',
  sub: 'Sharing a folder is half of it. Without a rule, two agents read the same task, both start it and both report success. A lease fixes that, and the orchestrator keeps the paths apart.',
  cards: [
    { title: 'A path lease, not a promise', body: 'orchestrator_claim_paths takes the files a workstream needs. A live lease keeps another agent out of those paths, and a checkpoint shows what is finished before a handoff.' },
    { title: 'Contracts before code', body: 'orchestrator_publish_contract writes the interface both agents code against, so parallel branches meet at the same shape instead of merging by guesswork.' },
    { title: 'Goals with a check', body: 'goal_verify turns “done” into a claim the agent has to prove. The plan, the goal and the handover are plain records in the same folder.' },
  ],
}

/* w and h are the file's own pixel size, so the figure keeps its shape while it loads. */
export type ConsoleShot = { file: string; alt: string; caption: string; w: number; h: number }

/*
  Real captures of the console, committed in public/images/: the Overview, the
  catalogue, the MCP fleet, the coordination hub and the Dojo. Each one is a
  2880x1800 PNG taken from the built console at 1440x900 with deviceScaleFactor
  2, in the phosphor theme. The console follows the operator's language, so
  these run its Polish interface.
*/
export const CONSOLE_SHOTS: ConsoleShot[] = [
  {
    file: 'console-overview.png',
    alt: 'Overview in the phosphor theme: the tools-by-group table, recent traces with 0 errors, the agent executive summary and the MCP client configuration for the coding profile.',
    caption: 'Overview: the tools-by-group table, recent traces with 0 errors, the agent executive summary and the coding profile that keeps 40 tools in context.',
    w: 2880,
    h: 1800,
  },
  {
    file: 'console-catalog.png',
    alt: 'Catalogue and bridge: 364 registered tools in 49 groups, a search field and group and policy filters, a tool list with each tool’s group and schema cost, and the memory_set call form with its JSON input schema.',
    caption: 'Catalogue and bridge: 364 tools in 49 groups with group, policy and schema cost, next to the memory_set schema and call form.',
    w: 2880,
    h: 1800,
  },
  {
    file: 'console-fleet.png',
    alt: 'MCP fleet overview: 2 of 2 servers online, a 19 ms heartbeat, 100% tool success over 23 calls, 0% error rate, and a card per server with invocations, latency p50 and p95, and the error breakdown.',
    caption: 'Fleet: two servers online, a 19 ms heartbeat, 100% success over 23 calls and one live analytics card per server.',
    w: 2880,
    h: 1800,
  },
  {
    file: 'console-coordination.png',
    alt: 'Coordination hub: 82% environment readiness, 2 of 3 board facts confirmed, 2 semantic locks, 4 agents online, 4 role packs and 7 shared memories, above the dependency doctor that lists four skills missing from the store.',
    caption: 'Coordination hub: readiness at 82%, four agents online, seven shared memories, and the dependency doctor naming the skills that are missing.',
    w: 2880,
    h: 1800,
  },
  {
    file: 'console-dojo.png',
    alt: 'Dojo runner: auto-scale concurrency on with 4 slots, 3400 MB free RAM and 0 of 96 000 tokens spent, then the skill suggestion engine offering six MCP tools with a predicted +25%, +25% and +22% success gain.',
    caption: 'Dojo: auto-scale concurrency with four slots and 3400 MB free, then six suggested tools with their predicted success gain.',
    w: 2880,
    h: 1800,
  },
]

export const BUDGET = {
  eyebrow: 'Context and cost budget',
  title: 'The only server that tells you what it costs',
  sub: 'A context window is the scarcest resource an agent spends. Every tool result is paid again on every later turn, so a 20,000-token read is not one expensive call. This server measures what it returns, records the cost and turns the history into a forecast.',
  stats: [
    { value: `${FACTS.groups}`, label: 'groups you can hide', note: 'A profile exposes only the groups a session needs.' },
    { value: `${FACTS.profiles}`, label: 'client profiles', note: 'gateway, minimal, coding, orchestrator, research, ops and full.' },
    { value: `${gatewaySavedPct}%`, label: 'less schema per turn', note: 'The gateway profile keeps three meta-tools in context instead of the catalogue.' },
  ],
  advice: {
    title: 'What the budget tools tell the agent',
    items: [
      'budget_status shows spend against the limit, and budget_forecast projects the next 14 days from history and planned tasks.',
      'usage_report names the heaviest calls, the repeated calls and the tokens they wasted.',
      'trace_analyze turns latency, failures and token spend into one table per tool.',
      'route_report shows which model handled each task, and what the cheaper route would have cost.',
    ],
  },
  filter: {
    title: 'Cut the catalogue before the first turn',
    body: 'Tool definitions are paid on every connection, before the model reads the task. A profile picks the groups a client needs: Cursor and Claude Code can run the coding profile, a research agent the research profile, and the gateway profile puts three meta-tools (tool_search, tool_dispatch, code_mode_exec) in front of the rest.',
    code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
    after: 'A coding session pays for coding groups, not for the whole catalogue.',
  },
}

export const AI = {
  eyebrow: 'AI, local first',
  title: 'One call shape, any provider',
  sub: 'Provider list, model list, a live test and one completion shape across OpenAI, Anthropic, Gemini, local Ollama and any OpenAI-compatible gateway. When you do not name a provider, the five assist tools answer from the text itself with no key and no network.',
  matrix: {
    columns: ['Provider', 'Chat', 'Stream', 'Embeddings'],
    rows: [
      { name: 'OpenAI', chat: true, stream: true, embed: true },
      { name: 'OpenAI-compatible', chat: true, stream: true, embed: true },
      { name: 'Anthropic', chat: true, stream: true, embed: false },
      { name: 'Google Gemini', chat: true, stream: true, embed: true },
      { name: 'Ollama (local)', chat: true, stream: true, embed: true },
    ],
  },
  assist: [
    { name: 'ai_summarize', body: 'Extractive summary: the highest-scoring sentences in reading order. It cannot invent a fact; it can only leave one out.' },
    { name: 'diff_review', body: 'Rules over added lines: merge markers, private keys, secrets, debug output, skipped tests, .env files, TODOs and wide changes.' },
    { name: 'commit_message', body: 'A conventional subject derived from the paths and the change, with every file listed in the body.' },
    { name: 'explain_error', body: 'Parses a stack trace or CI log, resolves every frame on disk and ranks the likely causes with the next step.' },
    { name: 'changelog_draft', body: 'Groups commits into breaking, features, fixes and the rest, and writes Markdown ready for a release body.' },
  ],
  points: [
    'Keys come from the environment or the encrypted store and are used in-process: never returned, traced or echoed in an error.',
    'A provider can be tested before a task depends on it, with ai_provider_test.',
    'Model prices are recorded, so a routing decision is a number, not a guess.',
    'A stream that ends early is reported as incomplete, never as a whole answer.',
  ],
}

export const HOSTING = {
  eyebrow: 'Shipping',
  title: 'A URL, a rollback and the audit to match',
  sub: 'Two hosts in one server: Docker for anything that needs a container, Cloudflare Pages for a static site that must answer with your machine off. Both come back with the URL that answers now.',
  tracks: [
    {
      tag: 'Docker',
      title: 'Apps with a port',
      body: 'app_deploy builds a Dockerfile, runs an image or brings up a compose project, publishes a port, waits on a health path and reports the URL. Restart policy, memory and CPU limits, workspace-only mounts and 0600 env files are part of the call.',
      points: ['Logs, start, stop, restart and remove without a rebuild', 'Docker labels make every container findable', 'A refused redeploy keeps the live app answering'],
    },
    {
      tag: 'Cloudflare Pages',
      title: 'Sites with a hostname',
      body: 'pages_deploy uploads a built folder through the Direct Upload API, using the exact BLAKE3 asset key Cloudflare expects. Identical files are uploaded once and a missing asset cache is not fatal.',
      points: ['Deployment history, newest first', 'Production rollback restores the last good publish', 'Custom domains, with the record named for you'],
    },
    {
      tag: 'Audit bundle',
      title: 'A record you can verify',
      body: 'audit_bundle packages traces, outcomes, consents, receipts and state hashes into one signed JSON file. audit_verify checks it offline, compares bytes with the canonical form and names the record that changed.',
      points: ['Ed25519 signature over a canonical payload', 'A changed byte names the section and record', 'Refusal and failed verification are different outcomes'],
    },
  ],
}

export const SECURITY = {
  eyebrow: 'Security',
  title: 'Keys stay inside. Paths stay inside.',
  sub: 'The agent works with your API keys and your files without reading either. Path containment, atomic writes, a redaction filter on every exit, scoped tokens and a consent gate hold the line, and each rule has a regression test.',
  items: [
    { title: 'Secrets encrypted at rest', body: 'secret_set encrypts a value with AES-256-GCM under a key kept outside the store. The directory is 0700 and every file is 0600. secret_list answers with names and lengths, never a value.' },
    { title: 'Exchanged, not exposed', body: 'http_request and the inference tools take {{secret:name}} and swap it inside the process. The value never reaches the model, the trace, a progress note or an error message.' },
    { title: 'One filtered exit', body: 'Every stored value becomes «redacted:name» in tool results, resources, prompts, listing titles, the trace log, log lines and API responses. MCP has a single filtered door, so a new channel cannot bypass it.' },
    { title: 'The workspace is a wall', body: 'fs_* never leaves AGENT_ENV_WORKSPACE_DIR: absolute paths and .. escapes are refused before a syscall, symlinks are not followed, binaries and node_modules are skipped.' },
    { title: 'Consent gate', body: 'A risky tool can require approval. The request carries the argument hash, the tool, the session and an expiry, and an agent cannot approve its own call.' },
    { title: 'Tokens shown once', body: 'Dashboard tokens are stored as SHA-256 hashes, compared in constant time and scoped per endpoint. Agent tokens cannot mint tokens. The console binds to 127.0.0.1 by default.' },
  ],
  guard: {
    title: 'Policy rules and the command guard',
    items: ['require_approval on a tool pattern', 'policy_simulate before a rule ships', 'absolute paths and .. refused', 'sandbox isolation per cell', 'no shell interpolation', 'read-only git by default'],
    note: 'A guard against accidents, not a container. A deliberate command can still walk the filesystem within your user’s rights, so run the server as a user with only the access an agent should have.',
    },
  hardening: [
    'A security review of the console found holes — a role that widened scopes, unlimited passcode guesses, missing security headers, 0644 token files and an HTML error page — and closed every one with a regression test.',
    'The console sends a CSP with script-src self, frame-ancestors none and object-src none, plus nosniff, frame, referrer and permissions headers.',
    'Logins lock after repeated failures and answer 429 with Retry-After.',
    'The audit bundle proves what happened after the fact: content digest, event root and an Ed25519 signature over both.',
  ],
}

export const CONSOLE = {
  eyebrow: 'The console',
  title: 'The best view of an agent you can get locally',
  sub: 'One command serves the console on 127.0.0.1:4319 and prints one admin token, once. It reads the same files the server writes, so it works while a session runs, and the same data is a JSON API for scripts.',
  command: 'node dist/index.js --ui',
  tabs: [
    { name: 'Overview', body: 'Sessions, calls, failures and where everything lives.' },
    { name: 'Tool catalogue', body: 'All registered tools, with provider, policy, schema cost and a call form.' },
    { name: 'Cost attribution', body: 'Token and dollar cost per agent and project, with budget alerts and a 14-day forecast.' },
    { name: 'Safe sandboxes', body: 'Isolated execution cells, their policy, limits, file checks and an execution register.' },
    { name: 'Consent gate', body: 'The approval queue, active policy rules, the compliance auditor and a what-if simulator.' },
    { name: 'Audit', body: 'The 10-pillar audit, the optimisation journal and the skill matrix.' },
    { name: 'Traces', body: 'What ran, when, in which session, how long and whether it failed.' },
    { name: 'Memory and skills', body: 'The library, with versions, provenance, contributors and delete.' },
    { name: 'Orchestrator', body: 'Workstreams, path leases, contracts and handoffs.' },
    { name: 'Apps', body: 'Docker engine state and every hosted app with URL, logs and controls.' },
    { name: 'Pages', body: 'Every Pages project, its deployments and a rollback.' },
    { name: 'Tokens', body: 'Who holds a token, what it may do and when it was last used.' },
    { name: 'Agent Control Center', body: 'The agent registry, a token per agent, the command inbox, the swarm board and the stats of the fleet.' },
  ],
  scopes: ['traces:read', 'traces:write', 'handovers:read', 'handovers:write', 'memory:read', 'apps:read', 'apps:write', 'dns:read', 'dns:write', 'agents:read', 'agents:write', 'agents:command', 'admin'],
}

/*
  The Agent Control Center, from 0.1.26. The tool names are in the registry's
  `agents` group; the proof line is the fleet of the live MCP run committed in
  console/docs/proof-agent-control/mcp-proof.json.
*/
export const AGENTS = {
  eyebrow: 'Agent control',
  title: 'The whole fleet on one desk',
  sub: '0.1.26 put every agent in one store. The registry keeps a history per agent, the token is minted once and stored as a hash, commands move through an inbox, and swarms write the same board the console shows.',
  tools: [
    { name: 'agent_create', body: 'Registers an agent with a stable agt_ id, mints its token once and writes the first history entry.' },
    { name: 'agent_list', body: 'The fleet with name, role, model, profile, allowed groups, state and last activity.' },
    { name: 'agent_get', body: 'One agent, its limits, its token prefix and the append-only change history.' },
    { name: 'agent_update', body: 'Name, role, model, profile, allowed groups and limits, with before and after in the history.' },
    { name: 'agent_disable', body: 'Takes one agent out of service without deleting its records.' },
    { name: 'agent_enable', body: 'Puts a disabled agent back in service.' },
    { name: 'agent_rotate_token', body: 'Mints a new token, shows it once and revokes the old one.' },
    { name: 'agent_revoke_token', body: 'Revokes the agent token; the hash stays in the registry for the audit.' },
    { name: 'agent_activity', body: 'Calls, errors, tokens and cost per agent, read from the trace log and the cost ledger.' },
    { name: 'agent_stats', body: 'Success rate, median latency, the top five tools, a 14-day timeline and one state per agent.' },
    { name: 'agent_state', body: 'One state per agent: idle, working, waiting, blocked or error.' },
    { name: 'agent_command_send', body: 'Puts a command in an agent inbox with a priority.' },
    { name: 'agent_inbox', body: 'The commands an agent reads in its own MCP session.' },
    { name: 'agent_command_ack', body: 'The agent takes a command: queued or sent becomes ack.' },
    { name: 'agent_command_result', body: 'The agent closes a command as done or failed, with the result attached.' },
    { name: 'swarm_create', body: 'A swarm of agents on one task, in parallel, in sequence or with a lead who decides.' },
    { name: 'swarm_list', body: 'Every swarm with its mode, task, members and progress.' },
    { name: 'swarm_run', body: 'Splits the task by mode and shows who did what.' },
    { name: 'swarm_status', body: 'The current state of one swarm and its members.' },
  ],
  flow: ['queued', 'sent', 'ack', 'done', 'failed'],
  proof: {
    label: 'mcp-proof.json',
    href: `${REPO}/tree/main/console/docs/proof-agent-control`,
    body: 'A live MCP run created Atlas-9ehn and Forge-9ehn, sent one command, acknowledged it, closed it, ran a two-agent swarm and read the fleet. 3 calls, 0 errors, 0 Polish letters in the answers.',
  },
  scopes: ['agents:read', 'agents:write', 'agents:command'],
}

/*
  Eight themes. The accent hex values and the four contrast pairs come from
  console/src/index.css and console/docs/themes.md; suite 81 computes the same
  pairs on every run and fails below the threshold.
*/
export const THEMES = {
  eyebrow: 'Eight themes',
  title: 'A theme is a set of colours, not a coat of paint',
  sub: 'The console ships eight themes. No view names a colour and no view carries a dark: variant, so the charts, the login screen and the error screens follow the palette. Suite 81 reads the tokens and computes every contrast pair.',
  required: 'text on background 4.5:1 · muted text on surface 4.5:1 · accent on background 4.5:1 · accent on surface 3:1',
  items: [
    { id: 'phosphor', name: 'Phosphor', look: 'Retro terminal: black glass, orange phosphor, scanlines', accent: '#ff9f2e', contrast: [10.52, 6.14, 9.36, 8.66], fallback: true },
    { id: 'paper', name: 'Paper', look: 'Light and minimal: white cards, ink text', accent: '#a03d00', contrast: [15.96, 7.11, 6.09, 6.64], fallback: false },
    { id: 'graphite', name: 'Graphite', look: 'Dark grey with a cool blue accent', accent: '#7cc4ff', contrast: [15.3, 7.28, 9.48, 8.51], fallback: false },
    { id: 'sand', name: 'Sand', look: 'Warm beige and brown, easy in daylight', accent: '#8a4a10', contrast: [11.91, 6.8, 5.73, 6.41], fallback: false },
    { id: 'nord', name: 'Nord', look: 'Cold blue-grey in the northern style', accent: '#8fd0e1', contrast: [10.84, 6.94, 7.3, 5.88], fallback: false },
    { id: 'contrast', name: 'Contrast', look: 'Black and white with vivid signals, for weak eyesight', accent: '#ffe600', contrast: [21.0, 16.16, 16.57, 15.62], fallback: false },
    { id: 'solarized', name: 'Solarized', look: 'Solarized Light: cream paper, teal ink', accent: '#00607f', contrast: [12.05, 6.24, 6.53, 5.75], fallback: false },
    { id: 'pastel', name: 'Pastel', look: 'Soft rose and violet, muted contrast', accent: '#8a2f7a', contrast: [12.33, 6.34, 6.99, 7.49], fallback: false },
  ],
  note: 'Suite 82 then scans every line under console/src and fails on a dark: variant, a palette shade, an arbitrary colour class or a hard-coded chart colour. One exception exists: the preview swatches that must show another theme before it is chosen.',
  source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
}

/*
  Six active languages. The key count is checked in all six locale files on
  main (6 030), the 38 routes are from console/docs/proof-i18n/uk/audit.md and
  console/docs/proof-i18n/fr/audit.md, and the 14 Polish letters come from
  console/docs/i18n-backlog.json.
*/
export const LANGUAGE_KEYS = 6030

export type LanguageCatalog = { id: string; keys: number; display: string; tone: 'brand' | 'proof' | 'amber' | 'faint' }

export const LANGUAGE_CATALOGS: LanguageCatalog[] = [
  { id: 'pl', keys: LANGUAGE_KEYS, display: '6 030', tone: 'brand' },
  { id: 'en', keys: LANGUAGE_KEYS, display: '6 030', tone: 'proof' },
  { id: 'de', keys: LANGUAGE_KEYS, display: '6 030', tone: 'amber' },
  { id: 'es', keys: LANGUAGE_KEYS, display: '6 030', tone: 'proof' },
  { id: 'uk', keys: LANGUAGE_KEYS, display: '6 030', tone: 'proof' },
  { id: 'fr', keys: LANGUAGE_KEYS, display: '6 030', tone: 'amber' },
]

export const LANGUAGES = {
  eyebrow: 'Languages',
  title: 'Polish by default, six languages in the console',
  sub: 'One catalog of 6 030 keys in each of six languages serves the console. The switch is saved before the first paint and re-renders without a reload: the shell, the modals and every view follow it, and the text the server returns follows the same choice.',
  stats: [
    { value: '6 030', label: 'keys in each catalog', note: 'pl.ts is the key list; en.ts, de.ts, es.ts, uk.ts and fr.ts each carry the same 6 030 keys.' },
    { value: '6', label: 'active languages', note: 'pl, en, de, es, uk and fr are wired in console/src/lib/i18n.ts.' },
    { value: '38', label: 'console routes', note: 'All 38 routes were audited in Ukrainian and French with 0 fallback strings and 0 overflow on 15 December 2026.' },
    { value: '14', label: 'Polish letters left in code', note: 'One file, src/server/trace-prompt-optimizer.ts. The backlog lets it fall, never rise.' },
  ],
  points: [
    { title: 'No reload', body: 'Settings → Language, a sidebar row and the login screen switch the language. App sets it before the tree renders and re-renders every view.' },
    { title: 'Server text follows too', body: 'console/src/server/i18n-server.ts resolves ?lang, then Accept-Language, then Polish, for pl, en, de, es, uk and fr. Seeded demo records and server text answer in that language.' },
    { title: 'Plurals and dates by Intl', body: 'plural() picks the form with Intl.PluralRules, and formatNumber, formatDate and formatRelative use pl-PL, en-GB, de-DE, es-ES, uk-UA or fr-FR, so a table footer and a chart axis agree.' },
    { title: 'French joins with the polite form', body: 'French (“vous”) ships as the sixth catalog in console/src/lib/locales/fr.ts, with the language switch, ?lang=fr and the 38-route audit in console/docs/proof-i18n/fr/audit.md.' },
  ],
  source: { label: 'console/src/lib/i18n.ts', href: `${REPO}/blob/main/console/src/lib/i18n.ts` },
  audit: { label: 'console/docs/proof-i18n/uk/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/uk/audit.md` },
  auditFr: { label: 'console/docs/proof-i18n/fr/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/fr/audit.md` },
  backlog: { label: 'console/docs/i18n-backlog.json', href: `${REPO}/blob/main/console/docs/i18n-backlog.json` },
}

/*
  Distribution, from 0.1.29 and docs/distribution.md: the npm archive, the
  container image and the composite action. The numbers are the ones CI printed.
*/
export const DISTRIBUTION = {
  eyebrow: 'Distribution',
  title: 'One server, three ways to install it',
  sub: 'The repository builds an npm archive, a container image and a composite GitHub Action. Each one is proved in CI, and docs/distribution.md states what is built, what is checked and what only the owner can do.',
  tracks: [
    {
      name: 'npm archive',
      command: 'npm pack  →  agent-env-mcp-server-0.2.0.tgz',
      body: '263 files, 534 kB packed and 2.2 MB unpacked: dist with JavaScript, source maps and types, README, CHANGELOG, LICENSE, mcp.example.json and docs. No node_modules, no proof screenshots, no state, no .env.',
      points: ['npm publish --dry-run passes', 'A global install answers --version, --help and a real MCP handshake', 'Not on npm yet: the publish needs the owner account'],
    },
    {
      name: 'Container image',
      command: 'docker pull ghcr.io/lukaszzatos/mcp-aio',
      body: 'A multi-stage Dockerfile on node:22-alpine, runtime dependencies only, the unprivileged node user, /data as the AGENT_ENV_HOME volume and the dashboard on 0.0.0.0:4319 with a healthcheck on GET /api/health.',
      points: ['Built and probed in CI on a real Docker runner', '65.7 MiB, health returned {status: ok}, MCP probe answered', 'Pushed on main only, tagged with the commit SHA and latest'],
    },
    {
      name: 'GitHub Action',
      command: 'uses: LukaszZAtos/mcp-aio/.github/actions/agent-env@main',
      body: 'The composite action installs the server from a version or a local tarball, starts the dashboard with the token it is given, waits for /api/health and runs an MCP handshake.',
      points: ['Inputs: version, tarball, home, token, port', 'Outputs: version, url, home', 'A CI job uses it exactly as a user would'],
    },
  ],
  note: 'Four items need the owner: the npm publish, the MCP registry entry, the ghcr package visibility and the macOS and Windows runners.',
  source: { label: 'docs/distribution.md', href: `${REPO}/blob/main/docs/distribution.md` },
}

export const VERIFY = {
  eyebrow: 'Proof',
  title: 'Verified, not just compiled',
  sub: `${FACTS.suites} test suites run the server, the console and their API against a temporary home, so they never touch real data. A separate real-Docker check proves hosting, and a real Chromium job proves the browser.`,
  checks: [
    { value: String(FACTS.suites), label: 'test suites', note: 'Tool groups, the resources, the prompt, the console page, its auth and its API.' },
    { value: String(FACTS.tools), label: 'tools exercised', note: 'Every registered tool is called at least once by the suite.' },
    { value: String(FACTS.groups), label: 'groups covered', note: 'From memory and files to audit, orchestrator and the gateway.' },
  ],
  proven: [
    'A second agent’s claim on a live path lease is refused and leaves the file untouched; concurrent claims end with exactly one winner.',
    'An exact memory key outranks a note that only mentions it; a two-word query needs both words; the archive is read back by the system tar.',
    'A revoked token answers 401 at once; an oversized body is refused; a token with apps:read cannot take an app down.',
    'A changed byte in an audit bundle names the section and record; a changed signature gives its own error code.',
    'A process left running when its server closes is gone within ten seconds.',
  ],
  limits: {
    title: 'What it does not do, stated plainly',
    items: [
      'The sandbox is isolated by policy, not by a hypervisor. Docker access is effectively root on the host, so give it the rights you mean.',
      'No vector index in memory: ranking is exact-word, and 10,000 notes cost about a second per search.',
      'Git writes go through one commit tool with validation; push and reset stay in the sandbox where a human can see the command.',
      'The browser reads one page per call unless a browser session is opened: no clicks, cookies or logins.',
      'Pages was tested against a local stand-in for the Cloudflare API, not a live account; the first real deploy is yours.',
      'The MCP server package is not on npm yet: install from the repository or the tarball.',
    ],
  },
}

export const INSTALL = {
  eyebrow: 'Quickstart',
  title: 'From clone to a registered server',
  sub: 'You need Node, a POSIX shell and an MCP host. Docker, a Chromium-family browser and an AI key are optional: without a key the local assist tools still work and only model-backed features stay off.',
  steps: [
    {
      title: 'Build the package',
      body: 'From the repository. npm pack writes a tarball, so the installed copy runs from its own node_modules and never reaches back into this checkout.',
      code: ['cd console/agent-env-mcp-server', 'npm ci', 'npm run build', 'npm pack'],
    },
    {
      title: 'Install it beside your data folder',
      body: 'AGENT_ENV_HOME holds every store: JSON state, SQLite, logs, tokens and the operator passcode hash. The workspace is a separate variable, so one home can serve several projects.',
      code: ['mkdir -p "$HOME/agent-env" && cd "$HOME/agent-env"', 'npm init -y', 'npm install /path/to/agent-env-mcp-server.tgz'],
    },
    {
      title: 'Register it with your host',
      body: '--check reports browser, Docker and toolchains as ready or missing. --print-host-config all writes ready-to-paste registration for Claude Code, Claude Desktop, Cursor, VS Code and generic JSON.',
      code: ['./node_modules/.bin/agent-env-mcp --check', './node_modules/.bin/agent-env-mcp --print-host-config all'],
    },
  ],
  config: {
    title: 'What the host registration looks like',
    body: 'Paths and environment resolved to absolute values by --print-host-config.',
    json: [
      '{',
      '  "mcpServers": {',
      '    "agent-env": {',
      '      "command": "node",',
      '      "args": ["/home/you/agent-env/node_modules/agent-env-mcp-server/dist/index.js"],',
      '      "env": {',
      '        "AGENT_ENV_HOME": "/home/you/agent-env",',
      '        "AGENT_ENV_WORKSPACE_DIR": "/home/you/your-project",',
      '        "AGENT_ENV_AGENT_LABEL": "planner"',
      '      }',
      '    }',
      '  }',
      '}',
    ],
  },
  requirements: [
    { app: 'MCP server', needs: 'Node 20 or newer, and an MCP host: Claude Code, Claude Desktop, Cursor or VS Code with Copilot agent mode.' },
    { app: 'Console', needs: 'Node 22.13 or newer. It uses the built-in node:sqlite module.' },
    { app: 'Optional', needs: 'Docker with a running daemon for app_*, a Chromium-family browser for browser_*, and a Cloudflare token for Pages.' },
  ],
}

export const CTA = {
  title: 'Give your agent the best room in the house',
  sub: 'MIT licensed, runs on your machine, and keeps its state in one folder you can read, diff, back up or delete with normal tools. No seats, no subscription, no vendor in the loop.',
  primary: { label: 'View on GitHub', href: REPO },
  secondary: { label: 'Read the docs', href: DOCS },
}

export const FOOTER = {
  blurb: 'An MCP server and console that give a coding agent memory, skills, files, a sandbox, goals, hosting and an audit trail, with a view for the human watching it.',
  columns: [
    { title: 'Product', links: [{ label: 'Why it pays', href: '/#savings' }, { label: 'Numbers', href: '/#charts' }, { label: `All ${FACTS.tools} tools`, href: '/#tools' }, { label: 'Profiles', href: '/#compare' }, { label: 'Security', href: '/#security' }, { label: 'Console', href: '/#console' }, { label: 'Install', href: '/#install' }, { label: 'Questions', href: '/#faq' }] },
    { title: 'Inside', links: [{ label: 'Agent control', href: '/#agents' }, { label: 'Themes', href: '/#themes' }, { label: 'Languages', href: '/#languages' }, { label: 'Distribution', href: '/#distribution' }] },
    { title: 'Docs', links: [{ label: 'Console README', href: TOOL_REF }, { label: 'Architecture', href: `${REPO}/blob/main/docs/all-in-one-plan.md` }, { label: 'Changelog', href: `${REPO}/blob/main/console/CHANGELOG.md` }, { label: 'Troubleshooting', href: TOOL_REF }] },
    { title: 'Repository', links: [{ label: 'mcp-aio on GitHub', href: REPO }, { label: 'Issues', href: ISSUES }, { label: 'MIT licence', href: `${REPO}/blob/main/LICENSE` }] },
  ],
  legal: '© 2026 MCP-AIO · MIT licence · The server, the console and this site live in the mcp-aio repository.',
}

export const NOT_FOUND = {
  eyebrow: 'Error 404',
  title: 'No such tool',
  sub: 'The address does not match any page. It may have moved, or the link has a typo.',
  primary: { label: 'Back to home', href: '/' },
  secondary: { label: 'Read the docs', href: DOCS },
}
