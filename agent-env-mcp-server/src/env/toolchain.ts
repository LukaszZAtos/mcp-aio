import { browserInfo, type BrowserInfo } from '../browser/engine.js'
import { firstLine, hostEnv, parseCommandLine, runExecutable } from '../lib/cmdline.js'
import { validateGitArgv } from '../lib/git-remote.js'

/**
 * What this machine can actually run. `env_check` answers "can I build, test,
 * browse and host here?" with one call, and the CLI `--check` prints the same
 * thing before the first session.
 */
export interface ToolSpec {
  name: string
  group: string
  /** Arguments that print a version. */
  args: string[]
  hint: string
}

export const TOOL_CATALOG: ToolSpec[] = [
  { name: 'node', group: 'runtime', args: ['--version'], hint: 'Install Node.js 20 or newer: https://nodejs.org/en/download' },
  { name: 'npm', group: 'runtime', args: ['--version'], hint: 'Ships with Node.js; reinstall Node if it is missing.' },
  { name: 'npx', group: 'runtime', args: ['--version'], hint: 'Ships with npm 5.2 and newer.' },
  { name: 'bun', group: 'runtime', args: ['--version'], hint: 'Optional: `curl -fsSL https://bun.sh/install | bash`' },
  { name: 'pnpm', group: 'runtime', args: ['--version'], hint: 'Optional: `npm install -g pnpm`' },
  { name: 'yarn', group: 'runtime', args: ['--version'], hint: 'Optional: `npm install -g yarn`' },
  { name: 'git', group: 'vcs', args: ['--version'], hint: 'Install Git: https://git-scm.com/downloads' },
  { name: 'bash', group: 'shell', args: ['--version'], hint: 'The default AGENT_ENV_SHELL on Linux and macOS; Windows: use powershell.exe.' },
  { name: 'curl', group: 'network', args: ['--version'], hint: 'Install curl: `apt-get install -y curl` or `brew install curl`' },
  { name: 'wget', group: 'network', args: ['--version'], hint: 'Optional: `apt-get install -y wget`' },
  { name: 'docker', group: 'containers', args: ['--version'], hint: 'Needed by app_deploy: https://docs.docker.com/get-docker/ then start the daemon.' },
  { name: 'podman', group: 'containers', args: ['--version'], hint: 'Optional drop-in for Docker: set AGENT_ENV_DOCKER=podman' },
  { name: 'python3', group: 'languages', args: ['--version'], hint: 'Install Python 3: https://www.python.org/downloads/' },
  { name: 'pip3', group: 'languages', args: ['--version'], hint: 'Install with `python3 -m ensurepip --upgrade`' },
  { name: 'go', group: 'languages', args: ['version'], hint: 'Install Go: https://go.dev/dl/' },
  { name: 'cargo', group: 'languages', args: ['--version'], hint: 'Install Rust: https://rustup.rs' },
  { name: 'rustc', group: 'languages', args: ['--version'], hint: 'Install Rust: https://rustup.rs' },
  { name: 'java', group: 'languages', args: ['-version'], hint: 'Install a JDK 17 or newer.' },
  { name: 'ruby', group: 'languages', args: ['--version'], hint: 'Optional: https://www.ruby-lang.org/en/downloads/' },
  { name: 'php', group: 'languages', args: ['--version'], hint: 'Optional: https://www.php.net/downloads' },
  { name: 'dotnet', group: 'languages', args: ['--version'], hint: 'Optional: https://dotnet.microsoft.com/download' },
  { name: 'make', group: 'build', args: ['--version'], hint: 'Install build-essential (Debian) or Xcode command line tools (macOS).' },
  { name: 'gcc', group: 'build', args: ['--version'], hint: 'Install build-essential (Debian) or Xcode command line tools (macOS).' },
  { name: 'ffmpeg', group: 'media', args: ['-version'], hint: 'Optional: `apt-get install -y ffmpeg`' },
]

export const BROWSER_TOOL_HINT =
  'The browser tools need a Chromium-family browser. Install one and set AGENT_ENV_BROWSER to its path if it is not detected automatically.'

export interface ToolAvailability {
  name: string
  group: string
  available: boolean
  version: string | null
  required: boolean
  hint: string | null
}

export interface ToolchainResult {
  ok: boolean
  platform: {
    os: string
    arch: string
    node: string
    shell: string
  }
  browser: BrowserInfo
  tools: ToolAvailability[]
  missing: string[]
  missing_required: string[]
  install_hints: { tool: string; hint: string }[]
}

export interface ToolchainOptions {
  /** AGENT_ENV_BROWSER, or "" for auto-detection. */
  browserCommand: string
  browserTimeoutMs?: number
  toolTimeoutMs?: number
  /** Names that must be present for ok to be true. "browser" means the browser tools. */
  required: string[]
}

function specFor(name: string): ToolSpec {
  return TOOL_CATALOG.find((tool) => tool.name === name) ?? { name, group: 'custom', args: ['--version'], hint: `Install "${name}" and make sure it is on PATH.` }
}

async function probeTool(name: string, timeoutMs: number): Promise<ToolAvailability> {
  const spec = specFor(name)
  const binary = spec.name
  if (binary === 'git') validateGitArgv(spec.args)
  const outcome = await runExecutable([...parseCommandLine(binary), ...spec.args], {
    timeoutMs,
    env:
      binary === 'git'
        ? {
            ...hostEnv(),
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
            GIT_TERMINAL_PROMPT: '0',
            GIT_ASKPASS: process.platform === 'win32' ? 'NUL' : '/bin/true',
            GIT_ALLOW_PROTOCOL: 'https:ssh',
          }
        : hostEnv(),
    outputCap: 8_000,
  })
  const output = firstLine(outcome.stdout, '') || firstLine(outcome.stderr, '')
  const available = outcome.spawnError === null && !outcome.timedOut && (outcome.code === 0 || output.length > 0)
  return {
    name: spec.name,
    group: spec.group,
    available,
    version: output ? output.slice(0, 160) : null,
    required: false,
    hint: available ? null : spec.hint,
  }
}

export async function checkToolchain(options: ToolchainOptions): Promise<ToolchainResult> {
  const toolTimeoutMs = options.toolTimeoutMs ?? 8_000
  const required = [...new Set(options.required.map((name) => name.trim()).filter(Boolean))]

  const custom = required.filter((name) => name !== 'browser' && !TOOL_CATALOG.some((tool) => tool.name === name))
  const names = [...TOOL_CATALOG.map((tool) => tool.name), ...custom]

  const [browser, ...probed] = await Promise.all([
    browserInfo(options.browserCommand, options.browserTimeoutMs ?? 20_000),
    ...names.map((name) => probeTool(name, toolTimeoutMs)),
  ])

  const browserRequired = required.includes('browser')
  const tools: ToolAvailability[] = [
    {
      name: 'browser',
      group: 'browser',
      available: browser.available,
      version: browser.version,
      required: browserRequired,
      hint: browser.available ? null : BROWSER_TOOL_HINT,
    },
    ...probed.map((tool) => ({ ...tool, required: required.includes(tool.name) })),
  ]

  const missing = tools.filter((tool) => !tool.available).map((tool) => tool.name)
  const missingRequired = tools.filter((tool) => tool.required && !tool.available).map((tool) => tool.name)
  const installHints: { tool: string; hint: string }[] = []
  for (const tool of tools) {
    if (tool.available) continue
    const hint = tool.name === 'browser' ? browser.hint ?? BROWSER_TOOL_HINT : tool.hint
    if (hint) installHints.push({ tool: tool.name, hint })
  }

  return {
    ok: missingRequired.length === 0,
    platform: { os: process.platform, arch: process.arch, node: process.version, shell: process.env.AGENT_ENV_SHELL?.trim() || '' },
    browser,
    tools,
    missing,
    missing_required: missingRequired,
    install_hints: installHints,
  }
}
