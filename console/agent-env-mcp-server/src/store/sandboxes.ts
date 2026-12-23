import { spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { createHash, randomUUID } from 'node:crypto'
import { stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import vm from 'node:vm'

import type { Config } from '../config.js'
import { ensureDir, pathExists, removeTree, resolveInsideReal, walk, writeFileAtomic } from '../lib/fsx.js'
import { byteLimitFromEnv, hashFileStream, readBufferCapped } from '../lib/bounded-read.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { checkCommand } from '../lib/guard.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import { capText, describeError } from '../lib/result.js'
import { safeHead } from '../lib/text-safety.js'

export type SandboxSecurityProfile = 'strict' | 'standard'
export type SandboxNetworkPolicy = 'isolated' | 'loopback-only'
export type SandboxExecutionMode = 'program-args' | 'js-vm' | 'guarded-shell'
export type SandboxExecutionStatus = 'succeeded' | 'failed' | 'blocked' | 'timed_out'

export interface SandboxInstance {
  id: string
  name: string
  description: string
  profile: SandboxSecurityProfile
  networkPolicy: SandboxNetworkPolicy
  scrubHostEnv: boolean
  allowedBinaries: string[]
  customEnv: Record<string, string>
  maxTimeoutMs: number
  maxMemoryMb: number
  maxOutputChars: number
  rootDir: string
  createdBy: string
  createdAt: string
  updatedAt: string
  lastExecutedAt: string | null
  executionCount: number
  blockedCount: number
}

export interface SandboxFileEntry {
  path: string
  size: number
  sha256: string
  updatedAt: string
}

export interface SandboxExecutionRecord {
  id: string
  sandboxId: string
  sandboxName: string
  mode: SandboxExecutionMode
  status: SandboxExecutionStatus
  program: string
  args: string[]
  commandDisplay: string
  cwdRelative: string
  exitCode: number | null
  durationMs: number
  stdout: string
  stderr: string
  returnValue: string | null
  truncated: boolean
  blockedReason: string | null
  envScrubbed: boolean
  networkPolicy: SandboxNetworkPolicy
  outputSha256: string
  actor: string
  createdAt: string
}

interface SandboxesPersistenceFile {
  version: 1
  sandboxes: SandboxInstance[]
  executions: SandboxExecutionRecord[]
}

export const DEFAULT_STRICT_BINARIES: string[] = [
  'node',
  'python3',
  'sh',
  'bash',
  'jq',
  'grep',
  'find',
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'sort',
  'uniq',
  'sha256sum',
  'echo',
  'pwd',
  'date',
  'env',
]

const NETWORK_BINARIES_PATTERN =
  /(?:^|[;&|()\s])(?:curl|wget|nc|netcat|ncat|ssh|scp|sftp|ftp|telnet|socat|dig|nslookup|ping)\b/i
const SECRET_ENV_KEY_PATTERN =
  /(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY|CREDENTIAL|AUTH|COOKIE|SESSION|GH_|GITHUB_|GEMINI_|OPENAI_|ANTHROPIC_|CLOUDFLARE_|AWS_|AZURE_|GCP_)/i

export function buildScrubbedSandboxEnv(
  sandboxRoot: string,
  options: {
    scrubHostEnv: boolean
    maxMemoryMb: number
    networkPolicy: SandboxNetworkPolicy
    customEnv?: Record<string, string>
  },
): NodeJS.ProcessEnv {
  const tmpDir = join(sandboxRoot, '.tmp')
  const baseEnv: NodeJS.ProcessEnv = {}

  if (!options.scrubHostEnv) {
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined && !SECRET_ENV_KEY_PATTERN.test(k)) {
        baseEnv[k] = v
      }
    }
  }

  const safePath = process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
  baseEnv.PATH = safePath
  baseEnv.HOME = sandboxRoot
  baseEnv.TMPDIR = tmpDir
  baseEnv.TEMP = tmpDir
  baseEnv.TMP = tmpDir
  baseEnv.LANG = process.env.LANG || 'C.UTF-8'
  baseEnv.LC_ALL = 'C.UTF-8'
  baseEnv.NO_COLOR = '1'
  baseEnv.TERM = 'dumb'
  baseEnv.SANDBOX_ISOLATED = '1'
  baseEnv.SANDBOX_ROOT = sandboxRoot
  baseEnv.SANDBOX_NETWORK_POLICY = options.networkPolicy
  baseEnv.NODE_OPTIONS = `--max-old-space-size=${Math.max(32, Math.min(2048, options.maxMemoryMb))}`

  if (options.networkPolicy === 'isolated') {
    baseEnv.http_proxy = 'http://127.0.0.1:0'
    baseEnv.https_proxy = 'http://127.0.0.1:0'
    baseEnv.HTTP_PROXY = 'http://127.0.0.1:0'
    baseEnv.HTTPS_PROXY = 'http://127.0.0.1:0'
    baseEnv.no_proxy = ''
    baseEnv.NO_PROXY = ''
  }

  if (options.customEnv) {
    for (const [key, val] of Object.entries(options.customEnv)) {
      if (/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) && !SECRET_ENV_KEY_PATTERN.test(key)) {
        baseEnv[key] = String(val).slice(0, 1000)
      }
    }
  }

  return baseEnv
}

export function validateProgramAndArgs(input: {
  program: string
  args: string[]
  profile: SandboxSecurityProfile
  networkPolicy: SandboxNetworkPolicy
  allowedBinaries: string[]
  sandboxRoot: string
}): string | null {
  const prog = input.program.trim()
  if (!prog) return 'The program name must not be empty.'
  if (prog.includes('/') || prog.includes('\\') || prog.includes('..')) {
    return `Disallowed binary path "${prog}": give a program name from the allowlist without a path.`
  }

  const allowlist = input.allowedBinaries.length > 0 ? input.allowedBinaries : DEFAULT_STRICT_BINARIES
  if (input.profile === 'strict' && !allowlist.includes(prog)) {
    return `Program "${prog}" is not on the strict profile allowlist (${allowlist.join(', ')}).`
  }

  if (input.networkPolicy === 'isolated' && NETWORK_BINARIES_PATTERN.test(prog)) {
    return `Network program "${prog}" is blocked by the "isolated" network policy.`
  }

  const joinedForGuard = [prog, ...input.args].join(' ')
  const guardHit = checkCommand(joinedForGuard)
  if (guardHit) {
    return `Blocked a dangerous command pattern (${guardHit}).`
  }

  for (const arg of input.args) {
    if (arg.includes('\0')) {
      return 'Argument contains a forbidden null byte (NUL).'
    }
    if (arg.includes('..')) {
      return `Argument "${arg}" contains a parent directory traversal (".."), which breaks the frame isolation.`
    }
    if (input.profile === 'strict' && arg.startsWith('/')) {
      const normalizedRoot = input.sandboxRoot.endsWith('/') ? input.sandboxRoot : `${input.sandboxRoot}/`
      if (arg !== input.sandboxRoot && !arg.startsWith(normalizedRoot) && !arg.startsWith('/dev/null')) {
        return `Argument "${arg}" refers to an absolute path outside the sandbox frame.`
      }
    }
    if (input.networkPolicy === 'isolated' && /(?:https?|ftp|ws|wss):\/\//i.test(arg)) {
      return `Argument "${arg}" contains an external URL while the "isolated" policy is active.`
    }
  }

  return null
}

export function validateGuardedShellCommand(input: {
  command: string
  profile: SandboxSecurityProfile
  networkPolicy: SandboxNetworkPolicy
}): string | null {
  const cmd = input.command.trim()
  if (!cmd) return 'The command must not be empty.'
  const guardHit = checkCommand(cmd)
  if (guardHit) {
    return `Blocked a dangerous command (${guardHit}).`
  }
  if (cmd.includes('..')) {
    return 'The command contains a parent directory reference (".."), which is blocked in the isolated sandbox.'
  }
  if (input.networkPolicy === 'isolated' && NETWORK_BINARIES_PATTERN.test(cmd)) {
    return 'Network tools (curl/wget/nc/ssh/ping) are blocked in the sandbox with the "isolated" policy.'
  }
  if (
    input.profile === 'strict' &&
    /(?:\/etc\/passwd|\/etc\/shadow|\/proc\/|\/sys\/|\.agent-env|secrets\.json|tokens\.json)/i.test(cmd)
  ) {
    return 'The command tries to read protected system files or the secret store outside the sandbox.'
  }
  return null
}

function runSeparatedProcess(options: {
  program: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  maxOutputBytes: number
  stdin?: string
}): Promise<{
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
}> {
  return new Promise((resolvePromise) => {
    const started = Date.now()
    let stdout = ''
    let stderr = ''
    let timedOut = false

    const child = spawn(options.program, options.args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    if (options.stdin && child.stdin) {
      child.stdin.write(options.stdin)
    }
    child.stdin?.end()

    const stdoutDecoder = new StringDecoder('utf8')
    const stderrDecoder = new StringDecoder('utf8')
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < options.maxOutputBytes) {
        stdout += safeHead(stdoutDecoder.write(chunk), options.maxOutputBytes - stdout.length)
      }
    })
    child.stdout?.on('end', () => {
      if (stdout.length < options.maxOutputBytes) {
        stdout += safeHead(stdoutDecoder.end(), options.maxOutputBytes - stdout.length)
      }
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < options.maxOutputBytes) {
        stderr += safeHead(stderrDecoder.write(chunk), options.maxOutputBytes - stderr.length)
      }
    })
    child.stderr?.on('end', () => {
      if (stderr.length < options.maxOutputBytes) {
        stderr += safeHead(stderrDecoder.end(), options.maxOutputBytes - stderr.length)
      }
    })

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, options.timeoutMs)

    child.once('error', (err) => {
      clearTimeout(timer)
      resolvePromise({
        exitCode: 127,
        stdout,
        stderr: stderr ? `${stderr}\n${describeError(err)}` : describeError(err),
        timedOut: false,
        durationMs: Date.now() - started,
      })
    })

    child.once('close', (code) => {
      clearTimeout(timer)
      resolvePromise({
        exitCode: code,
        stdout,
        stderr,
        timedOut,
        durationMs: Date.now() - started,
      })
    })
  })
}

function runIsolatedJsVm(options: { code: string; contextData: Record<string, unknown>; timeoutMs: number }): {
  status: 'succeeded' | 'failed' | 'timed_out' | 'blocked'
  stdout: string
  stderr: string
  returnValue: string | null
  blockedReason: string | null
  durationMs: number
} {
  const started = Date.now()
  const code = options.code.trim()
  if (!code) {
    return {
      status: 'blocked',
      stdout: '',
      stderr: '',
      returnValue: null,
      blockedReason: 'The JavaScript code must not be empty.',
      durationMs: 0,
    }
  }

  // Static check against prototype/constructor escape attempts
  if (
    /(?:constructor\s*\.\s*constructor|__proto__|process\.binding|process\.dlopen|require\s*\(\s*['"]child_process)/i.test(
      code,
    )
  ) {
    return {
      status: 'blocked',
      stdout: '',
      stderr: '',
      returnValue: null,
      blockedReason: 'Detected a VM context escape attempt (constructor/prototype/process escape).',
      durationMs: Date.now() - started,
    }
  }

  const clonedInput = JSON.stringify(options.contextData ?? {})
  // R311: no host object, function or intrinsic enters the VM context. The
  // previous context was built from host JSON/Object/console values, so
  // `JSON.constructor.constructor("return process")()` reached the host. A
  // DONT_CONTEXTIFY context has only its own realm intrinsics; console and
  // input are created inside that realm from one JSON string, and the state
  // reader returns a string primitive.
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, {
    name: 'MCP-AIO-Isolated-VM',
    codeGeneration: {
      strings: false,
      wasm: false,
    },
  })

  const bootstrap = `
    (() => {
      const __logs = [];
      const __errors = [];
      const __format = (items) => items.map((item) => {
        if (typeof item === 'string') return item;
        try {
          const text = JSON.stringify(item);
          return text === undefined ? String(item) : text;
        } catch {
          return String(item);
        }
      }).join(' ');
      const __push = (list, prefix, items) => {
        if (list.length < 200) list.push(prefix + __format(items));
      };
      Object.defineProperty(globalThis, 'console', {
        value: Object.freeze({
          log: (...args) => __push(__logs, '', args),
          info: (...args) => __push(__logs, '[INFO] ', args),
          warn: (...args) => __push(__errors, '[WARN] ', args),
          error: (...args) => __push(__errors, '[ERROR] ', args),
        }),
        writable: false,
        configurable: false,
      });
      Object.defineProperty(globalThis, 'input', {
        value: Object.freeze(JSON.parse(${JSON.stringify(clonedInput)})),
        writable: false,
        configurable: false,
      });
      Object.defineProperty(globalThis, '__mcpAioVmRead', {
        value: () => JSON.stringify({ logs: __logs, errors: __errors }),
        writable: false,
        configurable: false,
      });
    })();
  `
  const readState = (): { logs: string[]; errors: string[] } => {
    try {
      const raw = vm.runInContext('__mcpAioVmRead()', context, { timeout: 100 }) as string
      const parsed = JSON.parse(raw) as { logs?: unknown; errors?: unknown }
      return {
        logs: Array.isArray(parsed.logs) ? parsed.logs.map(String) : [],
        errors: Array.isArray(parsed.errors) ? parsed.errors.map(String) : [],
      }
    } catch {
      return { logs: [], errors: [] }
    }
  }

  const effectiveTimeout = Math.max(50, Math.min(15_000, options.timeoutMs))
  try {
    const setup = new vm.Script(bootstrap, { filename: 'sandbox-vm-bootstrap.js' })
    setup.runInContext(context, { timeout: 100 })
    const script = new vm.Script(code, { filename: 'sandbox-vm.js' })
    const result = script.runInContext(context, {
      timeout: effectiveTimeout,
      displayErrors: true,
    })

    let serializedResult: string | null = null
    if (result !== undefined) {
      try {
        serializedResult = typeof result === 'string' ? result : JSON.stringify(result, null, 2)
      } catch {
        serializedResult = String(result)
      }
    }
    const state = readState()

    return {
      status: 'succeeded',
      stdout: state.logs.join('\n'),
      stderr: state.errors.join('\n'),
      returnValue: serializedResult,
      blockedReason: null,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    const msg = describeError(err)
    const state = readState()
    const isTimeout = /Script execution timed out/i.test(msg)
    return {
      status: isTimeout ? 'timed_out' : 'failed',
      stdout: state.logs.join('\n'),
      stderr: [...state.errors, msg].join('\n'),
      returnValue: null,
      blockedReason: null,
      durationMs: Date.now() - started,
    }
  }
}

export class SandboxStore {
  private readonly filePath: string
  private readonly instancesRootDir: string
  private readonly lockDir: string
  private state: SandboxesPersistenceFile = {
    version: 1,
    sandboxes: [],
    executions: [],
  }
  private corruptError: Error | null = null

  constructor(private readonly config: Config) {
    this.filePath = join(config.home, 'sandboxes.json')
    this.instancesRootDir = join(config.sandboxDir, 'instances')
    this.lockDir = join(config.home, '.locks')
  }

  private runLocked<T>(fn: () => Promise<T>): Promise<T> {
    return withLock(this.lockDir, 'sandboxes', fn)
  }

  async init(): Promise<void> {
    await ensureDir(this.config.sandboxDir)
    await ensureDir(this.instancesRootDir)
    const read = await readJsonStateFile(this.filePath, { store: 'sandboxes', requireObject: true })
    if (!read.ok) {
      // Keep the corrupt copy in quarantine and do not create/write a default
      // sandbox over it; every read and write below rejects with the same error.
      this.corruptError = read.error
      return
    }
    if (!read.missing) {
      const loaded = read.value as Partial<SandboxesPersistenceFile>
      if (Array.isArray(loaded.sandboxes)) {
        this.state = {
          version: 1,
          sandboxes: loaded.sandboxes,
          executions: Array.isArray(loaded.executions) ? loaded.executions.slice(0, 300) : [],
        }
      }
    }

    if (this.state.sandboxes.length === 0) {
      const now = new Date().toISOString()
      const defaultId = 'sbx-default-strict'
      const defaultRoot = join(this.instancesRootDir, defaultId)
      await ensureDir(defaultRoot)
      await ensureDir(join(defaultRoot, '.tmp'))
      const readmePath = join(defaultRoot, 'README-SANDBOX.txt')
      if (!(await pathExists(readmePath))) {
        await writeFile(
          readmePath,
          [
            'MCP-AIO Isolated Sandbox Cell (strict profile)',
            '----------------------------------------------',
            '- Host secrets and tokens are scrubbed from environment variables.',
            '- Relative path traversal ("..") and external network utilities are blocked.',
            '- Programs execute with separated argv arrays (shell: false) or inside V8 node:vm.',
          ].join('\n') + '\n',
          'utf8',
        )
      }
      this.state.sandboxes.push({
        id: defaultId,
        name: 'Default audit frame (strict)',
        description:
          'Isolated execution environment with a scrubbed env, network blocking and program argument separation.',
        profile: 'strict',
        networkPolicy: 'isolated',
        scrubHostEnv: true,
        allowedBinaries: [...DEFAULT_STRICT_BINARIES],
        customEnv: { SANDBOX_TIER: 'strict-audit' },
        maxTimeoutMs: 15_000,
        maxMemoryMb: 256,
        maxOutputChars: 24_000,
        rootDir: defaultRoot,
        createdBy: 'system',
        createdAt: now,
        updatedAt: now,
        lastExecutedAt: null,
        executionCount: 0,
        blockedCount: 0,
      })
      await this.persist()
    } else {
      for (const sbx of this.state.sandboxes) {
        await ensureDir(sbx.rootDir)
        await ensureDir(join(sbx.rootDir, '.tmp'))
      }
    }
  }

  private assertReadable(): void {
    if (this.corruptError) throw this.corruptError
  }

  private async persist(): Promise<void> {
    this.assertReadable()
    this.state.executions = this.state.executions.slice(0, 300)
    await writeFileAtomic(this.filePath, JSON.stringify(this.state, null, 2))
  }

  list(): SandboxInstance[] {
    this.assertReadable()
    return [...this.state.sandboxes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  get(id: string): SandboxInstance | null {
    this.assertReadable()
    return this.state.sandboxes.find((s) => s.id === id) ?? null
  }

  listExecutions(sandboxId?: string, limit = 50): SandboxExecutionRecord[] {
    this.assertReadable()
    const filtered = sandboxId ? this.state.executions.filter((e) => e.sandboxId === sandboxId) : this.state.executions
    return filtered.slice(0, Math.max(1, Math.min(200, limit)))
  }

  async create(input: {
    name: string
    description?: string
    profile?: SandboxSecurityProfile
    networkPolicy?: SandboxNetworkPolicy
    scrubHostEnv?: boolean
    allowedBinaries?: string[]
    customEnv?: Record<string, string>
    maxTimeoutMs?: number
    maxMemoryMb?: number
    maxOutputChars?: number
    createdBy?: string
  }): Promise<SandboxInstance> {
    return this.runLocked(async () => {
      const now = new Date().toISOString()
      const slug =
        input.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 24) || 'cell'
      const id = `sbx-${slug}-${randomUUID().slice(0, 6)}`
      const rootDir = await resolveInsideReal(this.instancesRootDir, id)
      await ensureDir(rootDir)
      await ensureDir(join(rootDir, '.tmp'))

      const profile: SandboxSecurityProfile = input.profile ?? 'strict'
      const allowedBinaries =
        input.allowedBinaries && input.allowedBinaries.length > 0
          ? input.allowedBinaries.map((b) => b.trim()).filter(Boolean)
          : [...DEFAULT_STRICT_BINARIES]

      const instance: SandboxInstance = {
        id,
        name: input.name.trim(),
        description: (input.description ?? '').trim() || 'Isolated MCP-AIO execution frame.',
        profile,
        networkPolicy: input.networkPolicy ?? 'isolated',
        scrubHostEnv: input.scrubHostEnv ?? true,
        allowedBinaries,
        customEnv: input.customEnv ?? {},
        maxTimeoutMs: Math.max(500, Math.min(120_000, input.maxTimeoutMs ?? 15_000)),
        maxMemoryMb: Math.max(32, Math.min(2048, input.maxMemoryMb ?? 256)),
        maxOutputChars: Math.max(1000, Math.min(100_000, input.maxOutputChars ?? 24_000)),
        rootDir,
        createdBy: input.createdBy ?? 'operator',
        createdAt: now,
        updatedAt: now,
        lastExecutedAt: null,
        executionCount: 0,
        blockedCount: 0,
      }

      this.state.sandboxes.unshift(instance)
      await this.persist()
      return instance
    })
  }

  async listFiles(sandboxId: string): Promise<SandboxFileEntry[]> {
    const sbx = this.get(sandboxId)
    if (!sbx) throw new Error(`No sandbox "${sandboxId}" found.`)
    await ensureDir(sbx.rootDir)
    const rawFiles = await walk(sbx.rootDir, { depth: 4, limit: 150 })
    const entries: SandboxFileEntry[] = []
    for (const f of rawFiles) {
      if (f.path.startsWith('.tmp/') || f.path === '.tmp') continue
      try {
        const fullPath = await resolveInsideReal(sbx.rootDir, f.path)
        const info = await stat(fullPath)
        if (!info.isFile()) continue
        const { sha256 } = await hashFileStream(fullPath)
        entries.push({
          path: f.path,
          size: info.size,
          sha256,
          updatedAt: info.mtime.toISOString(),
        })
      } catch {
        // skip unreadable file
      }
    }
    return entries.sort((a, b) => a.path.localeCompare(b.path))
  }

  async writeFileInSandbox(sandboxId: string, relPath: string, content: string): Promise<SandboxFileEntry> {
    const sbx = this.get(sandboxId)
    if (!sbx) throw new Error(`No sandbox "${sandboxId}" found.`)
    const cleanRel = relPath.trim().replace(/^\/+/, '')
    if (!cleanRel || cleanRel.includes('..') || cleanRel.startsWith('.tmp')) {
      throw new Error('Invalid file path in the sandbox.')
    }
    const targetPath = await resolveInsideReal(sbx.rootDir, cleanRel)
    await ensureDir(dirname(targetPath))
    const buf = Buffer.from(content, 'utf8')
    if (buf.byteLength > 2 * 1024 * 1024) {
      throw new Error('The sandbox file size must not exceed 2 MB.')
    }
    await writeFile(targetPath, buf)
    const info = await stat(targetPath)
    const sha256 = createHash('sha256').update(buf).digest('hex')
    return {
      path: relative(sbx.rootDir, targetPath),
      size: info.size,
      sha256,
      updatedAt: info.mtime.toISOString(),
    }
  }

  async readFileInSandbox(
    sandboxId: string,
    relPath: string,
  ): Promise<{
    path: string
    content: string
    size: number
    sha256: string
    truncated: boolean
  }> {
    const sbx = this.get(sandboxId)
    if (!sbx) throw new Error(`No sandbox "${sandboxId}" found.`)
    const cleanRel = relPath.trim().replace(/^\/+/, '')
    if (!cleanRel || cleanRel.includes('..')) {
      throw new Error('Invalid file path in the sandbox.')
    }
    const targetPath = await resolveInsideReal(sbx.rootDir, cleanRel)
    const maxBytes = byteLimitFromEnv('AGENT_ENV_SANDBOX_FILE_MAX_BYTES', 2 * 1024 * 1024)
    const buf = await readBufferCapped(targetPath, maxBytes, 'AGENT_ENV_SANDBOX_FILE_MAX_BYTES')
    if (buf === null) throw new Error(`File "${cleanRel}" is missing or not a regular file in the sandbox.`)
    const sha256 = createHash('sha256').update(buf).digest('hex')
    const capped = capText(buf.toString('utf8'), sbx.maxOutputChars)
    return {
      path: relative(sbx.rootDir, targetPath),
      content: capped.text,
      size: buf.byteLength,
      sha256,
      truncated: capped.truncated,
    }
  }

  async resetSandbox(sandboxId: string): Promise<SandboxInstance> {
    return this.runLocked(async () => {
      const sbx = this.get(sandboxId)
      if (!sbx) throw new Error(`No sandbox "${sandboxId}" found.`)
      await removeTree(sbx.rootDir)
      await ensureDir(sbx.rootDir)
      await ensureDir(join(sbx.rootDir, '.tmp'))
      sbx.updatedAt = new Date().toISOString()
      await this.persist()
      return sbx
    })
  }

  async destroySandbox(sandboxId: string): Promise<boolean> {
    return this.runLocked(async () => {
      const idx = this.state.sandboxes.findIndex((s) => s.id === sandboxId)
      if (idx === -1) return false
      const [removed] = this.state.sandboxes.splice(idx, 1)
      if (removed) {
        await removeTree(removed.rootDir).catch(() => undefined)
      }
      this.state.executions = this.state.executions.filter((e) => e.sandboxId !== sandboxId)
      await this.persist()
      return true
    })
  }

  async execute(
    sandboxId: string,
    input: {
      mode: SandboxExecutionMode
      program?: string
      args?: string[]
      command?: string
      code?: string
      contextData?: Record<string, unknown>
      cwd?: string
      stdin?: string
      timeoutMs?: number
      actor?: string
    },
  ): Promise<SandboxExecutionRecord> {
    const sbx = this.get(sandboxId)
    if (!sbx) throw new Error(`No sandbox "${sandboxId}" found.`)
    await ensureDir(sbx.rootDir)
    await ensureDir(join(sbx.rootDir, '.tmp'))

    const cwdRel = (input.cwd ?? '.').trim() || '.'
    if (cwdRel.includes('..')) {
      throw new Error('The working directory (cwd) must not contain "..".')
    }
    const resolvedCwd = await resolveInsideReal(sbx.rootDir, cwdRel)
    await ensureDir(resolvedCwd)

    const effectiveTimeout = Math.max(100, Math.min(sbx.maxTimeoutMs, input.timeoutMs ?? sbx.maxTimeoutMs))
    const actor = input.actor ?? 'operator'
    const now = new Date().toISOString()

    let status: SandboxExecutionStatus = 'succeeded'
    let program = ''
    let args: string[] = []
    let commandDisplay = ''
    let exitCode: number | null = 0
    let durationMs = 0
    let stdout = ''
    let stderr = ''
    let returnValue: string | null = null
    let truncated = false
    let blockedReason: string | null = null

    if (input.mode === 'js-vm') {
      const code = input.code ?? ''
      program = 'node:vm'
      args = []
      commandDisplay = `vm.runInContext (${code.length} chars)`
      const vmRes = runIsolatedJsVm({
        code,
        contextData: input.contextData ?? {},
        timeoutMs: effectiveTimeout,
      })
      status = vmRes.status
      durationMs = vmRes.durationMs
      blockedReason = vmRes.blockedReason
      exitCode = vmRes.status === 'succeeded' ? 0 : 1
      const outCap = capText(redactText(vmRes.stdout), sbx.maxOutputChars)
      const errCap = capText(redactText(vmRes.stderr), sbx.maxOutputChars)
      const retCap = vmRes.returnValue ? capText(redactText(vmRes.returnValue), sbx.maxOutputChars) : null
      stdout = outCap.text
      stderr = errCap.text
      returnValue = retCap ? retCap.text : null
      truncated = outCap.truncated || errCap.truncated || Boolean(retCap?.truncated)
    } else if (input.mode === 'program-args') {
      program = (input.program ?? '').trim()
      args = Array.isArray(input.args) ? input.args.map((a) => String(a)) : []
      commandDisplay = [program, ...args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a))].join(' ')
      const policyErr = validateProgramAndArgs({
        program,
        args,
        profile: sbx.profile,
        networkPolicy: sbx.networkPolicy,
        allowedBinaries: sbx.allowedBinaries,
        sandboxRoot: sbx.rootDir,
      })
      if (policyErr) {
        status = 'blocked'
        blockedReason = policyErr
        exitCode = null
      } else {
        const env = buildScrubbedSandboxEnv(sbx.rootDir, {
          scrubHostEnv: sbx.scrubHostEnv,
          maxMemoryMb: sbx.maxMemoryMb,
          networkPolicy: sbx.networkPolicy,
          customEnv: sbx.customEnv,
        })
        const procRes = await runSeparatedProcess({
          program,
          args,
          cwd: resolvedCwd,
          env,
          timeoutMs: effectiveTimeout,
          maxOutputBytes: sbx.maxOutputChars * 2,
          stdin: input.stdin,
        })
        durationMs = procRes.durationMs
        exitCode = procRes.exitCode
        status = procRes.timedOut ? 'timed_out' : procRes.exitCode === 0 ? 'succeeded' : 'failed'
        const outCap = capText(redactText(procRes.stdout), sbx.maxOutputChars)
        const errCap = capText(redactText(procRes.stderr), sbx.maxOutputChars)
        stdout = outCap.text
        stderr = errCap.text
        truncated = outCap.truncated || errCap.truncated
      }
    } else {
      // guarded-shell mode
      const cmd = (input.command ?? '').trim()
      program = this.config.shell
      args = process.platform === 'win32' ? ['-Command', cmd] : ['-c', cmd]
      commandDisplay = cmd
      const shellErr = validateGuardedShellCommand({
        command: cmd,
        profile: sbx.profile,
        networkPolicy: sbx.networkPolicy,
      })
      if (shellErr) {
        status = 'blocked'
        blockedReason = shellErr
        exitCode = null
      } else {
        const env = buildScrubbedSandboxEnv(sbx.rootDir, {
          scrubHostEnv: sbx.scrubHostEnv,
          maxMemoryMb: sbx.maxMemoryMb,
          networkPolicy: sbx.networkPolicy,
          customEnv: sbx.customEnv,
        })
        const procRes = await runSeparatedProcess({
          program,
          args,
          cwd: resolvedCwd,
          env,
          timeoutMs: effectiveTimeout,
          maxOutputBytes: sbx.maxOutputChars * 2,
          stdin: input.stdin,
        })
        durationMs = procRes.durationMs
        exitCode = procRes.exitCode
        status = procRes.timedOut ? 'timed_out' : procRes.exitCode === 0 ? 'succeeded' : 'failed'
        const outCap = capText(redactText(procRes.stdout), sbx.maxOutputChars)
        const errCap = capText(redactText(procRes.stderr), sbx.maxOutputChars)
        stdout = outCap.text
        stderr = errCap.text
        truncated = outCap.truncated || errCap.truncated
      }
    }

    const outputSha256 = createHash('sha256')
      .update(`${status}|${exitCode ?? ''}|${stdout}|${stderr}|${returnValue ?? ''}`)
      .digest('hex')

    return this.runLocked(async () => {
      const record: SandboxExecutionRecord = {
        id: `sbx-exec-${randomUUID().slice(0, 8)}`,
        sandboxId: sbx.id,
        sandboxName: sbx.name,
        mode: input.mode,
        status,
        program,
        args,
        commandDisplay,
        cwdRelative: relative(sbx.rootDir, resolvedCwd) || '.',
        exitCode,
        durationMs,
        stdout,
        stderr,
        returnValue,
        truncated,
        blockedReason,
        envScrubbed: sbx.scrubHostEnv,
        networkPolicy: sbx.networkPolicy,
        outputSha256,
        actor,
        createdAt: now,
      }
      sbx.executionCount += 1
      if (status === 'blocked') {
        sbx.blockedCount += 1
      }
      sbx.lastExecutedAt = now
      sbx.updatedAt = now
      this.state.executions.unshift(record)
      await this.persist()
      return record
    })
  }
}
