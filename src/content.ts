/*
  Technical constants only. Every visible string lives in src/i18n/en.ts,
  src/i18n/de.ts and src/i18n/es.ts; counts and measurements come from src/facts.ts and the
  generated data files.
*/

export const REPO = 'https://github.com/LukaszZAtos/mcp-aio'
export const DOCS = `${REPO}/tree/main/console/docs`
export const TOOL_REF = `${REPO}/blob/main/console/README.md`
export const ISSUES = `${REPO}/issues`

export const CONSOLE = {
  command: 'node dist/index.js --ui',
  scopes: [
    'traces:read',
    'traces:write',
    'handovers:read',
    'handovers:write',
    'memory:read',
    'apps:read',
    'apps:write',
    'dns:read',
    'dns:write',
    'agents:read',
    'agents:write',
    'agents:command',
    'admin',
  ],
}

export const DISTRIBUTION_COMMANDS = {
  npm: 'npm pack  →  agent-env-mcp-server-0.2.0.tgz',
  image: 'docker pull ghcr.io/lukaszzatos/mcp-aio',
  action: 'uses: LukaszZAtos/mcp-aio/.github/actions/agent-env@main',
} as const

export const INSTALL_STEPS_CODE: string[][] = [
  ['cd console/agent-env-mcp-server', 'npm ci', 'npm run build', 'npm pack'],
  ['mkdir -p "$HOME/agent-env" && cd "$HOME/agent-env"', 'npm init -y', 'npm install /path/to/agent-env-mcp-server.tgz'],
  ['./node_modules/.bin/agent-env-mcp --check', './node_modules/.bin/agent-env-mcp --print-host-config all'],
]

export const INSTALL_CONFIG_JSON = [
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
]

export type ThemeDatum = { id: string; name: string; accent: string; contrast: number[]; fallback: boolean }

/* Accent hex values and contrast pairs come from console/src/index.css and console/docs/themes.md. */
export const THEMES: ThemeDatum[] = [
  { id: 'phosphor', name: 'Phosphor', accent: '#ff9f2e', contrast: [10.52, 6.14, 9.36, 8.66], fallback: true },
  { id: 'paper', name: 'Paper', accent: '#a03d00', contrast: [15.96, 7.11, 6.09, 6.64], fallback: false },
  { id: 'graphite', name: 'Graphite', accent: '#7cc4ff', contrast: [15.3, 7.28, 9.48, 8.51], fallback: false },
  { id: 'sand', name: 'Sand', accent: '#8a4a10', contrast: [11.91, 6.8, 5.73, 6.41], fallback: false },
  { id: 'nord', name: 'Nord', accent: '#8fd0e1', contrast: [10.84, 6.94, 7.3, 5.88], fallback: false },
  { id: 'contrast', name: 'Contrast', accent: '#ffe600', contrast: [21.0, 16.16, 16.57, 15.62], fallback: false },
  { id: 'solarized', name: 'Solarized', accent: '#00607f', contrast: [12.05, 6.24, 6.53, 5.75], fallback: false },
  { id: 'pastel', name: 'Pastel', accent: '#8a2f7a', contrast: [12.33, 6.34, 6.99, 7.49], fallback: false },
]

export const LANGUAGE_KEYS = 7950
export const CONSOLE_ROUTES = 53
export const CONSOLE_VIEWS = 52

export type LanguageCatalog = { id: string; keys: number; display: string; tone: 'brand' | 'proof' | 'amber' | 'faint' }

export const LANGUAGE_CATALOGS: LanguageCatalog[] = [
  { id: 'pl', keys: LANGUAGE_KEYS, display: '7 950', tone: 'brand' },
  { id: 'en', keys: LANGUAGE_KEYS, display: '7 950', tone: 'proof' },
  { id: 'de', keys: LANGUAGE_KEYS, display: '7 950', tone: 'amber' },
  { id: 'es', keys: LANGUAGE_KEYS, display: '7 950', tone: 'proof' },
  { id: 'uk', keys: LANGUAGE_KEYS, display: '7 950', tone: 'proof' },
  { id: 'fr', keys: LANGUAGE_KEYS, display: '7 950', tone: 'amber' },
]

/* Real console captures; alt text and captions live in the catalogs under `shots`.
   Each language has its own source capture and responsive set: there is no
   shared or Polish fallback. `src/hero.generated.json` records the capture
   version, facts, checksums and dimensions checked by scripts/check-images.mjs. */
export type ShotLang = 'en' | 'pl' | 'de' | 'es' | 'fr' | 'uk'
export type ShotKey = 'overview'
export type ShotDatum = { key: ShotKey; file: string; w: number; h: number }

export const SHOT_LANGS: ShotLang[] = ['en', 'pl', 'de', 'es', 'fr', 'uk']
export const HERO_AVIF_WIDTHS = [640, 960, 1280, 1920]
export const HERO_BASE = 'console-overview-'

export const CONSOLE_SHOTS: ShotDatum[] = SHOT_LANGS.map((lang) => ({
  key: 'overview',
  file: `${HERO_BASE}${lang}.png`,
  w: 2880,
  h: 1800,
}))

/* The AVIF steps are preloaded in index.html for English by default and the
   srcset is swapped for ?lang=xx by the Worker and by applyMeta on a switch. */
