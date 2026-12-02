// Every string, price and seed record on the site lives here. Edit this file
// first; components only lay it out.

export const brand = {
  name: 'PHOSPHOR',
  domain: 'PHOSPHOR.CLOUD',
  domainUrl: 'https://example.com',
  status: 'IN COMMUNICATION',
  version: 'v0.9.3',
  tagline: 'START WITH ONE TASK. GROW INTO A WORKSPACE.',
}

export const banner = {
  title: 'PHOSPHOR / PRODUCT TERMINAL',
  right: 'LINK STABLE / 9600 BAUD',
  lines: [
    'ONE AGENT. EVERY APP. ANY TASK.',
    'FREE PLAN: THE FAST HOUSE MODEL AND OUR STRONGEST ONES. $0 TO START.',
    'GENEROUS TASK LIMITS. 10X USAGE DURING THE LAUNCH PROMO.',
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
    id: 'always-on',
    label: 'ALWAYS ON',
    kicker: 'USP: ALWAYS IN THE CLOUD',
    headline: ['CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.'],
    route: '[ 01 / PHONE <-> CLOUD <-> LAPTOP ]',
    art: 'cloud',
    caption: ['CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.', 'START THE NEXT TASK FROM YOUR PHONE.'],
    detail: [
      'Every task runs in its own cloud workspace, so nothing stops when your lid closes or your train goes into a tunnel.',
      'Start on the laptop, check in from your phone, pick it back up at your desk. The same session follows you.',
      'Long jobs (migrations, test sweeps, refactors across a hundred files) finish while you sleep and wait for review in the morning.',
    ],
  },
  {
    id: 'build-together',
    label: 'BUILD TOGETHER',
    kicker: 'USP: ONE SESSION, MANY HANDS',
    headline: ['INVITE YOUR TEAM INTO THE SAME TERMINAL.'],
    route: '[ 02 / YOU <-> AGENT <-> TEAM ]',
    art: 'together',
    caption: ['SHARE A LIVE SESSION WITH ONE LINK.', 'REVIEW, STEER AND MERGE TOGETHER.'],
    detail: [
      'Send a link and your teammate sees the plan, the diffs and the running app, live.',
      'Anyone in the session can steer: leave a note, approve a step, or take the keyboard.',
      'Shared workspaces keep secrets, tools and project memory in one place, so the next person starts warm.',
    ],
  },
  {
    id: 'real-apps',
    label: 'REAL APPS',
    kicker: 'USP: SHIPS, NOT SKETCHES',
    headline: ['FROM IDEA TO A RUNNING APP WITH A REAL URL.'],
    route: '[ 03 / PROMPT <-> BUILD <-> DEPLOY ]',
    art: 'apps',
    caption: ['DATABASE, SIGN-IN AND HOSTING INCLUDED.', 'EVERY BUILD GETS A PREVIEW LINK.'],
    detail: [
      'Phosphor writes the code, runs it, reads the errors and fixes them before it calls a task done.',
      'Apps come with a database, sign-in and file storage wired up, then deploy to a live URL in one step.',
      'It is your code in your repository. Export it, fork it or open it in any editor.',
    ],
  },
  {
    id: 'free-access',
    label: 'FREE ACCESS',
    kicker: 'USP: $0 TO START',
    headline: ['A REAL FREE PLAN. NO CARD. NO TRIAL CLOCK.'],
    route: '[ 04 / SIGN UP <-> BUILD <-> SHIP ]',
    art: 'key',
    caption: ['THE FAST HOUSE MODEL, UNLIMITED.', 'OUR STRONGEST MODELS, DAILY ALLOWANCE.'],
    detail: [
      'The free plan is not a demo: you get cloud workspaces, previews and deploys.',
      'Fast everyday work runs on the house model with no daily cap. Bigger tasks draw on a daily allowance of our strongest models.',
      'Upgrade only when you want more parallel tasks, more allowance or a shared team workspace.',
    ],
  },
  {
    id: 'display-config',
    label: 'DISPLAY CONFIG.',
    kicker: 'USP: MAKE IT YOURS',
    headline: ['TUNE THE TERMINAL. PICK YOUR PHOSPHOR.'],
    route: '[ 05 / COLOR <-> SCANLINES <-> FLICKER ]',
    art: 'display',
    caption: ['ORANGE, AMBER OR GREEN. SCANLINES ON OR OFF.', 'PRESS [C] TO CYCLE COLOR. [F] FOR EFFECTS.'],
    detail: [
      'Choose the phosphor that suits your eyes: orange, amber or green. Your choice is saved on this device.',
      'Scanlines and flicker are decoration. Turn them off here, or set your system to reduce motion and they stay off.',
    ],
  },
]

export const menu = {
  nav: [
    { label: 'DOCS', to: '/docs' },
    { label: 'PRICING', to: '/pricing' },
    { label: 'LOG', to: '/changelog' },
  ],
  title: 'WHY PHOSPHOR / 5 USPs',
  keyboardReady: 'KEYBOARD READY',
  keyboardHint: '↑↓←→ SELECT / ↵ OPEN',
  readUsp: 'READ THIS USP',
  allShortcuts: 'ALL SHORTCUTS',
  colorLabel: 'COLOR',
  secret: 'SECRET SIGNAL',
}

export const prompt = {
  intro: [
    'what can you make with phosphor?',
    'one agent, from idea to a running app',
    'your tools, your team, your infrastructure',
    'describe it once. give your idea a home',
  ],
  label: 'YOU',
  placeholder: 'type help, or describe an app',
  send: 'SEND',
  actions: [
    { label: 'EXAMPLES', key: 'E' },
    { label: 'OVERVIEW', key: 'A' },
    { label: 'DOCS', key: 'D', external: true },
    { label: 'START FREE', key: 'G' },
  ],
  sessionTitle: 'SESSION / TTY01',
  back: 'BACK TO USPs',
  clear: 'CLEAR',
  emptyHint: 'NOTHING TO SEND. TYPE HELP TO LIST COMMANDS.',
  thinking: ['DIALING CLOUD WORKSPACE', 'READING YOUR IDEA', 'DRAFTING A PLAN'],
}

export const commands: { name: string; usage?: string; text: string }[] = [
  { name: 'help', text: 'list commands' },
  { name: 'about', text: 'what phosphor is' },
  { name: 'pricing', text: 'plans and prices' },
  { name: 'docs', text: 'list the guides' },
  { name: 'changelog', text: 'recent releases' },
  { name: 'examples', text: 'things to try' },
  { name: 'color', usage: 'color [orange|amber|green]', text: 'change the phosphor' },
  { name: 'fx', usage: 'fx [on|off]', text: 'scanlines and flicker' },
  { name: 'open', usage: 'open [docs|pricing|changelog|styleguide]', text: 'go to a page' },
  { name: 'shortcuts', text: 'show every key' },
  { name: 'signal', text: '???' },
  { name: 'clear', text: 'clear the session' },
]

export const about = [
  'PHOSPHOR IS A CODING AGENT THAT RUNS ON YOUR LAPTOP AND IN THE CLOUD.',
  'Describe what you want. It plans, writes the code, runs it, fixes what breaks and hands you a working app with a link.',
  'Work starts wherever you are and keeps going in the cloud after you leave. Your team can join the same session.',
]

export const examples = [
  'build a habit tracker with streaks and a weekly chart',
  'make a booking page for my barber shop with a calendar',
  'add sign-in and a settings page to my side project',
  'write tests for the payments module and fix what fails',
  'turn this spreadsheet into a searchable inventory app',
]

export const signal = {
  title: 'INCOMING SIGNAL',
  morse: '-.- . . .--. / ... .... .. .--. .--. .. -. --.',
  plain: 'KEEP SHIPPING.',
  note: 'THE LIGHT ON THE BACK OF THE TUBE IS ALWAYS ON. SO IS YOUR AGENT.',
}

export type Shortcut = { keys: string[]; label: string; scope: 'ANYWHERE' | 'HOME' | 'PROMPT' }

export const shortcuts: Shortcut[] = [
  { keys: ['↑', '↓'], label: 'SELECT A USP', scope: 'HOME' },
  { keys: ['1', '-', '5'], label: 'JUMP TO A USP', scope: 'HOME' },
  { keys: ['↵'], label: 'OPEN THE SELECTED USP', scope: 'HOME' },
  { keys: ['U'], label: 'READ THIS USP', scope: 'HOME' },
  { keys: ['E'], label: 'EXAMPLES', scope: 'HOME' },
  { keys: ['A'], label: 'OVERVIEW', scope: 'HOME' },
  { keys: ['/'], label: 'FOCUS THE PROMPT', scope: 'HOME' },
  { keys: ['↑', '↓'], label: 'RECALL EARLIER COMMANDS', scope: 'PROMPT' },
  { keys: ['ESC'], label: 'LEAVE THE PROMPT', scope: 'PROMPT' },
  { keys: ['H'], label: 'HOME', scope: 'ANYWHERE' },
  { keys: ['D'], label: 'DOCS', scope: 'ANYWHERE' },
  { keys: ['G'], label: 'PRICING / START FREE', scope: 'ANYWHERE' },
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
    summary: 'Install, sign in and run your first task in two minutes.',
    body: [
      { p: 'Phosphor runs in your terminal and in the cloud. Install the command once, then start a task from any folder.' },
      { code: ['$ npm install -g phosphor', '$ cd my-project', '$ phosphor'] },
      { h: 'YOUR FIRST TASK' },
      { p: 'Type what you want in plain words. Phosphor reads the project, proposes a plan and waits for you to say go.' },
      { code: ['YOU > add a dark mode toggle to the settings page'] },
      { p: 'Each step shows the files it will change. Approve, edit or reject; nothing is written until you agree.' },
    ],
  },
  {
    slug: 'cloud-workspaces',
    title: 'CLOUD WORKSPACES',
    summary: 'Hand a task to the cloud and close your laptop.',
    body: [
      { p: 'A cloud workspace is a private machine with your repository, tools and secrets. Tasks keep running there after you disconnect.' },
      { code: ['$ phosphor --cloud "migrate the API to the new auth library"'] },
      { h: 'CHECKING IN' },
      { p: 'Open the session from any device to see the plan, the diffs and the logs. You get a notification when it needs you.' },
      { h: 'LIMITS' },
      { p: 'Free workspaces pause after 30 idle minutes and keep their files for 7 days. Paid plans keep them longer.' },
    ],
  },
  {
    slug: 'sharing',
    title: 'SHARING SESSIONS',
    summary: 'Bring a teammate into a live session.',
    body: [
      { p: 'Every session has a share link. Anyone you invite sees the same terminal and can comment on steps.' },
      { code: ['$ phosphor share --role reviewer'] },
      { p: 'Roles are viewer, reviewer and driver. Only drivers can approve changes or type into the prompt.' },
    ],
  },
  {
    slug: 'deploys',
    title: 'PREVIEWS AND DEPLOYS',
    summary: 'Every build gets a link. Ship it with one command.',
    body: [
      { p: 'Web apps get a preview URL as soon as they build. Share it to get feedback before you deploy.' },
      { code: ['$ phosphor deploy', '> live at https://your-app.example.com'] },
      { h: 'ROLLBACK' },
      { p: 'Each deploy is kept. Roll back to any earlier one from the session or with phosphor deploy --rollback.' },
    ],
  },
  {
    slug: 'keyboard',
    title: 'KEYBOARD AND DISPLAY',
    summary: 'Shortcuts, colors and accessibility settings.',
    body: [
      { p: 'Every control on this site has a key. Press ? anywhere to see them all.' },
      { p: 'Press C to cycle the phosphor color and F to turn scanlines and flicker off. If your system asks for reduced motion, they stay off.' },
    ],
  },
]

export type Plan = {
  id: 'free' | 'pro' | 'team'
  name: string
  monthly: number
  yearly: number
  unit: string
  blurb: string
  cta: string
  featured?: boolean
  features: string[]
}

export const plans: Plan[] = [
  {
    id: 'free',
    name: 'FREE',
    monthly: 0,
    yearly: 0,
    unit: 'FOREVER',
    blurb: 'Everything you need to build and ship your first apps.',
    cta: 'START FREE',
    features: ['HOUSE MODEL, NO DAILY CAP', 'DAILY ALLOWANCE OF STRONG MODELS', '1 CLOUD TASK AT A TIME', 'PREVIEWS AND DEPLOYS', '7-DAY WORKSPACE KEEP'],
  },
  {
    id: 'pro',
    name: 'PRO',
    monthly: 18,
    yearly: 15,
    unit: 'PER MONTH',
    blurb: 'For people who build every day.',
    cta: 'GO PRO',
    featured: true,
    features: ['EVERYTHING IN FREE', '5X THE STRONG-MODEL ALLOWANCE', '4 CLOUD TASKS IN PARALLEL', 'CUSTOM DOMAINS', '30-DAY WORKSPACE KEEP'],
  },
  {
    id: 'team',
    name: 'TEAM',
    monthly: 36,
    yearly: 30,
    unit: 'PER SEAT / MONTH',
    blurb: 'Shared sessions, shared memory, one bill.',
    cta: 'START A TEAM',
    features: ['EVERYTHING IN PRO', 'SHARED LIVE SESSIONS', 'TEAM SECRETS AND MEMORY', 'ROLES AND AUDIT LOG', 'PRIORITY SUPPORT'],
  },
]

export const compare: { row: string; values: [string, string, string] }[] = [
  { row: 'HOUSE MODEL', values: ['UNLIMITED', 'UNLIMITED', 'UNLIMITED'] },
  { row: 'STRONG-MODEL TASKS / DAY', values: ['20', '100', '150 / SEAT'] },
  { row: 'PARALLEL CLOUD TASKS', values: ['1', '4', '8 / SEAT'] },
  { row: 'SHARE LINKS', values: ['VIEW ONLY', 'VIEW + REVIEW', 'FULL ROLES'] },
  { row: 'CUSTOM DOMAINS', values: ['-', '3', 'UNLIMITED'] },
  { row: 'WORKSPACE KEEP', values: ['7 DAYS', '30 DAYS', '90 DAYS'] },
]

export const faq = [
  { q: 'IS THE FREE PLAN REALLY FREE?', a: 'Yes. No card, no trial clock. You can build and deploy real apps on it.' },
  { q: 'WHAT IS THE LAUNCH PROMO?', a: 'Until the end of the launch window, every plan gets ten times its normal strong-model allowance.' },
  { q: 'DO I OWN THE CODE?', a: 'Yes. It lives in your repository. Export it, fork it or move it whenever you like.' },
  { q: 'CAN I CANCEL ANY TIME?', a: 'Yes. Paid plans stop at the end of the period and your projects drop back to the free plan.' },
]

export type ChangeTag = 'NEW' | 'IMPROVED' | 'FIXED'
export type Change = { version: string; date: string; title: string; items: { tag: ChangeTag; text: string }[] }

export const changelog: Change[] = [
  {
    version: 'v0.9.3',
    date: '2026-11-10',
    title: 'PHONE CHECK-INS',
    items: [
      { tag: 'NEW', text: 'Approve plan steps from your phone with one tap.' },
      { tag: 'IMPROVED', text: 'Cloud workspaces resume 40% faster after a pause.' },
      { tag: 'FIXED', text: 'Share links no longer expire when the owner signs out.' },
    ],
  },
  {
    version: 'v0.9.0',
    date: '2026-10-27',
    title: 'SHARED SESSIONS',
    items: [
      { tag: 'NEW', text: 'Invite teammates as viewer, reviewer or driver.' },
      { tag: 'NEW', text: 'Team secrets and project memory.' },
      { tag: 'IMPROVED', text: 'Diffs group by feature instead of by file.' },
    ],
  },
  {
    version: 'v0.8.4',
    date: '2026-10-08',
    title: 'ONE-STEP DEPLOYS',
    items: [
      { tag: 'NEW', text: 'phosphor deploy ships the current build to a live URL.' },
      { tag: 'FIXED', text: 'Long test runs no longer time out at ten minutes.' },
    ],
  },
  {
    version: 'v0.8.0',
    date: '2026-09-15',
    title: 'CLOUD BY DEFAULT',
    items: [
      { tag: 'NEW', text: 'Tasks keep running in the cloud when you close your laptop.' },
      { tag: 'IMPROVED', text: 'The terminal remembers your color and effects choices.' },
    ],
  },
]

export const notFound = {
  code: 'ERR 404',
  title: 'NO CARRIER',
  text: 'THE LINE WENT QUIET. THAT PAGE IS NOT ON THIS TERMINAL.',
}

export const pricingCopy = {
  title: 'PRICING / 3 PLANS',
  intro: 'START AT $0. UPGRADE WHEN YOU WANT MORE PARALLEL TASKS OR A TEAM.',
  monthly: 'MONTHLY',
  yearly: 'YEARLY -17%',
  compareTitle: 'COMPARE PLANS',
  faqTitle: 'QUESTIONS',
  signupTitle: 'RESERVE YOUR SEAT',
  signupLabel: 'EMAIL',
  signupHelp: 'WE SEND ONE EMAIL WHEN YOUR WORKSPACE IS READY.',
  signupDone: 'YOU ARE ON THE LINE. CHECK YOUR INBOX.',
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
    { token: 'text-display', px: 56, sample: 'NO CARRIER' },
    { token: 'text-title', px: 34, sample: 'WHAT CHANGED' },
    { token: 'text-lead', px: 24, sample: 'ONE AGENT. EVERY APP. ANY TASK.' },
    { token: 'text-body', px: 20, sample: 'CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.' },
    { token: 'text-micro', px: 16, sample: 'PHOSPHOR / PRODUCT TERMINAL' },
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
