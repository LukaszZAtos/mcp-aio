// Every string, price and seed record on the site lives here. Edit this file
// first; components only lay it out.

export const brand = {
  name: 'AGENT-ENV',
  domain: 'GITHUB / MCP-AIO',
  domainUrl: 'https://github.com/LukaszZAtos/mcp-aio',
  status: 'STDIO + LOOPBACK UI',
  version: 'v0.2.0',
  release: 'NOT ON NPM YET',
  tagline: 'ONE MCP SERVER. 88 TOOLS. PLAIN FILES ON DISK.',
}

export const banner = {
  title: 'AGENT-ENV-MCP-SERVER / MCP TERMINAL',
  right: '88 TOOLS / 22 GROUPS',
  lines: [
    'AN MCP SERVER THAT GIVES YOUR AGENT A PLACE TO WORK.',
    'MEMORY, SKILLS, FILES, A SHELL, A BROWSER, DOCKER AND PAGES.',
    'ONE STORE ON DISK, A DASHBOARD FOR THE HUMAN WATCHING.',
    'ARROWS TO EXPLORE. ENTER TO OPEN.',
  ],
}

export type ArtKey = 'cloud' | 'together' | 'apps' | 'key' | 'display'

export type Usp = {
  id: string
  label: string
  kicker: string
  headline: string[]
  route: string
  art: ArtKey
  caption: string[]
  detail: string[]
}

export const usps: Usp[] = [
  {
    id: 'memory',
    label: 'MEMORY + SKILLS',
    kicker: 'CAPABILITY: ONE STORE, EVERY AGENT',
    headline: ['YOUR AGENT FORGETS. MAKE IT REMEMBER.'],
    route: '[ 01 / MEMORY <-> SKILLS <-> HANDOVER ]',
    art: 'together',
    caption: ['NOTES, SKILLS, THE PLAN AND HANDOVERS IN PLAIN FILES.', 'EVERY AGENT POINTED AT THE FOLDER SEES THE SAME STORE.'],
    detail: [
      'memory_set, memory_get and memory_search keep notes with tags, an append mode and per-write attribution, so a decision made in March is still there in June.',
      'A skill is a SKILL.md with its own files: write the procedure once and every later session reads it before it starts.',
      'handover_save leaves the note one session writes for the next — done, next, blockers — and the briefing prompt opens a new session with all of it.',
    ],
  },
  {
    id: 'files',
    label: 'FILES + SANDBOX',
    kicker: 'CAPABILITY: HANDS ON THE PROJECT',
    headline: ['READ, EDIT AND RUN INSIDE THE WORKSPACE.'],
    route: '[ 02 / LIST <-> EDIT <-> RUN ]',
    art: 'apps',
    caption: ['fs_* NEVER LEAVES AGENT_ENV_WORKSPACE_DIR.', 'sandbox_exec RUNS ONE LINE WITH A TIMEOUT AND A CAP.'],
    detail: [
      'fs_list, fs_read, fs_grep, fs_write, fs_edit and fs_delete give line numbers, targeted replaces and a regex search that skips binaries and node_modules.',
      'Every path is relative and resolved inside its root: absolute paths and .. escapes are refused, and listings never follow symlinks.',
      'sandbox_exec runs a command with a minimal environment, output caps and a destructive-command guard, then returns the exit code the test run actually gave.',
    ],
  },
  {
    id: 'secrets',
    label: 'SECRETS STAY IN',
    kicker: 'CAPABILITY: KEYS THAT NEVER SURFACE',
    headline: ['THE AGENT USES THE KEY. IT NEVER SEES IT.'],
    route: '[ 03 / STORE <-> EXCHANGE <-> REDACT ]',
    art: 'key',
    caption: ['AES-256-GCM AT REST.', '{{secret:name}} IS RESOLVED INSIDE THE PROCESS.'],
    detail: [
      'secret_set encrypts a value with AES-256-GCM at rest, and secret_list answers with names and lengths, never with the value.',
      'http_request and the ai_* tools take {{secret:name}} in a header or a body and exchange it inside the server, so the value never reaches the model.',
      'One filtered exit replaces every stored value with «redacted:name» in tool results, resources, prompts, traces, logs and API responses.',
    ],
  },
  {
    id: 'hosting',
    label: 'REAL URLS',
    kicker: 'CAPABILITY: IT SHIPS',
    headline: ['A PUBLISHED PORT AND A PAGES URL, NOT A SKETCH.'],
    route: '[ 04 / BUILD <-> PUBLISH <-> DNS ]',
    art: 'cloud',
    caption: ['app_deploy BUILDS A DOCKERFILE AND ANSWERS ON A PORT.', 'pages_deploy PUTS A STATIC SITE ON YOUR HOSTNAME.'],
    detail: [
      'app_deploy builds an image, runs it or brings up a compose project, publishes a port and reports the URL it answers on, with logs and start, stop and remove.',
      'pages_deploy uploads a built site to Cloudflare Pages with the Direct Upload API — no wrangler, no repository — and pages_rollback restores the deployment before a bad publish.',
      'pages_domain_add serves a project on your own hostname, and dns_zones with dns_record_create create the CNAME that hostname needs on the same account.',
    ],
  },
  {
    id: 'dashboard',
    label: 'THE DASHBOARD',
    kicker: 'CAPABILITY: THE HUMAN VIEW',
    headline: ['SEE WHAT THE AGENT DID, AND WHAT IT COST.'],
    route: '[ 05 / TRACES <-> ANALYSIS <-> TOKENS ]',
    art: 'display',
    caption: ['--ui SERVES THE CONSOLE ON 127.0.0.1:4319.', 'TRACES, ANALYSIS, APPS, PAGES, TASKS, MEMORY.'],
    detail: [
      'Every tool call is traced with the size and estimated token cost of its result; trace_query, trace_analyze and usage_report turn that record into cheaper next calls.',
      'The console reads the same files the server writes, so it works while a session runs: traces, error rate, p50 and p95, hosted apps, Pages projects and their domains.',
      'A JSON API sits behind it with hashed tokens shown once and scoped per endpoint — traces:read, apps:write, memory:read, admin — and the console binds to loopback by default.',
    ],
  },
]

export const menu = {
  nav: [
    { label: 'DOCS', to: '/docs' },
    { label: 'INSTALL', to: '/pricing' },
    { label: 'LOG', to: '/changelog' },
  ],
  title: 'WHY AGENT-ENV / 5 GROUPS',
  keyboardReady: 'KEYBOARD READY',
  keyboardHint: '↑↓←→ SELECT / ↵ OPEN',
  readUsp: 'READ THIS ONE',
  allShortcuts: 'ALL SHORTCUTS',
  colorLabel: 'COLOR',
  secret: 'SECRET SIGNAL',
}

export const prompt = {
  intro: [
    'what can your agent do with a place to work?',
    'memory, skills, files, a shell and a browser',
    'one store shared by every agent you run',
    'describe a task. keep the keys to yourself.',
  ],
  label: 'YOU',
  placeholder: 'ask or help',
  send: 'SEND',
  actions: [
    { label: 'EXAMPLES', key: 'E', external: false },
    { label: 'OVERVIEW', key: 'A', external: false },
    { label: 'DOCS', key: 'D', external: false },
    { label: 'INSTALL', key: 'G', external: false },
  ],
  sessionTitle: 'SESSION / TTY01',
  back: 'BACK TO THE GROUPS',
  clear: 'CLEAR',
  emptyHint: 'NOTHING TO SEND. TYPE HELP TO LIST COMMANDS.',
  thinking: ['READING THE WORKSPACE', 'CHECKING THE PLAN', 'CALLING THE TOOL'],
}

export const commands: { name: string; usage?: string; text: string }[] = [
  { name: 'help', text: 'list commands' },
  { name: 'about', text: 'what agent-env is' },
  { name: 'pricing', text: 'install routes and licence' },
  { name: 'docs', text: 'list the guides' },
  { name: 'changelog', text: 'versions and their status' },
  { name: 'examples', text: 'tasks to try' },
  { name: 'color', usage: 'color [orange|amber|green]', text: 'change the phosphor' },
  { name: 'fx', usage: 'fx [on|off]', text: 'scanlines and flicker' },
  { name: 'open', usage: 'open [docs|pricing|changelog|styleguide]', text: 'go to a page' },
  { name: 'shortcuts', text: 'show every key' },
  { name: 'signal', text: '???' },
  { name: 'clear', text: 'clear the session' },
]

export const about = [
  'AGENT-ENV-MCP-SERVER IS AN MCP SERVER THAT GIVES A CODING AGENT A PLACE TO WORK.',
  'Memory, skills, file tools, read-only git, a shell sandbox, background processes that outlive the call, a headless browser, an encrypted secret store, a shared plan, traces, Docker hosting, Cloudflare Pages and DNS: 88 tools in 22 groups.',
  'One process speaks MCP to the agent over stdio, a second serves the dashboard on loopback, and everything it owns is a plain file on disk you can read, diff or delete.',
]

export const examples = [
  'remember that this repo builds with npm run build',
  'write a skill for reviewing a diff',
  'run the tests in the sandbox and read the failures',
  'open the docs page and screenshot the header',
  'publish the built site to cloudflare pages',
]

export const signal = {
  title: 'INCOMING SIGNAL',
  morse: '-.- . . .--. / ... .... .. .--. .--. .. -. --.',
  plain: 'KEEP SHIPPING.',
  note: 'EVERY TOOL CALL IS TRACED WITH ITS SIZE AND TOKEN COST. READ THEM IN THE DASHBOARD.',
}

export type Shortcut = { keys: string[]; label: string; scope: 'ANYWHERE' | 'HOME' | 'PROMPT' }

export const shortcuts: Shortcut[] = [
  { keys: ['↑', '↓'], label: 'SELECT A GROUP', scope: 'HOME' },
  { keys: ['1', '-', '5'], label: 'JUMP TO A GROUP', scope: 'HOME' },
  { keys: ['↵'], label: 'OPEN THE SELECTED GROUP', scope: 'HOME' },
  { keys: ['U'], label: 'READ THIS ONE', scope: 'HOME' },
  { keys: ['E'], label: 'EXAMPLES', scope: 'HOME' },
  { keys: ['A'], label: 'OVERVIEW', scope: 'HOME' },
  { keys: ['/'], label: 'FOCUS THE PROMPT', scope: 'HOME' },
  { keys: ['↑', '↓'], label: 'RECALL EARLIER COMMANDS', scope: 'PROMPT' },
  { keys: ['ESC'], label: 'LEAVE THE PROMPT', scope: 'PROMPT' },
  { keys: ['H'], label: 'HOME', scope: 'ANYWHERE' },
  { keys: ['D'], label: 'DOCS', scope: 'ANYWHERE' },
  { keys: ['G'], label: 'INSTALL', scope: 'ANYWHERE' },
  { keys: ['L'], label: 'CHANGELOG', scope: 'ANYWHERE' },
  { keys: ['C'], label: 'CYCLE COLOR', scope: 'ANYWHERE' },
  { keys: ['F'], label: 'SCANLINES + FLICKER ON/OFF', scope: 'ANYWHERE' },
  { keys: ['K'], label: 'SECRET SIGNAL', scope: 'ANYWHERE' },
  { keys: ['?'], label: 'THIS LIST', scope: 'ANYWHERE' },
  { keys: ['ESC'], label: 'CLOSE AN OVERLAY', scope: 'ANYWHERE' },
]

export type Phosphor = 'orange' | 'amber' | 'green'
export const phosphors: { id: Phosphor; label: string }[] = [
  { id: 'orange', label: 'ORANGE' },
  { id: 'amber', label: 'AMBER' },
  { id: 'green', label: 'GREEN' },
]

export type Doc = { slug: string; title: string; summary: string; body: { h?: string; p?: string; code?: string[] }[] }

export const docs: Doc[] = [
  {
    slug: 'quickstart',
    title: 'QUICKSTART',
    summary: 'Install the package, register it with your host, start a session.',
    body: [
      { p: 'agent-env-mcp-server is a stdio MCP server with one executable. 0.2.0 is packed and tested but not on npm yet, so today the route is a checkout: run npm ci and npm run build inside its folder, then node dist/index.js (the INSTALL page lists the commands). Once the release lands, npx -y agent-env-mcp-server replaces that path — nothing is installed globally and the package runs from its own cache.' },
      { code: ['$ npm ci && npm run build', '$ node dist/index.js --check', '$ node dist/index.js --ui'] },
      { h: 'REGISTER IT' },
      { p: 'node dist/index.js --print-host-config all writes ready-to-paste registration for Claude Code, Claude Desktop, Cursor, VS Code and generic JSON, with AGENT_ENV_HOME and AGENT_ENV_WORKSPACE_DIR resolved to absolute paths.' },
      { h: 'YOUR FIRST TASK' },
      { p: 'Ask for the thing in plain words. The agent reads the workspace, writes the plan with task_add, and works through it with the file tools and the sandbox.' },
      { code: ['YOU > remember that this repo builds with npm run build'] },
      { p: 'Node.js 20 or newer is all it needs. Docker, a browser and Cloudflare credentials are only required by the tools that use them.' },
    ],
  },
  {
    slug: 'tools',
    title: 'THE TOOLS',
    summary: 'What 88 tools in 22 groups actually do.',
    body: [
      { p: 'The 22 groups are memory, skills, sources, files, git, sandbox, processes, traces, handovers, tokens, apps, pages, dns, browser, web, http, ai, assist, tasks, secrets, coordination (agent_inbox) and environment — 88 tools in total.' },
      { code: ['memory_set / memory_get / memory_search', 'fs_read / fs_edit / fs_grep / fs_write', 'sandbox_exec / sandbox_info / sandbox_reset'] },
      { h: 'SHARED, NOT PER-SESSION' },
      { p: 'Two agents pointed at the same data folder read and write the same memory, skills, plan and handovers, with attribution on every write and locked appends.' },
      { h: 'MEASURED' },
      { p: 'Every tool result records its size and estimated token cost, and usage_report turns that record into cheaper next calls.' },
    ],
  },
  {
    slug: 'secrets',
    title: 'SECRETS AND HTTP',
    summary: 'Keys the agent can use but never read.',
    body: [
      { p: 'secret_set stores a value encrypted with AES-256-GCM at rest. secret_list answers with names and lengths only, so a listing is safe to send to a model.' },
      { code: ['secret_set { name: "cf-token", value: "…" }', 'http_request { method: "POST", url: "…", headers: { authorization: "Bearer {{secret:cf-token}}" } }'] },
      { h: 'RESOLVED INSIDE' },
      { p: 'The placeholder is exchanged in the server process, so the value never crosses the model. Provider keys for the ai_* tools come from the environment or from this store.' },
      { h: 'ONE WAY OUT' },
      { p: 'A single filtered exit replaces every stored value with «redacted:name» in results, resources, prompts, traces, logs and API responses. Binary payloads pass through because they are not text.' },
    ],
  },
  {
    slug: 'hosting',
    title: 'HOSTING AND DOMAINS',
    summary: 'Docker for apps, Cloudflare Pages for sites, DNS for the name.',
    body: [
      { p: 'app_deploy builds a Dockerfile, runs an image or brings up a compose project, publishes a port and reports the URL it answers on. app_logs, app_control and app_remove finish the loop.' },
      { code: ['$ docker ps  # the app runs where you pointed it', 'pages_deploy -> https://your-project.pages.dev'] },
      { h: 'STATIC SITES' },
      { p: 'pages_deploy uploads a built folder with the Direct Upload API — no wrangler, no repository — and pages_deployments, pages_rollback and pages_remove cover the rest of the project.' },
      { h: 'YOUR OWN HOSTNAME' },
      { p: 'pages_domain_add attaches a hostname and names the CNAME to create when Cloudflare does not manage the zone; dns_zones and dns_record_create make that record in place.' },
      { p: 'Docker is needed only for app_* and Cloudflare credentials only for pages_* and dns_*.' },
    ],
  },
  {
    slug: 'dashboard',
    title: 'THE DASHBOARD',
    summary: 'The console for the human watching the agent.',
    body: [
      { p: 'The second process serves the dashboard on loopback. It reads the same files the MCP server writes, so it works while a session is running. Until 0.2.0 is on npm, start it from the checkout; --host and --port override AGENT_ENV_UI_HOST and AGENT_ENV_UI_PORT for that run.' },
      { code: ['$ node dist/index.js --ui', 'agent-env console 0.2.0', '  url        http://127.0.0.1:4319'] },
      { h: 'WHAT IS ON IT' },
      { p: 'Overview, traces, analysis (error rate, p50 and p95, the slowest tool, failure hotspots), handovers, tasks, memory, skills, sources, secrets, tokens, hosted apps, Pages projects and their domains.' },
      { h: 'TOKENS AND THE API' },
      { p: 'Dashboard tokens are SHA-256 at rest, shown once and compared in constant time, scoped per endpoint. The same data is a JSON API: curl with a bearer token against /api/analysis.' },
    ],
  },
]

export type Plan = {
  id: 'package' | 'checkout' | 'team'
  name: string
  price: number
  unit: string
  blurb: string
  cta: string
  featured?: boolean
  features: string[]
  cmd: string[]
}

export const plans: Plan[] = [
  {
    id: 'package',
    name: 'THE PACKAGE',
    price: 0,
    unit: 'FOREVER, MIT',
    blurb: 'The registry route: one install, no account, no key. Live once 0.2.0 is published, so the npx lines answer 404 today; the checkout line under them runs now from agent-env-mcp-server/ after npm ci && npm run build.',
    cta: 'SHOW THE COMMAND',
    features: ['88 TOOLS IN 22 GROUPS', 'MEMORY, SKILLS, PLAN, HANDOVERS', 'FILES, SANDBOX, BROWSER, WEB', 'DASHBOARD ON LOOPBACK', 'NODE 20 OR NEWER'],
    cmd: ['# after the npm release', '$ npx -y agent-env-mcp-server --check', '$ npx -y agent-env-mcp-server --print-host-config all', '# today, from agent-env-mcp-server/ after npm ci && npm run build', '$ node dist/index.js --check'],
  },
  {
    id: 'checkout',
    name: 'THE CHECKOUT',
    price: 0,
    unit: 'FOREVER, MIT',
    blurb: 'Build from source and run the suite against your own machine.',
    cta: 'SHOW THE COMMAND',
    featured: true,
    features: ['FULL SOURCE AND DOCS', 'npm test: 555 END-TO-END CHECKS', 'verify:hosting ON REAL DOCKER', '--ui, --check, --print-config', 'A FOLDER YOU OWN'],
    cmd: ['$ git clone https://github.com/LukaszZAtos/mcp-aio', '$ cd mcp-aio/agent-env-mcp-server', '$ npm ci && npm test'],
  },
  {
    id: 'team',
    name: 'THE SHARED STORE',
    price: 0,
    unit: 'FOREVER, MIT',
    blurb: 'Point several agents at one folder: shared memory, plan and handovers.',
    cta: 'SHOW THE COMMAND',
    features: ['ATTRIBUTION ON EVERY WRITE', 'LOCKED APPENDS', 'SCOPED DASHBOARD TOKENS', 'NOTES AND SKILLS AS FILES', 'GIT-FRIENDLY ON DISK'],
    cmd: ['AGENT_ENV_HOME=/srv/agent-env', 'AGENT_ENV_WORKSPACE_DIR=/srv/project', 'agent-env-mcp'],
  },
]

export const compare: { row: string; values: [string, string, string] }[] = [
  { row: 'TOOLS AVAILABLE', values: ['88', '88', '88'] },
  { row: 'BUILD STEP', values: ['NONE', 'npm ci && npm test', 'NONE'] },
  { row: 'DOCKER NEEDED', values: ['ONLY app_*', 'ONLY app_*', 'ONLY app_*'] },
  { row: 'CLOUDFLARE TOKEN', values: ['ONLY pages_* / dns_*', 'ONLY pages_* / dns_*', 'ONLY pages_* / dns_*'] },
  { row: 'SEVERAL AGENTS, ONE STORE', values: ['YES', 'YES', 'YES'] },
  { row: 'LICENCE', values: ['MIT', 'MIT', 'MIT'] },
]

export const faq = [
  { q: 'IS IT REALLY FREE?', a: 'Yes. MIT licence, no account and no key. Docker, a browser and Cloudflare credentials are needed only by the tools that use them.' },
  { q: 'DOES MY DATA LEAVE THE MACHINE?', a: 'Only when a tool you call reaches out: web_fetch, http_request, pages_*, dns_* and ai_*. Everything else is files under AGENT_ENV_HOME.' },
  { q: 'WHERE ARE SECRETS KEPT?', a: 'In the same folder, encrypted with AES-256-GCM at rest, and replaced with «redacted:name» on the way out.' },
  { q: 'WHAT DO I NEED INSTALLED?', a: 'Node.js 20 or newer and a POSIX shell, or powershell.exe on Windows. Everything else is optional and detected by --check.' },
]

export type ChangeTag = 'NEW' | 'IMPROVED' | 'FIXED'
export type Change = { version: string; date: string; status?: string; title: string; items: { tag: ChangeTag; text: string }[] }

export const changelog: Change[] = [
  {
    version: 'v0.2.0',
    date: '2026-12-08',
    status: 'NOT PUBLISHED',
    title: 'READY, NOT ON NPM YET',
    items: [
      { tag: 'NEW', text: '88 tools in 22 groups: ai_summarize, diff_review, commit_message, explain_error and changelog_draft run with no API key, from MCP or the console.' },
      { tag: 'NEW', text: 'Docker hosting, Cloudflare Pages with rollback and custom domains, and the DNS records they need.' },
      { tag: 'NEW', text: 'A loopback dashboard with traces, analysis, apps, pages, memory and scoped API tokens.' },
      { tag: 'IMPROVED', text: 'Secrets are exchanged inside the process and redacted on every way out.' },
    ],
  },
]

export const notFound = {
  code: 'ERR 404',
  title: 'NO CARRIER',
  text: 'THE LINE WENT QUIET. THAT PAGE IS NOT ON THIS TERMINAL.',
}

export const pricingCopy = {
  title: 'INSTALL / 3 ROUTES',
  intro: 'ALL THREE ROUTES COST $0 AND RUN THE SAME 88 TOOLS. PICK THE ONE THAT MATCHES HOW YOU WORK.',
  compareTitle: 'COMPARE THE ROUTES',
  faqTitle: 'QUESTIONS',
  installTitle: 'RUN IT',
  installNote: 'THE npx ROUTE NEEDS THE NPM RELEASE, WHICH DOES NOT EXIST YET: 0.2.0 IS PACKED AND TESTED, NOT PUBLISHED. THE CHECKOUT ROUTE WORKS TODAY. PASTE THE OUTPUT OF --print-host-config INTO YOUR HOST; --check REPORTS DOCKER, A BROWSER AND THE TOOLCHAINS.',
  installLink: 'THE REPOSITORY',
}

// Mirrors the tokens in src/styles.css for the /styleguide page.
export const styleguide = {
  palettes: {
    orange: { ph: '#ff9f2e', 'ph-dim': '#e08a2a', 'ph-faint': '#8a5418', 'ph-ink': '#1c0900', glass: '#0d0703', 'glass-2': '#170b04' },
    amber: { ph: '#ffc23d', 'ph-dim': '#d9a133', 'ph-faint': '#7d5c17', 'ph-ink': '#1d1300', glass: '#0c0903', 'glass-2': '#161005' },
    green: { ph: '#5cff86', 'ph-dim': '#45c967', 'ph-faint': '#1f6b33', 'ph-ink': '#021a08', glass: '#030a05', 'glass-2': '#061309' },
  } as Record<Phosphor, Record<string, string>>,
  swatchNotes: {
    ph: 'TEXT, FILLS, LIT BARS',
    'ph-dim': 'SECONDARY TEXT (AA)',
    'ph-faint': 'RULES AND LEADERS ONLY',
    'ph-ink': 'TEXT ON FILLS',
    glass: 'TUBE GLASS',
    'glass-2': 'TUBE CENTRE GLOW',
  } as Record<string, string>,
  type: [
    { token: 'text-display', px: 56, sample: 'AGENT-ENV' },
    { token: 'text-title', px: 34, sample: 'WHAT CHANGED' },
    { token: 'text-lead', px: 24, sample: 'AN MCP SERVER FOR CODING AGENTS.' },
    { token: 'text-body', px: 20, sample: 'MEMORY, SKILLS, FILES AND A SANDBOX.' },
    { token: 'text-micro', px: 16, sample: 'AGENT-ENV / MCP TERMINAL' },
  ],
  spacing: [4, 8, 12, 16, 20, 24, 32, 40, 56],
  radii: [
    { token: 'radius-chip', px: 2 },
    { token: 'radius-tube-sm', px: 22 },
    { token: 'radius-tube', px: 48 },
  ],
  shadows: [
    { token: 'shadow-glow-sm', note: 'LIT BARS, TAGS' },
    { token: 'shadow-glow', note: 'BANNER, HOVERED FILLS, FOCUS' },
    { token: 'shadow-tube', note: 'THE CRT GLASS' },
  ],
  motion: [
    { token: 'animate-power-on', value: '520ms ease-crt', note: 'TUBE WARMS UP ONCE PER LOAD' },
    { token: 'animate-row-in', value: '260ms ease-crt', note: 'ROWS TYPE IN' },
    { token: 'animate-blink', value: '1.06s steps(1)', note: 'BLOCK CURSOR' },
    { token: 'animate-flicker', value: '5s steps(1)', note: 'GLASS FLICKER, MAX 4% DIP' },
    { token: 'animate-scan', value: '9s linear', note: 'BRIGHT BAND DRIFT' },
  ],
}
