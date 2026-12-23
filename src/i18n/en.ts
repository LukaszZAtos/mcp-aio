/*
  The English catalogue: every visible string on the site. German lives in
  de.ts with the same shape, typed against `Copy`, and is loaded only when
  selected. Numbers still come from src/facts.ts and src/chart-data.ts.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import { shellEn } from './shell/en'
/* Nav copy lives in ./shell/en.ts so the first load stays small; its entries keep the same shape, e.g. { id: 'start', label: ... }. */

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = MEASURED.date
export const en = {
  ...shellEn,
  cost: {
    heading: {
      eyebrow: 'Why it pays',
      title: 'Most agent time is lost to four costs',
      sub: 'Time, money, context and risk: each one measured, none asserted.',
    },
    cards: [
      {
        kicker: 'Time',
        title: 'Knowledge that never starts from zero',
        body: 'Memory, skills, goals, the shared plan and handovers live in one folder. A new session reads the briefing and continues where the last one stopped, instead of rediscovering the project.',
        points: [
          'A briefing opens a session with roots, plan, secret names, the newest handovers and the memories that match the goal.',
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
          `The gateway profile keeps ${MEASURED.manifest.gateway.tools} tools in context: ${fmt(MEASURED.manifest.gateway.tokens)} tokens against ${fmt(MEASURED.manifest.full.tokens)} for full, ${gatewaySavedPct}% fewer schema tokens per turn.`,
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
    stats: [
      { value: `${FACTS.groups}`, label: 'groups you can hide', note: 'A profile exposes only the groups a session needs.' },
      { value: `${FACTS.profiles}`, label: 'client profiles', note: 'gateway, minimal, coding, orchestrator, research, ops and full.' },
      { value: `${gatewaySavedPct}%`, label: 'less schema per turn', note: 'The gateway profile keeps its gateway tools in context instead of the catalogue.' },
    ],
    filter: {
      title: 'Cut the catalogue before the first turn',
      body: 'Tool definitions are paid on every connection, before the model reads the task. A profile picks the groups a client needs: Cursor and Claude Code can run the coding profile, a research agent the research profile, and the gateway profile puts four meta-tools (tool_search, tool_describe, tool_dispatch, code_mode_exec) plus submit_feedback in front of the rest.',
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'A coding session pays for coding groups, not for the whole catalogue.',
    },
    advice: {
      title: 'What the budget tools tell the agent',
      items: [
        'budget_status shows spend against the limit, and budget_forecast projects the next 14 days from history and planned tasks.',
        'usage_report names the heaviest calls, the repeated calls and the tokens they wasted.',
        'trace_analyze turns latency, failures and token spend into one table per tool.',
        'route_report shows which model handled each task, and what the cheaper route would have cost.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Gateway', blurb: `${MEASURED.manifest.gateway.tools} gateway tools in context, the whole catalogue behind tool_search.` },
    minimal: { label: 'Minimal', blurb: 'Memory, skills, environment and sources. The smallest schema worth having.' },
    coding: { label: 'Coding', blurb: `Files, git, test, sandbox, memory, skills and artifacts: ${MEASURED.manifest.coding.tools} tools.` },
    orchestrator: { label: 'Orchestrator', blurb: 'Path leases, contracts, goals and handovers for several agents on one folder.' },
    research: { label: 'Research', blurb: 'RAG, knowledge graph, web, HTTP, prompts and sources, read-only.' },
    ops: { label: 'Ops', blurb: 'Traces, budget, workflows, automations, SQLite and the MCP bridge.' },
    full: { label: 'Full', blurb: 'Every group in the registry, with no filter at all.' },
  },
  catalogue: {
    head: {
      eyebrow: 'The catalogue',
      title: `${FACTS.tools} tools in ${FACTS.groups} groups`,
      sub: 'Every group, count, client profile, and what each pays for before the task.',
      note: `The registry lists ${entries} entries because three tools sit in two groups; ${FACTS.tools} is the number of distinct tools.`,
    },
    compare: {
      title: 'The same server at seven sizes',
      sub: 'Each client profile decides how much of the catalogue a session pays for before it reads the task.',
      note: `Measured from a live tools/list on ${MEASURED.ref}, ${date}, with the server tokenizer gpt-tokenizer r50k_base (lazy lightweight BPE), the same tokenizer the trace uses. All ${FACTS.profiles} profiles ship with the server; a profile filters the catalogue, it does not start a second server. Gateway, coding, orchestrator, ops and full can write; minimal and research open read-only.`,
      chartTitle: 'tools/list weight per profile, in estimated tokens',
      logNote: 'log scale · one tools/list response · source ·',
      tableCaption: `Tools, groups and tools/list estimated tokens per turn for all seven client profiles, measured on ${date}.`,
      columns: { profile: 'Profile', tools: 'Tools', groups: 'Groups', tokens: 'Tokens', saved: 'Saved' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Search the tool groups',
    searchPlaceholder: `Search ${FACTS.groups} groups`,
    profileFilterAria: 'Filter by client profile',
    all: 'All',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${shown} of ${groups} groups · ${count} group entries${meta ? ` · ${meta.label.toLowerCase()} profile, ${meta.access === 'read' ? 'read-only' : 'write'}` : ''}`,
    showAll: (groups: number) => `Show all ${groups}`,
    noMatch: (query: string) => `No group matches “${query}”. Try memory, git, hosting or audit.`,
    selection: {
      heading: 'Choosing the right tool',
      intro: `tool_search on ${MEASURED.selection.queries} realistic commands (30 Polish, 30 English), measured in the gateway profile.`,
      chartTitle: `Tool selection quality across ${MEASURED.selection.queries} queries`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: `${MEASURED.selection.top1.toFixed(1)}%`, tone: 'brand' as const },
        { label: 'top-3', value: MEASURED.selection.top3, display: `${MEASURED.selection.top3.toFixed(1)}%`, tone: 'proof' as const },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: MEASURED.selection.mrr.toFixed(3), tone: 'amber' as const },
      ],
      note: 'MRR is the mean reciprocal rank on a 0–1 scale; its bar shares the 0–100 axis. source ·',
      tableCaption: `tool_search accuracy on ${MEASURED.selection.queries} queries, R2 report, measured on ${date}.`,
      columns: { measure: 'Measure', result: 'Result' },
      rows: [
        { label: 'top-1 accuracy', value: `${MEASURED.selection.top1.toFixed(1)}% (${MEASURED.selection.hitsTop1} of ${MEASURED.selection.queries})` },
        { label: 'top-3 accuracy', value: `${MEASURED.selection.top3.toFixed(1)}% (${MEASURED.selection.hitsTop3} of ${MEASURED.selection.queries})` },
        { label: 'MRR', value: `${MEASURED.selection.mrr.toFixed(3)} (${MEASURED.selection.rawMrr.toFixed(4)} raw)` },
        { label: 'zero-result queries', value: String(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Two limits that hold',
      charsLabel: 'characters per result',
      charsNote: `About ${fmt(MEASURED.resultCap.tokens)} tokens, ${Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100)}% of a 200k window. Head and tail are kept.`,
      groupsLabel: 'groups in the coding profile',
      groupsNote: 'Every tool a coding session reaches for, and nothing it cannot call.',
    },
    reference: {
      linkLabel: 'The catalogue reference',
      suffix: 'describes every tool, argument and result.',
    },
    results: {
      eyebrow: 'Results and errors · 0.1.64',
      title: 'Compact results, clearer errors',
      sub: `${RESULTS.tools} frequently used read and list tools return compact decision rows by default. Result tokens fall ${RESULTS.reductionPct.toFixed(1)}%, from ${fmt(RESULTS.fullTokens)} to ${fmt(RESULTS.compactTokens)}, and detail: "full" still returns the complete payload.`,
      statValue: `${RESULTS.reductionPct.toFixed(1)}%`,
      statLabel: 'fewer result tokens',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} tokens across ${RESULTS.tools} read/list tools.`,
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
      chartTitle: `Result tokens across ${RESULTS.tools} read/list tools: full payload vs compact default`,
      chartNote: `estimated tokens, ceil(chars / 4) · source · console/docs/proof-agent-ux/results.md · results.json · ${RESULTS.date}`,
      bars: [
        { label: 'Full', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' as const },
        { label: 'Compact', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' as const },
      ],
      tableCaption: `Result tokens for the ${RESULTS.tools} measured read/list tools, full payload vs compact default, measured on ${RESULTS.date}.`,
      rows: [
        { label: 'Read/list tools measured', value: String(RESULTS.tools) },
        { label: 'Full payload tokens', value: fmt(RESULTS.fullTokens) },
        { label: 'Compact default tokens', value: fmt(RESULTS.compactTokens) },
        { label: 'Tokens saved', value: `${RESULTS.reductionPct.toFixed(1)}% (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'source ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Tools per group',
      intro: `All ${FACTS.groups} groups in the registry, largest first. Three tools sit in two groups, so the bars add to ${entries} entries for ${FACTS.tools} distinct tools.`,
      chartTitle: `Number of tools in each of the ${FACTS.groups} groups`,
    },
    groups: [
      { id: 'environment', name: 'Environment' },
      { id: 'memory', name: 'Memory' },
      { id: 'skills', name: 'Skills' },
      { id: 'evolution', name: 'Evolution' },
      { id: 'graph', name: 'Graph' },
      { id: 'governance', name: 'Governance' },
      { id: 'audit', name: 'Audit' },
      { id: 'product', name: 'Product' },
      { id: 'sources', name: 'Sources' },
      { id: 'tasks', name: 'Tasks' },
      { id: 'agent_self', name: 'Agent self' },
      { id: 'agents', name: 'Agents' },
      { id: 'secrets', name: 'Secrets' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Web' },
      { id: 'files', name: 'Files' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Deploy' },
      { id: 'test', name: 'Test' },
      { id: 'outcomes', name: 'Outcomes' },
      { id: 'reflections', name: 'Reflections' },
      { id: 'promotion', name: 'Promotion' },
      { id: 'trajectory', name: 'Trajectory' },
      { id: 'evaluation', name: 'Evaluation' },
      { id: 'routing', name: 'Routing' },
      { id: 'budget', name: 'Budget' },
      { id: 'optimization_advice', name: 'Optimization advice' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'MCP bridge' },
      { id: 'inference', name: 'Inference' },
      { id: 'automations', name: 'Automations' },
      { id: 'sandbox', name: 'Sandbox' },
      { id: 'traces', name: 'Traces' },
      { id: 'handovers', name: 'Handovers' },
      { id: 'tokens', name: 'Tokens' },
      { id: 'apps', name: 'Apps' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Browser' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Workflows' },
      { id: 'prompts', name: 'Prompts' },
      { id: 'processes', name: 'Processes' },
      { id: 'orchestrator', name: 'Orchestrator' },
      { id: 'dojo_scheduler', name: 'Dojo scheduler' },
      { id: 'gateway', name: 'Gateway' },
      { id: 'goals', name: 'Goals' },
      { id: 'optimization_journal', name: 'Optimization journal' },
      { id: 'mcp_apps', name: 'MCP Apps' },
      { id: 'artifacts', name: 'Artifacts' },
      { id: 'discovery', name: 'Discovery' },
      { id: 'feedback', name: 'Feedback' },
      { id: 'instincts', name: 'Project instincts' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Seven client profiles, one server',
      desc: `Gateway, minimal, coding, orchestrator, research, ops and full are profile names on one connection. Each profile picks the groups a session may call. All seven end at the same server, which answers with ${FACTS.tools} tools in ${FACTS.groups} groups.`,
      server: 'One server',
      tools: `${FACTS.tools} tools`,
      groups: `${FACTS.groups} groups`,
      folder: 'one folder',
      caption: `Profile names and access from \`src/profile-data.ts\`; the counts from \`src/facts.ts\`, checked against the registry at ${FACTS.version}. A profile filters the catalogue; it never starts a second server.`,
    },
  },
  inside: {
    heading: {
      eyebrow: 'Inside the console',
      title: 'Eight themes, six languages, one token set',
      sub: 'No console view names a colour or a word; both come from a store.',
    },
    themes: {
      title: 'A theme is a set of colours, not a coat of paint',
      sub: 'Eight palettes, four contrast pairs, and suite 81 failing below the floor.',
      foldTitle: 'Theme table · 8 rows',
      required: 'text on background 4.5:1 · muted text on surface 4.5:1 · accent on background 4.5:1 · accent on surface 3:1',
      columns: { theme: 'Theme', accent: 'Accent', contrast: 'Contrast' },
      defaultLabel: 'default',
      looks: {
        phosphor: 'Retro terminal: black glass, orange phosphor, scanlines',
        paper: 'Light and minimal: white cards, ink text',
        graphite: 'Dark grey with a cool blue accent',
        sand: 'Warm beige and brown, easy in daylight',
        nord: 'Cold blue-grey in the northern style',
        contrast: 'Black and white with vivid signals, for weak eyesight',
        solarized: 'Solarized Light: cream paper, teal ink',
        pastel: 'Soft rose and violet, muted contrast',
      },
      note: 'Suite 82 then scans every line under console/src and fails on a dark: variant, a palette shade, an arbitrary colour class or a hard-coded chart colour. One exception exists: the preview swatches that must show another theme before it is chosen.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Polish by default, six languages in the console',
      subInline: 'One catalog per language, 7 950 keys, switched without a reload.',
      stats: [
        { value: '7 950', label: 'keys in each catalog', note: 'pl.ts is the key list; en.ts, de.ts, es.ts, uk.ts and fr.ts each carry the same 7 950 keys.' },
        { value: '6', label: 'active languages', note: 'pl, en, de, es, uk and fr are wired in console/src/lib/i18n.ts.' },
        { value: '53', label: 'console routes', note: 'The console has 53 routes and 52 views today; the 18 December 2026 audit covered 50 of them at 375/768/1024/1440 px in six languages with 0 overflow, 0 Polish text in English and 0 layout findings.' },
        { value: '14', label: 'Polish letters left in code', note: 'One file, src/server/trace-prompt-optimizer.ts. The backlog lets it fall, never rise.' },
      ],
      keysHeading: 'Keys in each active catalogue',
      keysChartTitle: 'Translation keys in each active catalogue',
      keysFoldTitle: 'Keys table · 9 rows',
      keysTableCaption: 'Keys per active catalogue and the routes that read them',
      keysTableHeaders: { measure: 'Measure', value: 'Value' },
      keysIn: (id: string) => `keys in ${id}.ts`,
      consoleRoutes: 'console routes',
      consoleViews: 'console views',
      polishLetters: 'Polish letters left in code',
      points: [
        { title: 'No reload', body: 'Settings → Language, a sidebar row and the login screen switch the language. App sets it before the tree renders and re-renders every view.' },
        { title: 'Server text follows too', body: 'console/src/server/i18n-server.ts resolves ?lang, then Accept-Language, then Polish, for pl, en, de, es, uk and fr. Seeded demo records and server text answer in that language.' },
        { title: 'Plurals and dates by Intl', body: 'plural() picks the form with Intl.PluralRules, and formatNumber, formatDate and formatRelative use pl-PL, en-GB, de-DE, es-ES, uk-UA or fr-FR, so a table footer and a chart axis agree.' },
        { title: 'French joins with the polite form', body: 'French (“vous”) ships as the sixth catalog in console/src/lib/locales/fr.ts, with the language switch, ?lang=fr and the 18 December 2026 width audit of 50 routes in console/docs/proof-i18n/widths.md.' },
      ],
      sources: [
        { label: 'console/src/lib/i18n.ts', href: `${REPO}/blob/main/console/src/lib/i18n.ts` },
        { label: 'console/docs/proof-i18n/uk/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/uk/audit.md` },
        { label: 'console/docs/proof-i18n/fr/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/fr/audit.md` },
        { label: 'console/docs/proof-i18n/widths.md', href: `${REPO}/blob/main/console/docs/proof-i18n/widths.md` },
        { label: 'console/docs/i18n-backlog.json', href: `${REPO}/blob/main/console/docs/i18n-backlog.json` },
      ],
    },
  },
  faq: {
    heading: {
      eyebrow: 'Questions',
      title: 'Asked before the first install',
      sub: 'Keys, cost, data, hosts and limits, answered the way the repository answers them.',
    },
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
        a: 'All twenty hosts in console/docs/hosts work, including Claude Code, Cursor, VS Code and Kiro.',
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
        a: `Pick a client profile: coding keeps ${MEASURED.manifest.coding.tools} tools from ${MEASURED.manifest.coding.groups} groups in context, gateway keeps ${MEASURED.manifest.gateway.tools} tools instead of ${MEASURED.manifest.full.tools}. Every result is also capped, so one long log cannot fill the window.`,
      },
      {
        q: 'What are the limits?',
        a: 'Stated plainly in Proof: the sandbox is isolated by policy, not by a hypervisor; RAG search uses a lexical index with code-aware tokens and measures median 67.38 ms over 393 files and 5,367 chunks on the frozen 40-question set; the browser reads one page per call; Pages was tested against a local stand-in, not a live account.',
      },
    ],
    noAnswerPrefix: 'No answer here?',
    issueLabel: 'Open an issue',
    noAnswerSuffix: 'and the answer goes into this list.',
  },
  footer: {
    blurb: 'An MCP server and console that give a coding agent memory, skills, files, a sandbox, goals, hosting and an audit trail, with a human view.',
    columns: [
      {
        title: 'Product',
        links: [
          { label: 'Why it pays', href: '/#savings' },
          { label: `The ${FACTS.tools} tools`, href: '/#tools' },
          { label: 'Security', href: '/#security' },
          { label: 'Console', href: '/#console' },
          { label: 'Federation', href: '/#federation' },
          { label: 'Install', href: '/#install' },
          { label: 'Questions', href: '/#faq' },
        ],
      },
      {
        title: 'Inside',
        links: [
          { label: 'Agent control', href: '/#agents' },
          { label: 'Themes and languages', href: '/#inside' },
          { label: 'Proof', href: '/#proof' },
          { label: 'Releases', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'Console README', href: TOOL_REF },
          { label: 'Architecture', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Changelog', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Troubleshooting', href: TOOL_REF },
        ],
      },
      {
        title: 'Repository',
        links: [
          { label: 'mcp-aio on GitHub', href: REPO },
          { label: 'Issues', href: ISSUES },
          { label: 'MIT licence', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · MIT licence · The server, the console and this site live in the mcp-aio repository.',
    versionLine: (page: string, product: string) => `this page describes version ${page} · product: ${product}`,
  },
  catalogSearch: {
    eyebrow: 'Search the catalogue',
    title: 'Find a tool without connecting a server',
    sub: 'The browser reads the real snapshot from the repository. Pick a group or type what you need; names and descriptions stay in English because that is how the server ships them.',
    open: 'Open the catalogue search',
    openHint: 'The tool index loads only when you click.',
    loading: 'Loading the tool index…',
  },
  notFound: {
    eyebrow: 'Error 404',
    title: 'No such tool',
    sub: 'The address does not match any page. It may have moved, or the link has a typo.',
    primaryLabel: 'Back to home',
    secondaryLabel: 'Read the docs',
    expectedLabel: 'expected',
    pageToken: 'a page',
    gotLabel: 'got',
    undefinedToken: 'undefined',
    lookingPrefix: 'Looking for something on the page? ',
    separator: ', ',
    conjunction: ' and ',
    suffix: ' are one click away.',
    links: [
      { href: '/#tools', label: 'the tool catalogue' },
      { href: '/#install', label: 'the install steps' },
      { href: '/#faq', label: 'the questions' },
    ],
  },
}

export type Copy = typeof en

