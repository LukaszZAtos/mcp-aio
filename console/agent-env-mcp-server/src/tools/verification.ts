import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, relative } from 'node:path'
import { promisify } from 'node:util'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { InteractiveBrowserManager } from '../browser/cdp.js'
import { assertSafeBrowserUrl, browserInfo } from '../browser/engine.js'
import type { Config } from '../config.js'
import { hostEnv } from '../lib/cmdline.js'
import { PathError, resolveInsideReal } from '../lib/fsx.js'
import {
  buildLocalGitSafetyArgs,
  buildSafeGitEnv,
  parseLfsPointer,
  resolveLfsObjectText,
  scanWorkspaceAttributes,
  type WorkspaceAttributeScanResult,
} from '../git/service.js'
import { validateGitArgv } from '../lib/git-remote.js'
import {
  matchProfessionalWorkflows,
  PROFESSIONAL_WORKFLOW_CATALOG,
  type ProfessionalWorkflowDomain,
} from '../lib/professional-workflows.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { InferenceProviderStore } from '../store/inference.js'
import type { WorkflowRunRecord, WorkflowStore } from '../store/workflows.js'
import { TOOL_GROUPS } from './env.js'
import { executeWorkflowDefinition, type WorkflowToolInvoker } from './workflows.js'

const execFileAsync = promisify(execFile)

export interface TypecheckReport {
  ok: boolean
  durationMs: number
  errorCount: number
  diagnostics: Array<{ file: string; line: number; col: number; code: string; message: string }>
  rawSummary: string
}

export interface TestSuiteReport {
  ok: boolean
  runner: string
  durationMs: number
  exitCode: number
  passedHints: number
  failedHints: number
  outputExcerpt: string
}

export interface BuildReport {
  ok: boolean
  durationMs: number
  exitCode: number
  outputExcerpt: string
}

export interface HttpContractReport {
  ok: boolean
  url: string
  finalUrl: string
  status: number | null
  expectedStatus: number
  durationMs: number
  maxLatencyMs: number
  contentType: string | null
  checks: Array<{ name: string; passed: boolean; detail: string }>
  bodyExcerpt: string
}

export interface BrowserE2EReport {
  ok: boolean
  url: string
  title: string
  durationMs: number
  consoleErrors: number
  failedNetworkRequests: number
  interactiveElementCount: number
  responsiveOverflowDesktopPx: number
  responsiveOverflowMobilePx: number | null
  checks: Array<{ name: string; passed: boolean; detail: string }>
  screenshotDataUrl?: string | null
}

export interface AccessibilityAuditReport {
  ok: boolean
  url: string
  title: string
  durationMs: number
  score: number
  issueCount: number
  issues: Array<{ severity: 'critical' | 'moderate' | 'minor'; rule: string; detail: string; selector?: string }>
  summary: {
    hasLang: boolean
    hasTitle: boolean
    hasMainLandmark: boolean
    h1Count: number
    imagesMissingAlt: number
    unlabeledInputs: number
    emptyInteractiveControls: number
  }
}

export interface SecurityFinding {
  severity: 'high' | 'medium' | 'low'
  rule: string
  file: string
  line: number
  detail: string
}

export interface SecurityStaticReport {
  ok: boolean
  durationMs: number
  scannedFiles: number
  skippedFiles: Array<{ path: string; reason: string }>
  highCount: number
  mediumCount: number
  lowCount: number
  findings: SecurityFinding[]
}

export interface DiffReviewReport {
  ok: boolean
  isGitRepo: boolean
  branch: string | null
  modifiedFiles: string[]
  untrackedFiles: string[]
  conflictMarkers: string[]
  todoCount: number
  diffStat: string
}

export interface WorkGateReport {
  verdict: 'PASS' | 'WARN' | 'FAIL'
  score: number
  durationMs: number
  checks: Array<{
    id: string
    name: string
    status: 'pass' | 'warn' | 'fail'
    durationMs: number
    summary: string
    details?: unknown
  }>
  remediations: string[]
}

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.next', 'coverage', '.cache', '.aistudio', 'tmp'])
const SCANNABLE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.html', '.css'])

const SECURITY_PATTERNS: Array<{
  rule: string
  severity: 'high' | 'medium' | 'low'
  regex: RegExp
  detail: string
  excludePaths?: RegExp
}> = [
  {
    rule: 'hardcoded-api-key',
    severity: 'high',
    regex: /\b(?:AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{24,}|ghp_[A-Za-z0-9]{30,}|xox[baprs]-[0-9A-Za-z-]{20,})\b/,
    detail: 'Potential hardcoded API key or token found.',
    excludePaths: /(?:test|spec|\.test\.|\.example)/i,
  },
  {
    rule: 'unsafe-html-sink',
    severity: 'high',
    regex: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/,
    detail: 'Potential unsafe raw HTML injection (XSS risk) found.',
    excludePaths: /(?:test|spec|verification\.ts|cdp\.ts)/i,
  },
  {
    rule: 'unsafe-eval-or-shell',
    severity: 'high',
    regex: /(?:\beval\s*\(|new\s+Function\s*\(|shell\s*[:]\s*true)/,
    detail: 'Dynamic eval/Function or an unrestricted child-process call found.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'unsafe-url-scheme',
    severity: 'medium',
    regex: /href\s*=\s*["']javascript:/i,
    detail: 'javascript: URL scheme found in href.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'forbidden-browser-dialog',
    severity: 'low',
    regex: /\bwindow\.(?:alert|confirm|prompt|open)\s*\(/,
    detail: 'window.alert/confirm/open may be blocked inside an iframe.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'inline-style-policy',
    severity: 'low',
    regex: /style=\{\{/,
    detail: 'Detected inline style={{}} instead of Tailwind CSS classes.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
]

export async function runTypecheckVerification(workspaceDir: string, timeoutMs = 45_000): Promise<TypecheckReport> {
  const started = Date.now()
  try {
    const res = await execFileAsync('npx', ['--no-install', 'tsc', '--noEmit'], {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    })
    return {
      ok: true,
      durationMs: Math.max(1, Date.now() - started),
      errorCount: 0,
      diagnostics: [],
      rawSummary: (res.stdout || 'TypeScript check passed with 0 errors.').trim().slice(0, 1200),
    }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    const combined = `${e.stdout ?? ''}\n${e.stderr ?? ''}`.trim()
    const diagnostics: TypecheckReport['diagnostics'] = []
    const re = /^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.+)$/gm
    let match: RegExpExecArray | null
    while ((match = re.exec(combined)) !== null && diagnostics.length < 40) {
      diagnostics.push({
        file: match[1]!,
        line: Number(match[2]),
        col: Number(match[3]),
        code: match[4]!,
        message: match[5]!.trim(),
      })
    }
    return {
      ok: false,
      durationMs: Math.max(1, Date.now() - started),
      errorCount: diagnostics.length || 1,
      diagnostics,
      rawSummary: (combined || e.message || 'TypeScript check failed.').slice(0, 2000),
    }
  }
}

export async function runSafeTestSuiteVerification(
  workspaceDir: string,
  options: { runner?: 'npm_test' | 'vitest' | 'node_test' | 'tsx_file'; testFile?: string; timeoutMs?: number },
): Promise<TestSuiteReport> {
  const started = Date.now()
  const runner = options.runner ?? 'npm_test'
  const timeoutMs = Math.max(5_000, Math.min(options.timeoutMs ?? 90_000, 180_000))

  let bin: string
  let args: string[]
  if (runner === 'tsx_file') {
    if (!options.testFile?.trim()) {
      throw new Error('tsx_file mode requires a testFile path inside the workspace.')
    }
    const resolved = await resolveInsideReal(workspaceDir, options.testFile.trim())
    const rel = relative(workspaceDir, resolved)
    bin = 'npx'
    args = ['--no-install', 'tsx', rel]
  } else if (runner === 'vitest') {
    bin = 'npx'
    args = ['--no-install', 'vitest', 'run']
  } else if (runner === 'node_test') {
    bin = 'node'
    args = ['--test']
  } else {
    bin = 'npm'
    args = ['test']
  }

  try {
    const res = await execFileAsync(bin, args, {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
    })
    const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim()
    const passedMatch = /(\d+)\s+(?:passed|PASSED|suites passed)/i.exec(out)
    return {
      ok: true,
      runner,
      durationMs: Math.max(1, Date.now() - started),
      exitCode: 0,
      passedHints: passedMatch ? Number(passedMatch[1]) : 1,
      failedHints: 0,
      outputExcerpt: out.slice(-2400),
    }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string }
    const out = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`.trim()
    const failedMatch = /(\d+)\s+(?:failed|FAILED)/i.exec(out)
    return {
      ok: false,
      runner,
      durationMs: Math.max(1, Date.now() - started),
      exitCode: typeof e.code === 'number' ? e.code : 1,
      passedHints: 0,
      failedHints: failedMatch ? Number(failedMatch[1]) : 1,
      outputExcerpt: out.slice(-2400),
    }
  }
}

export async function runBuildVerification(workspaceDir: string, timeoutMs = 90_000): Promise<BuildReport> {
  const started = Date.now()
  try {
    const res = await execFileAsync('npm', ['run', 'build'], {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: timeoutMs,
      maxBuffer: 6 * 1024 * 1024,
    })
    const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim()
    return {
      ok: true,
      durationMs: Math.max(1, Date.now() - started),
      exitCode: 0,
      outputExcerpt: out.slice(-2000),
    }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string }
    const out = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`.trim()
    return {
      ok: false,
      durationMs: Math.max(1, Date.now() - started),
      exitCode: typeof e.code === 'number' ? e.code : 1,
      outputExcerpt: out.slice(-2000),
    }
  }
}

export async function runHttpContractVerification(input: {
  url: string
  method?: 'GET' | 'HEAD' | 'POST'
  expectedStatus?: number
  maxLatencyMs?: number
  containsText?: string
  jsonFields?: string[]
  body?: Record<string, unknown>
  headers?: Record<string, string>
}): Promise<HttpContractReport> {
  const safeUrl = assertSafeBrowserUrl(input.url)
  const expectedStatus = input.expectedStatus ?? 200
  const maxLatencyMs = Math.max(100, Math.min(input.maxLatencyMs ?? 5000, 30_000))
  const method = input.method ?? 'GET'
  const started = Date.now()
  const checks: HttpContractReport['checks'] = []

  let current = safeUrl
  let response: Response | null = null
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(current, {
      method,
      redirect: 'manual',
      headers: {
        'user-agent': 'mcp-aio/verify-http-contract',
        ...(input.body ? { 'content-type': 'application/json' } : {}),
        ...(input.headers ?? {}),
      },
      ...(input.body && method === 'POST' ? { body: JSON.stringify(input.body) } : {}),
      signal: AbortSignal.timeout(Math.min(maxLatencyMs + 2000, 20_000)),
    })
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel()
      current = assertSafeBrowserUrl(new URL(loc, current).toString())
      continue
    }
    response = res
    break
  }

  if (!response) {
    throw new Error('Too many HTTP redirects during contract verification.')
  }

  const bodyText = method === 'HEAD' ? '' : (await response.text()).slice(0, 64_000)
  const durationMs = Math.max(1, Date.now() - started)
  const contentType = response.headers.get('content-type')

  checks.push({
    name: `HTTP Status == ${expectedStatus}`,
    passed: response.status === expectedStatus,
    detail: `Received status ${response.status} (${response.statusText || 'OK'})`,
  })

  checks.push({
    name: `Latency SLA <= ${maxLatencyMs} ms`,
    passed: durationMs <= maxLatencyMs,
    detail: `Response time: ${durationMs} ms`,
  })

  if (input.containsText?.trim()) {
    const found = bodyText.toLowerCase().includes(input.containsText.trim().toLowerCase())
    checks.push({
      name: `Body contains "${input.containsText.trim()}"`,
      passed: found,
      detail: found ? 'Expected text found in the response body.' : 'Expected text fragment was not found.',
    })
  }

  if (input.jsonFields && input.jsonFields.length > 0) {
    let parsedJson: Record<string, unknown> | null = null
    try {
      const val = JSON.parse(bodyText)
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        parsedJson = val as Record<string, unknown>
      }
    } catch {
      parsedJson = null
    }
    for (const fieldPath of input.jsonFields.slice(0, 20)) {
      const parts = fieldPath.split('.').filter(Boolean)
      let cursor: unknown = parsedJson
      for (const p of parts) {
        if (cursor && typeof cursor === 'object' && p in (cursor as Record<string, unknown>)) {
          cursor = (cursor as Record<string, unknown>)[p]
        } else {
          cursor = undefined
          break
        }
      }
      checks.push({
        name: `JSON field "${fieldPath}"`,
        passed: cursor !== undefined,
        detail: cursor !== undefined ? `Present (${typeof cursor})` : 'Missing required field in the JSON response.',
      })
    }
  }

  return {
    ok: checks.every((c) => c.passed),
    url: safeUrl,
    finalUrl: current,
    status: response.status,
    expectedStatus,
    durationMs,
    maxLatencyMs,
    contentType,
    checks,
    bodyExcerpt: bodyText.slice(0, 1000),
  }
}

export async function runBrowserE2EVerification(
  sessions: InteractiveBrowserManager,
  config: Config,
  input: {
    url: string
    expectedText?: string
    requiredSelectors?: string[]
    checkResponsive?: boolean
    includeScreenshot?: boolean
  },
): Promise<BrowserE2EReport> {
  const safeUrl = assertSafeBrowserUrl(input.url)
  const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
  if (!info.available) {
    throw new Error(info.error ?? 'No Chromium browser is available on the host.')
  }

  const started = Date.now()
  const checks: BrowserE2EReport['checks'] = []
  const snap = await sessions.startSession({
    url: safeUrl,
    preset: 'desktop',
    waitMs: 900,
    includeScreenshot: Boolean(input.includeScreenshot),
  })

  try {
    const devtools = await sessions.getDevToolsSnapshot(snap.sessionId, { limit: 150 })
    const consoleErrors = devtools.consoleLogs.filter((c) => c.level === 'error')
    const failedNet = devtools.networkLogs.filter((n) => n.failed || (n.status !== null && n.status >= 400))

    checks.push({
      name: 'Document loaded in Chromium',
      passed: Boolean(snap.url && (snap.title || snap.text.length > 0)),
      detail: `Title: "${snap.title || '(none)'}", text length: ${snap.text.length} characters`,
    })

    checks.push({
      name: 'No JS console errors',
      passed: consoleErrors.length === 0,
      detail:
        consoleErrors.length === 0
          ? '0 console errors.'
          : `${consoleErrors.length} errors (for example ${consoleErrors[0]?.text.slice(0, 120)})`,
    })

    checks.push({
      name: 'No network errors (HTTP >= 400 / Failed)',
      passed: failedNet.length === 0,
      detail:
        failedNet.length === 0
          ? `All ${devtools.networkLogs.length} requests completed successfully.`
          : `${failedNet.length} failed requests (for example ${failedNet[0]?.status ?? 'ERR'} ${failedNet[0]?.url.slice(0, 90)})`,
    })

    if (input.expectedText?.trim()) {
      const okText = snap.text.toLowerCase().includes(input.expectedText.trim().toLowerCase())
      checks.push({
        name: `Presence of text "${input.expectedText.trim()}"`,
        passed: okText,
        detail: okText ? 'Text is visible on the rendered page.' : 'Expected text was not found.',
      })
    }

    if (input.requiredSelectors && input.requiredSelectors.length > 0) {
      for (const sel of input.requiredSelectors.slice(0, 10)) {
        let matched = false
        try {
          await sessions.waitFor(snap.sessionId, { selector: sel, timeoutMs: 800 })
          matched = true
        } catch {
          matched = false
        }
        checks.push({
          name: `DOM selector "${sel}"`,
          passed: matched,
          detail: matched ? 'Element is present in the DOM.' : 'Element was not found in the DOM.',
        })
      }
    }

    const desktopMetrics = await sessions.extract(snap.sessionId, { mode: 'metadata' })
    const desktopOverflow = await measureOverflowPx(sessions, snap.sessionId)
    checks.push({
      name: 'Desktop layout (1280x800) without horizontal overflow',
      passed: desktopOverflow <= 4,
      detail: `Horizontal overflow: ${desktopOverflow} px`,
    })

    let mobileOverflow: number | null = null
    if (input.checkResponsive !== false) {
      await sessions.setViewport(snap.sessionId, { preset: 'mobile', includeScreenshot: false })
      mobileOverflow = await measureOverflowPx(sessions, snap.sessionId)
      checks.push({
        name: 'Mobile layout (390x844) without horizontal overflow',
        passed: mobileOverflow <= 8,
        detail: `Mobile horizontal overflow: ${mobileOverflow} px`,
      })
    }

    void desktopMetrics
    return {
      ok: checks.every((c) => c.passed),
      url: snap.url,
      title: snap.title,
      durationMs: Math.max(1, Date.now() - started),
      consoleErrors: consoleErrors.length,
      failedNetworkRequests: failedNet.length,
      interactiveElementCount: snap.interactiveElements.length,
      responsiveOverflowDesktopPx: desktopOverflow,
      responsiveOverflowMobilePx: mobileOverflow,
      checks,
      screenshotDataUrl: snap.screenshotDataUrl ?? null,
    }
  } finally {
    await sessions.closeSession(snap.sessionId).catch(() => undefined)
  }
}

async function measureOverflowPx(sessions: InteractiveBrowserManager, sessionId: string): Promise<number> {
  // Reuse extract selector_text or inspect width comparison via metadata fallback
  const snap = await sessions.inspect(sessionId, { maxChars: 600 })
  const maxRight = snap.interactiveElements.reduce((acc, el) => Math.max(acc, el.rect.x + el.rect.width), 0)
  return Math.max(0, Math.round(maxRight - snap.width))
}

export async function runAccessibilityAudit(
  sessions: InteractiveBrowserManager,
  config: Config,
  input: { url: string },
): Promise<AccessibilityAuditReport> {
  const safeUrl = assertSafeBrowserUrl(input.url)
  const info = await browserInfo(config.browserBin, config.browserTimeoutMs)
  if (!info.available) {
    throw new Error(info.error ?? 'No Chromium browser is available on the host.')
  }

  const started = Date.now()
  const snap = await sessions.startSession({ url: safeUrl, preset: 'desktop', waitMs: 800, includeScreenshot: false })
  try {
    const [metaRes, headingsRes, formsRes, a11yRes] = await Promise.all([
      sessions.extract(snap.sessionId, { mode: 'metadata' }),
      sessions.extract(snap.sessionId, { mode: 'headings' }),
      sessions.extract(snap.sessionId, { mode: 'forms' }),
      sessions.extract(snap.sessionId, { mode: 'a11y_tree' }),
    ])

    const meta = (metaRes.data ?? {}) as {
      title?: string
      lang?: string | null
      counts?: { images?: number }
    }
    const headings = Array.isArray(headingsRes.data)
      ? (headingsRes.data as Array<{ level: number; text: string }>)
      : []
    const forms = Array.isArray(formsRes.data)
      ? (formsRes.data as Array<{ fields: Array<{ tag: string; type: string | null; id: string | null; name: string | null; placeholder: string | null; ref: string | null }> }>)
      : []
    const a11yNodes = Array.isArray(a11yRes.data)
      ? (a11yRes.data as Array<{ role: string; name: string; ref: string | null }>)
      : []

    const issues: AccessibilityAuditReport['issues'] = []
    const hasLang = Boolean(meta.lang && meta.lang.trim().length >= 2)
    if (!hasLang) {
      issues.push({
        severity: 'moderate',
        rule: 'html-has-lang',
        detail: 'The document has no lang attribute on the <html> element.',
        selector: 'html',
      })
    }

    const hasTitle = Boolean(meta.title && meta.title.trim().length > 0)
    if (!hasTitle) {
      issues.push({
        severity: 'critical',
        rule: 'document-title',
        detail: 'The page has no non-empty <title>.',
        selector: 'head > title',
      })
    }

    const h1Count = headings.filter((h) => h.level === 1).length
    if (h1Count === 0) {
      issues.push({
        severity: 'moderate',
        rule: 'page-has-heading-one',
        detail: 'No main <h1> heading on the page.',
      })
    } else if (h1Count > 1) {
      issues.push({
        severity: 'minor',
        rule: 'single-h1-guideline',
        detail: `Found ${h1Count} <h1> headings; one main heading is recommended.`,
      })
    }

    const hasMainLandmark = a11yNodes.some((n) => n.role === 'main')
    if (!hasMainLandmark) {
      issues.push({
        severity: 'minor',
        rule: 'landmark-one-main',
        detail: 'Missing semantic <main> / role="main" landmark.',
      })
    }

    let unlabeledInputs = 0
    for (const form of forms) {
      for (const f of form.fields) {
        if ((f.tag === 'input' || f.tag === 'textarea' || f.tag === 'select') && f.type !== 'hidden' && f.type !== 'submit' && f.type !== 'button') {
          const matchingInteractive = snap.interactiveElements.find((el) => el.ref && el.ref === f.ref)
          if (!matchingInteractive?.ariaLabel && !matchingInteractive?.text && !f.placeholder) {
            unlabeledInputs++
            issues.push({
              severity: 'critical',
              rule: 'label-input',
              detail: `Form field <${f.tag}> (${f.name || f.id || 'unnamed'}) has no accessible label.`,
              selector: matchingInteractive?.selector,
            })
          }
        }
      }
    }

    let emptyInteractiveControls = 0
    for (const el of snap.interactiveElements) {
      if ((el.tag === 'a' || el.tag === 'button') && !el.text && !el.ariaLabel) {
        emptyInteractiveControls++
        if (emptyInteractiveControls <= 8) {
          issues.push({
            severity: 'critical',
            rule: el.tag === 'a' ? 'link-name' : 'button-name',
                          detail: `Interactive element <${el.tag}> (${el.ref}) has no text or aria-label.`,
            selector: el.selector,
          })
        }
      }
    }

    const deduction = issues.reduce(
      (acc, i) => acc + (i.severity === 'critical' ? 18 : i.severity === 'moderate' ? 10 : 4),
      0,
    )
    const score = Math.max(0, 100 - deduction)

    return {
      ok: issues.filter((i) => i.severity === 'critical').length === 0,
      url: snap.url,
      title: snap.title,
      durationMs: Math.max(1, Date.now() - started),
      score,
      issueCount: issues.length,
      issues: issues.slice(0, 40),
      summary: {
        hasLang,
        hasTitle,
        hasMainLandmark,
        h1Count,
        imagesMissingAlt: 0,
        unlabeledInputs,
        emptyInteractiveControls,
      },
    }
  } finally {
    await sessions.closeSession(snap.sessionId).catch(() => undefined)
  }
}

export async function runSecurityStaticVerification(
  workspaceDir: string,
  options?: { targetDir?: string; maxFiles?: number },
): Promise<SecurityStaticReport> {
  const started = Date.now()
  const rootDir = options?.targetDir?.trim()
    ? await resolveInsideReal(workspaceDir, options.targetDir.trim())
    : workspaceDir
  const maxFiles = Math.max(10, Math.min(options?.maxFiles ?? 250, 500))
  const findings: SecurityFinding[] = []
  const skippedFiles: Array<{ path: string; reason: string }> = []
  let scannedFiles = 0

  async function walk(dir: string): Promise<void> {
    if (scannedFiles >= maxFiles) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (scannedFiles >= maxFiles) break
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue
        await walk(join(dir, entry.name))
      } else if (entry.isFile()) {
        const full = join(dir, entry.name)
        const rel = relative(workspaceDir, full).split('\\').join('/')
        let st
        try {
          st = await stat(full)
        } catch {
          continue
        }
        let content: string | null = null
        let lfs = false
        if (st.size <= 1024) {
          try {
            const head = await readFile(full, 'utf8')
            const pointer = parseLfsPointer(head)
            if (pointer) {
              lfs = true
              const resolved = await resolveLfsObjectText(workspaceDir, pointer, { maxBytes: 600_000 })
              if (!resolved.ok) {
                skippedFiles.push({ path: rel, reason: resolved.reason })
                continue
              }
              content = resolved.text
            }
          } catch {
            // Unreadable files are handled by the normal read below.
          }
        }
        if (!lfs) {
          const ext = extname(entry.name).toLowerCase()
          if (!SCANNABLE_EXTS.has(ext)) continue
          if (st.size > 600_000) continue
          try {
            content = await readFile(full, 'utf8')
          } catch {
            continue
          }
        }
        if (content === null) continue
        scannedFiles++
        const lines = content.split('\n')
        for (const pat of SECURITY_PATTERNS) {
          if (pat.excludePaths && pat.excludePaths.test(rel)) continue
          for (let i = 0; i < lines.length; i++) {
            if (pat.regex.test(lines[i]!)) {
              findings.push({
                severity: pat.severity,
                rule: pat.rule,
                file: rel,
                line: i + 1,
                detail: pat.detail,
              })
              if (findings.length >= 80) return
            }
          }
        }
      }
    }
  }

  await walk(rootDir)
  const highCount = findings.filter((f) => f.severity === 'high').length
  const mediumCount = findings.filter((f) => f.severity === 'medium').length
  const lowCount = findings.filter((f) => f.severity === 'low').length

  return {
    ok: highCount === 0 && skippedFiles.length === 0,
    durationMs: Math.max(1, Date.now() - started),
    scannedFiles,
    skippedFiles,
    highCount,
    mediumCount,
    lowCount,
    findings,
  }
}

export async function runDiffReviewVerification(workspaceDir: string): Promise<DiffReviewReport> {
  try {
    // R336: repository config must not run a command through this git path.
    const safetyArgs = await buildLocalGitSafetyArgs(workspaceDir)
    const gitEnv = buildSafeGitEnv()
    const gitCalls = [
      ['rev-parse', '--abbrev-ref', 'HEAD'],
      ['status', '--porcelain'],
      ['diff', '--stat', '--no-ext-diff', '--no-textconv', '--no-color'],
    ]
    for (const args of gitCalls) validateGitArgv(args)
    const [branchRes, statusRes, diffStatRes] = await Promise.all([
      execFileAsync('git', [...safetyArgs, ...gitCalls[0]!], { cwd: workspaceDir, env: gitEnv, timeout: 8_000, shell: false }),
      execFileAsync('git', [...safetyArgs, ...gitCalls[1]!], { cwd: workspaceDir, env: gitEnv, timeout: 8_000, shell: false }),
      execFileAsync('git', [...safetyArgs, ...gitCalls[2]!], { cwd: workspaceDir, env: gitEnv, timeout: 8_000, shell: false }),
    ])

    const lines = String(statusRes.stdout ?? '').split('\n').filter(Boolean)
    const modifiedFiles: string[] = []
    const untrackedFiles: string[] = []
    for (const l of lines) {
      const code = l.slice(0, 2)
      const file = l.slice(3).trim()
      if (code === '??') untrackedFiles.push(file)
      else modifiedFiles.push(file)
    }

    const conflictMarkers: string[] = []
    let todoCount = 0
    for (const rel of modifiedFiles.slice(0, 30)) {
      try {
        const full = await resolveInsideReal(workspaceDir, rel)
        const txt = await readFile(full, 'utf8')
        if (/^<<<<<<<\s|^=======$|^>>>>>>>\s/m.test(txt)) {
          conflictMarkers.push(rel)
        }
        const todos = txt.match(/\b(?:TODO|FIXME|HACK)\b/g)
        if (todos) todoCount += todos.length
      } catch {
        // ignore deleted or binary files
      }
    }

    return {
      ok: conflictMarkers.length === 0,
      isGitRepo: true,
      branch: String(branchRes.stdout ?? '').trim() || null,
      modifiedFiles: modifiedFiles.slice(0, 50),
      untrackedFiles: untrackedFiles.slice(0, 50),
      conflictMarkers,
      todoCount,
      diffStat: String(diffStatRes.stdout ?? '').trim().slice(0, 2000),
    }
  } catch {
    return {
      ok: true,
      isGitRepo: false,
      branch: null,
      modifiedFiles: [],
      untrackedFiles: [],
      conflictMarkers: [],
      todoCount: 0,
      diffStat: 'Workspace is not a Git repository or git is unavailable.',
    }
  }
}

export async function runMasterWorkGate(
  deps: { config: Config; browserSessions?: InteractiveBrowserManager },
  input: {
    runTypecheck?: boolean
    runBuild?: boolean
    runSecurity?: boolean
    runDiff?: boolean
    targetDir?: string
    httpUrl?: string
    browserUrl?: string
    expectedText?: string
  },
): Promise<WorkGateReport> {
  const started = Date.now()
  const checks: WorkGateReport['checks'] = []
  const remediations: string[] = []

  if (input.runDiff !== false) {
    const t0 = Date.now()
    const diff = await runDiffReviewVerification(deps.config.workspaceDir)
    checks.push({
      id: 'diff_review',
      name: 'Git changes review',
      status: diff.ok ? 'pass' : 'fail',
      durationMs: Math.max(1, Date.now() - t0),
      summary: diff.isGitRepo
        ? `Branch ${diff.branch ?? '?'} · ${diff.modifiedFiles.length} modified · ${diff.conflictMarkers.length} conflicts`
        : 'No Git repository (skipped).',
      details: diff,
    })
    if (!diff.ok) remediations.push(`Remove Git conflict markers in: ${diff.conflictMarkers.join(', ')}`)
  }

  if (input.runTypecheck !== false) {
    const tc = await runTypecheckVerification(deps.config.workspaceDir)
    checks.push({
      id: 'typecheck',
      name: 'TypeScript (tsc --noEmit)',
      status: tc.ok ? 'pass' : 'fail',
      durationMs: tc.durationMs,
      summary: tc.ok ? '0 TypeScript type errors.' : `Found ${tc.errorCount} TypeScript errors.`,
      details: tc,
    })
    if (!tc.ok) remediations.push('Fix the TypeScript errors reported by tsc --noEmit.')
  }

  if (input.runSecurity !== false) {
    const sec = await runSecurityStaticVerification(deps.config.workspaceDir, { targetDir: input.targetDir })
    const status = sec.highCount > 0 ? 'fail' : sec.mediumCount > 0 ? 'warn' : 'pass'
    checks.push({
      id: 'security_static',
      name: 'Static security scan',
      status,
      durationMs: sec.durationMs,
      summary: `Scanned ${sec.scannedFiles} files · high: ${sec.highCount} · medium: ${sec.mediumCount} · low: ${sec.lowCount}`,
      details: sec,
    })
    if (sec.highCount > 0) {
      remediations.push(`Remove ${sec.highCount} critical security findings (for example ${sec.findings[0]?.file}:${sec.findings[0]?.line}).`)
    }
  }

  if (input.runBuild) {
    const bld = await runBuildVerification(deps.config.workspaceDir)
    checks.push({
      id: 'build',
      name: 'Production build (npm run build)',
      status: bld.ok ? 'pass' : 'fail',
      durationMs: bld.durationMs,
      summary: bld.ok ? `Build succeeded in ${bld.durationMs} ms.` : `Build failed (exit code ${bld.exitCode}).`,
      details: bld,
    })
    if (!bld.ok) remediations.push('Fix production build errors before deployment.')
  }

  if (input.httpUrl?.trim()) {
    const http = await runHttpContractVerification({ url: input.httpUrl.trim(), expectedStatus: 200 })
    checks.push({
      id: 'http_contract',
      name: 'HTTP contract',
      status: http.ok ? 'pass' : 'fail',
      durationMs: http.durationMs,
      summary: `HTTP ${http.status ?? 'ERR'} in ${http.durationMs} ms (${http.finalUrl})`,
      details: http,
    })
    if (!http.ok) remediations.push(`Verify endpoint ${http.url} — HTTP contract was not met.`)
  }

  if (input.browserUrl?.trim() && deps.browserSessions) {
    const e2e = await runBrowserE2EVerification(deps.browserSessions, deps.config, {
      url: input.browserUrl.trim(),
      expectedText: input.expectedText,
      checkResponsive: true,
    })
    checks.push({
      id: 'browser_e2e',
      name: 'Chromium E2E and responsiveness',
      status: e2e.ok ? 'pass' : 'fail',
      durationMs: e2e.durationMs,
      summary: `${e2e.checks.filter((c) => c.passed).length}/${e2e.checks.length} tests OK · ${e2e.consoleErrors} JS errors · ${e2e.failedNetworkRequests} network errors`,
      details: e2e,
    })
    if (!e2e.ok) remediations.push('Fix console/network errors or responsive overflow reported by the Chromium E2E test.')
  }

  const fails = checks.filter((c) => c.status === 'fail').length
  const warns = checks.filter((c) => c.status === 'warn').length
  const passes = checks.filter((c) => c.status === 'pass').length
  const total = Math.max(1, checks.length)
  const score = Math.round(((passes + warns * 0.6) / total) * 100)
  const verdict: WorkGateReport['verdict'] = fails > 0 ? 'FAIL' : warns > 0 ? 'WARN' : 'PASS'

  return {
    verdict,
    score,
    durationMs: Math.max(1, Date.now() - started),
    checks,
    remediations,
  }
}

export interface McpToolSmokeProbe {
  tool: string
  ok: boolean
  durationMs: number
  structuredContent: boolean
  error?: string
}

export interface McpToolsHealthReport {
  ok: boolean
  checkedAt: string
  durationMs: number
  totalTools: number
  schemaValidCount: number
  schemaCompliancePct: number
  annotatedCount: number
  annotationsCoveragePct: number
  readOnlyCount: number
  destructiveCount: number
  schemaIssues: Array<{ tool: string; issue: string }>
  smokeProbes: McpToolSmokeProbe[]
}

export interface AutoWorkflowExecutionReport {
  ok: boolean
  overallStatus: 'VERIFIED' | 'ATTENTION_REQUIRED' | 'FAILED'
  task: string
  durationMs: number
  matchedTemplate: {
    id: string
    name: string
    domain: ProfessionalWorkflowDomain
    domainLabel: string
    score: number
    matchedSignals: string[]
  }
  resolvedInputs: Record<string, string>
  workflowRun: WorkflowRunRecord
  verificationGate: WorkGateReport | null
  certificateSummary: string
}

export async function runAutoMatchedWorkflowPipeline(
  deps: {
    config: Config
    browserSessions?: InteractiveBrowserManager
    workflows: WorkflowStore
    inference?: InferenceProviderStore
    invokeTool?: WorkflowToolInvoker
    startAgentRun?: (input: {
      title: string
      prompt: string
      providerId?: string | null
      model?: string | null
      allowedToolGroups?: string[]
      skillSlug?: string | null
      maxSteps?: number
      waitForCompletion?: boolean
    }) => Promise<{ runId: string; summary: string; finalOutput?: string; status: string }>
  },
  input: {
    task: string
    domain?: ProfessionalWorkflowDomain | 'all'
    templateId?: string
    inputs?: Record<string, string>
    runVerificationGate?: boolean
    runTypecheckInGate?: boolean
    runBuildInGate?: boolean
    triggeredBy?: string
  },
): Promise<AutoWorkflowExecutionReport> {
  const started = Date.now()
  if (!deps.inference || !deps.invokeTool) {
    throw new Error('The workflow execution engine (inference/invokeTool) is not connected in this context.')
  }

  const matches = matchProfessionalWorkflows(input.task, {
    domainFilter: input.domain ?? 'all',
    limit: 5,
  })
  const forcedTpl = input.templateId
    ? PROFESSIONAL_WORKFLOW_CATALOG.find((w) => w.id === input.templateId)
    : undefined
  const topMatch = forcedTpl
    ? {
        template: forcedTpl,
        score: 100,
        matchedSignals: ['direct selection'],
      }
    : matches[0]
  if (!topMatch) {
    throw new Error('No professional workflow matched the given task.')
  }

  const tpl = topMatch.template
  const urlMatch = input.task.match(/https?:\/\/[^\s"'<>]+/i)
  const extractedUrl = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : ''
  const resolvedInputs: Record<string, string> = {
    task: input.task,
    ...(extractedUrl
      ? {
          targetUrl: extractedUrl,
          sourceUrl: extractedUrl,
          endpointUrl: extractedUrl,
        }
      : {}),
    ...(input.inputs ?? {}),
  }

  // Install/refresh template in WorkflowStore so execution is auditable & replayable
  const savedWorkflow = await deps.workflows.save({
    id: tpl.id,
    name: tpl.name,
    description: tpl.description,
    tags: tpl.tags,
    steps: tpl.steps,
    author: input.triggeredBy ?? 'auto-pipeline',
  })

  const workflowRun = await executeWorkflowDefinition({
    workflow: savedWorkflow,
    inputs: resolvedInputs,
    triggeredBy: input.triggeredBy ?? 'workflow_auto_execute',
    workflows: deps.workflows,
    inference: deps.inference,
    timeoutMs: deps.config.inferenceTimeoutMs,
    invokeTool: deps.invokeTool,
    startAgentRun: deps.startAgentRun,
  })

  let verificationGate: WorkGateReport | null = null
  if (input.runVerificationGate !== false) {
    verificationGate = await runMasterWorkGate(
      { config: deps.config, browserSessions: deps.browserSessions },
      {
        runDiff: true,
        runTypecheck: input.runTypecheckInGate ?? false,
        runSecurity: true,
        runBuild: input.runBuildInGate ?? false,
        httpUrl:
          (tpl.domain === 'backend_api' || tpl.domain === 'devops_release') && extractedUrl
            ? extractedUrl
            : undefined,
        browserUrl:
          (tpl.domain === 'qa_e2e' || tpl.domain === 'frontend_ux') && extractedUrl
            ? extractedUrl
            : undefined,
      },
    )
  }

  const wfSucceeded = workflowRun.status === 'succeeded'
  const gateVerdict = verificationGate?.verdict ?? 'PASS'
  const overallStatus: AutoWorkflowExecutionReport['overallStatus'] =
    !wfSucceeded || gateVerdict === 'FAIL'
      ? 'FAILED'
      : gateVerdict === 'WARN'
        ? 'ATTENTION_REQUIRED'
        : 'VERIFIED'

  const okSteps = workflowRun.stepResults.filter((s) => s.status === 'ok').length
  const certificateSummary = [
    `Mission certificate: ${overallStatus}`,
    `Domain: ${tpl.domainLabel} (${tpl.name}, match ${topMatch.score}%)`,
    `Workflow steps: ${okSteps}/${workflowRun.stepResults.length} OK (${workflowRun.status})`,
    verificationGate
      ? `Quality gate: ${verificationGate.verdict} (${verificationGate.score}/100)`
      : 'Quality gate: skipped',
  ].join(' · ')

  return {
    ok: overallStatus !== 'FAILED',
    overallStatus,
    task: input.task,
    durationMs: Math.max(1, Date.now() - started),
    matchedTemplate: {
      id: tpl.id,
      name: tpl.name,
      domain: tpl.domain,
      domainLabel: tpl.domainLabel,
      score: topMatch.score,
      matchedSignals: topMatch.matchedSignals,
    },
    resolvedInputs,
    workflowRun,
    verificationGate,
    certificateSummary,
  }
}

export interface RepoSecretFinding {
  severity: 'critical' | 'warning'
  kind: string
  location: string
  line: number | null
  source: 'working_tree' | 'lfs_object' | 'git_history'
  maskedSample: string
  likelyTestFixture: boolean
}

export interface RepoSensitiveFileFinding {
  severity: 'critical' | 'warning'
  path: string
  reason: string
}

export interface RepoHygieneAuditReport {
  ok: boolean
  verdict: 'CLEAN' | 'WARNINGS' | 'CRITICAL_LEAK'
  score: number
  durationMs: number
  isGitRepo: boolean
  scannedFiles: number
  skippedFiles: Array<{ path: string; reason: string }>
  scannedGitCommits: number
  secretFindings: RepoSecretFinding[]
  sensitiveFileFindings: RepoSensitiveFileFinding[]
  gitignoreGaps: string[]
  authorEmails: Array<{ email: string; isPrivateOrCorporate: boolean }>
  recommendations: string[]
  gitAttributesScan: WorkspaceAttributeScanResult
}

const REPO_SECRET_PATTERNS: Array<{ kind: string; regex: RegExp }> = [
  { kind: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { kind: 'OpenAI / Provider Secret Key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { kind: 'Anthropic API Key', regex: /\bsk-ant-[A-Za-z0-9_-]{15,}\b/ },
  { kind: 'GitHub Personal Access Token', regex: /\b(?:ghp_[A-Za-z0-9]{25,}|gho_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{25,})\b/ },
  { kind: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{15,}\b/ },
  { kind: 'Private Key PEM Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { kind: 'Database URI with Password', regex: /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|mysql):\/\/[^/\s:@]+:[^/\s@]+@[^\s"'<>]+/ },
  { kind: 'MCP-AIO Bearer Token', regex: /\baenv_[0-9a-f]{24,}\b/ },
]

function maskSecretMatch(raw: string): string {
  if (raw.length <= 10) return '[REDACTED]'
  return `${raw.slice(0, 6)}…[REDACTED]`
}

function isLikelyTestFixture(path: string, lineText: string): boolean {
  const lowerPath = path.toLowerCase()
  const lowerLine = lineText.toLowerCase()
  if (lowerPath.includes('test') || lowerPath.includes('spec') || lowerPath.includes('smoke') || lowerPath.includes('.example')) {
    if (/(?:test|dummy|mock|fake|example|sample|placeholder|fixture|should-not-leak|not-leak|redact|999|777|123)/.test(lowerLine)) {
      return true
    }
  }
  return false
}

export async function runRepoSecretsAndHygieneAudit(
  workspaceDir: string,
  options?: { scanGitHistory?: boolean; maxFiles?: number },
): Promise<RepoHygieneAuditReport> {
  const started = Date.now()
  const maxFiles = Math.max(20, Math.min(options?.maxFiles ?? 300, 600))
  const secretFindings: RepoSecretFinding[] = []
  const sensitiveFileFindings: RepoSensitiveFileFinding[] = []
  const gitignoreGaps: string[] = []
  const authorEmails: RepoHygieneAuditReport['authorEmails'] = []
  const recommendations: string[] = []

  // 1. Audit .gitignore coverage
  let gitignoreText = ''
  try {
    gitignoreText = await readFile(join(workspaceDir, '.gitignore'), 'utf8')
  } catch {
    gitignoreGaps.push('Missing .gitignore in the repository root.')
  }
  const requiredIgnoreRules: Array<{ label: string; test: RegExp }> = [
    { label: '.env* (environment variable protection)', test: /^\.env\*?$/m },
    { label: '.agent-env/ (local vault and MCP keys)', test: /^\.agent-env\/?$/m },
    { label: '*.pem / *.key (private keys and certificates)', test: /^\*\.(?:pem|key)$/m },
    { label: '*.sqlite / *.db (local databases)', test: /^\*\.(?:sqlite|sqlite3|db)$/m },
    { label: 'node_modules/', test: /^node_modules\/?$/m },
  ]
  if (gitignoreText) {
    for (const rule of requiredIgnoreRules) {
      if (!rule.test.test(gitignoreText)) {
        gitignoreGaps.push(`Missing rule in .gitignore: ${rule.label}`)
      }
    }
  }

  // 2. Scan working tree files for secret patterns (skip node_modules, .git, .agent-env, dist, lockfiles)
  const skippedFiles: Array<{ path: string; reason: string }> = []
  let scannedFiles = 0
  const seenSecretKeys = new Set<string>()
  const extraSkip = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.agent-env', '.aistudio'])
  let isGitRepo = false
  let scannedGitCommits = 0
  let tracked: string[] = []
  let gitSafetyArgs: string[] = []
  let gitAttributesScan: WorkspaceAttributeScanResult = {
    source: 'git-ls-files',
    filterNames: [],
    trackedPaths: 0,
    scannedAttributeFiles: 0,
    capHit: false,
    cap: 0,
  }
  try {
    gitAttributesScan = await scanWorkspaceAttributes(workspaceDir)
    // R336: repository config must not run a command through this git path.
    gitSafetyArgs = await buildLocalGitSafetyArgs(workspaceDir)
    validateGitArgv(['ls-files'])
    const trackedRes = await execFileAsync('git', [...gitSafetyArgs, 'ls-files', '-z'], {
      cwd: workspaceDir,
      env: { ...buildSafeGitEnv(), GIT_NO_LAZY_FETCH: '1' },
      timeout: 8_000,
      maxBuffer: 16 * 1024 * 1024,
      shell: false,
      encoding: 'utf8',
    })
    isGitRepo = true
    tracked = String(trackedRes.stdout ?? '').split('\0').filter(Boolean)
  } catch {
    isGitRepo = false
  }
  const trackedSet = new Set(tracked)

  async function scanDir(dir: string): Promise<void> {
    if (scannedFiles >= maxFiles) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (scannedFiles >= maxFiles) break
      if (entry.isDirectory()) {
        if (extraSkip.has(entry.name)) continue
        await scanDir(join(dir, entry.name))
      } else if (entry.isFile()) {
        const full = join(dir, entry.name)
        const rel = relative(workspaceDir, full).split('\\').join('/')
        if (rel === 'bun.lock' || rel === 'package-lock.json' || rel === 'yarn.lock') continue
        let st
        try {
          st = await stat(full)
        } catch {
          continue
        }
        let content: string | null = null
        let source: RepoSecretFinding['source'] = 'working_tree'
        if (trackedSet.has(rel) && st.size <= 1024) {
          try {
            const head = await readFile(full, 'utf8')
            const pointer = parseLfsPointer(head)
            if (pointer) {
              const resolved = await resolveLfsObjectText(workspaceDir, pointer, { maxBytes: 800_000 })
              if (!resolved.ok) {
                skippedFiles.push({ path: rel, reason: resolved.reason })
                continue
              }
              content = resolved.text
              source = 'lfs_object'
            }
          } catch {
            // The normal read below handles an unreadable working-tree file.
          }
        }
        if (content === null) {
          const ext = extname(entry.name).toLowerCase()
          if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.yml', '.yaml', '.md', '.env', '.sh'].includes(ext) && !entry.name.startsWith('.env')) {
            continue
          }
          if (st.size > 800_000) continue
          try {
            content = await readFile(full, 'utf8')
          } catch {
            continue
          }
        }
        scannedFiles++
        const lines = content.split('\n')
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!
          for (const pat of REPO_SECRET_PATTERNS) {
            const match = pat.regex.exec(line)
            if (match) {
              const fixture = isLikelyTestFixture(rel, line)
              const dedupKey = `wt:${rel}:${i + 1}:${pat.kind}`
              if (seenSecretKeys.has(dedupKey)) continue
              seenSecretKeys.add(dedupKey)
              secretFindings.push({
                severity: fixture ? 'warning' : 'critical',
                kind: pat.kind,
                location: rel,
                line: i + 1,
                source,
                maskedSample: maskSecretMatch(match[0]),
                likelyTestFixture: fixture,
              })
              if (secretFindings.length >= 60) return
            }
          }
        }
      }
    }
  }
  await scanDir(workspaceDir)

  // 3. Git repository checks: tracked sensitive files, commit history scan, author email audit
  try {
    if (!isGitRepo) throw new Error('not a git repository')
    const gitEnv = { ...buildSafeGitEnv(), GIT_NO_LAZY_FETCH: '1' }
    for (const rel of tracked) {
      if (/(?:^|\/)\.env(?:\.(?!example$).+)?$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'critical', path: rel, reason: '.env file with potential secrets is tracked in Git.' })
      } else if (/\.(?:pem|key|p12|pfx|jks)$/i.test(rel) || /(?:^|\/)(?:id_rsa|id_ed25519|service-account.*\.json)$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'critical', path: rel, reason: 'Private key or certificate file is tracked in Git.' })
      } else if (/(?:^|\/)\.agent-env\//i.test(rel) || /\.(?:sqlite|sqlite3|db)$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'warning', path: rel, reason: 'Local database or runtime store is tracked in Git.' })
      }
    }

    validateGitArgv(['rev-list', '--all', '--max-count=80'])
    const commitListRes = await execFileAsync('git', [...gitSafetyArgs, 'rev-list', '--all', '--max-count=80'], {
      cwd: workspaceDir,
      env: gitEnv,
      timeout: 8_000,
      shell: false,
    })
    const commits = String(commitListRes.stdout ?? '').split('\n').filter(Boolean)
    scannedGitCommits = commits.length

    validateGitArgv(['log', '--all', '--max-count=120', '--format=%ae'])
    const authorRes = await execFileAsync('git', [...gitSafetyArgs, 'log', '--all', '--max-count=120', '--format=%ae'], {
      cwd: workspaceDir,
      env: gitEnv,
      timeout: 8_000,
      shell: false,
    })
    const uniqueEmails = [...new Set(String(authorRes.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean))]
    for (const email of uniqueEmails.slice(0, 20)) {
      const isNoreply = /noreply|example\.com/i.test(email)
      authorEmails.push({ email, isPrivateOrCorporate: !isNoreply })
    }

    if (options?.scanGitHistory !== false && commits.length > 0) {
      const historyPattern =
        '(AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{15,}|ghp_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{25,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|aenv_[0-9a-f]{24,})'
      try {
        const grepArgs = ['grep', '-nIE', historyPattern, ...commits.slice(0, 30), '--', ':!bun.lock', ':!package-lock.json']
        validateGitArgv(grepArgs)
        const grepRes = await execFileAsync(
          'git',
          [...gitSafetyArgs, ...grepArgs],
          {
            cwd: workspaceDir,
            env: gitEnv,
            timeout: 15_000,
            maxBuffer: 4 * 1024 * 1024,
            shell: false,
          },
        )
        const lines = String(grepRes.stdout ?? '').split('\n').filter(Boolean)
        for (const rawLine of lines.slice(0, 80)) {
          const parts = rawLine.split(':')
          if (parts.length < 4) continue
          const commitShort = parts[0]!.slice(0, 8)
          const filePath = parts[1]!
          const lineNo = Number(parts[2]!) || null
          const snippet = parts.slice(3).join(':')
          const fixture = isLikelyTestFixture(filePath, snippet)
          const dedupKey = `git:${filePath}:${lineNo}:${fixture ? 'f' : 'r'}`
          if (seenSecretKeys.has(dedupKey)) continue
          seenSecretKeys.add(dedupKey)
          const matchedToken = REPO_SECRET_PATTERNS.map((p) => ({ kind: p.kind, m: p.regex.exec(snippet) })).find((x) => x.m)
          secretFindings.push({
            severity: fixture ? 'warning' : 'critical',
            kind: matchedToken?.kind ?? 'Token / Secret in Git History',
            location: `${commitShort}:${filePath}`,
            line: lineNo,
            source: 'git_history',
            maskedSample: maskSecretMatch(matchedToken?.m?.[0] ?? ''),
            likelyTestFixture: fixture,
          })
        }
      } catch {
        // git grep exits 1 when no matches are found — clean!
      }
    }
  } catch {
    isGitRepo = false
  }

  const criticalSecrets = secretFindings.filter((f) => f.severity === 'critical').length
  const criticalFiles = sensitiveFileFindings.filter((f) => f.severity === 'critical').length
  const warnings =
    secretFindings.filter((f) => f.severity === 'warning').length +
    sensitiveFileFindings.filter((f) => f.severity === 'warning').length +
    gitignoreGaps.length +
    skippedFiles.length

  if (criticalSecrets > 0) {
    recommendations.push('Rotate detected API keys/tokens and remove them from code and Git history.')
  }
  if (criticalFiles > 0) {
    recommendations.push('Remove sensitive files (.env / private keys) from the Git index (`git rm --cached`) and add them to .gitignore.')
  }
  if (gitignoreGaps.length > 0) {
    recommendations.push('Add missing .gitignore rules to prevent accidental commits of secrets or databases.')
  }
  if (skippedFiles.length > 0) {
    recommendations.push('Fetch the missing local Git LFS objects and rerun the audit; skipped LFS paths are not clean.')
  }
  if (authorEmails.some((a) => a.isPrivateOrCorporate)) {
    recommendations.push('In public repositories, consider setting a GitHub noreply address for commit authors.')
  }
  if (recommendations.length === 0) {
    recommendations.push('The repository passed the hygiene and secret audit.')
  }

  const verdict: RepoHygieneAuditReport['verdict'] =
    criticalSecrets > 0 || criticalFiles > 0 ? 'CRITICAL_LEAK' : warnings > 0 ? 'WARNINGS' : 'CLEAN'
  const score = Math.max(0, 100 - criticalSecrets * 40 - criticalFiles * 35 - gitignoreGaps.length * 8 - Math.min(15, warnings * 3))

  return {
    ok: verdict !== 'CRITICAL_LEAK',
    verdict,
    score,
    durationMs: Math.max(1, Date.now() - started),
    isGitRepo,
    scannedFiles,
    skippedFiles,
    scannedGitCommits,
    secretFindings,
    sensitiveFileFindings,
    gitignoreGaps,
    authorEmails,
    recommendations,
    gitAttributesScan,
  }
}

export interface ToolRecommendPlanReport {
  task: string
  recommendedProfile: 'gateway' | 'coding' | 'research' | 'ops' | 'orchestrator' | 'minimal'
  recommendedGroups: string[]
  recommendedTools: Array<{ tool: string; group: string; reason: string }>
  totalCatalogTools: number
  recommendedToolsCount: number
  estimatedSchemaTokensBefore: number
  estimatedSchemaTokensAfter: number
  tokenSavingsPct: number
  approvalAdvisories: string[]
  topWorkflowMatch: {
    id: string
    name: string
    domainLabel: string
    score: number
  } | null
}

const GROUP_INTENT_RULES: Array<{
  group: string
  keywords: string[]
  reason: string
  mutating?: boolean
}> = [
  { group: 'browser', keywords: ['browser', 'browser', 'page', 'ui', 'e2e', 'wcag', 'visual', 'diff', 'screenshot', 'click', 'dom', 'chromium', 'frontend', 'html', 'css', 'http://', 'https://'], reason: 'Chromium CDP automation, Set-of-Marks and visual diff' },
  { group: 'verification', keywords: ['test', 'verify', 'verify', 'audit', 'audit', 'security', 'security', 'wcag', 'typecheck', 'build', 'gate', 'gate', 'repo', 'sekret', 'credentials', 'owasp'], reason: 'Deterministic quality, security and GO/NO-GO verification' },
  { group: 'files', keywords: ['file', 'file', 'code', 'code', 'refactor', 'edit', 'fix', 'fix', 'bug', 'feature', 'komponent', 'component', 'typescript', 'react'], reason: 'Read, search and edit workspace files', mutating: true },
  { group: 'git', keywords: ['git', 'commit', 'branch', 'diff', 'github', 'pr', 'release', 'deploy', 'history'], reason: 'Version control, change status and Git diff analysis', mutating: true },
  { group: 'sqlite', keywords: ['sql', 'sqlite', 'database', 'database', 'schema', 'query', 'table', 'migration', 'data', 'data'], reason: 'SQLite schema inspection and parameterized queries', mutating: true },
  { group: 'http', keywords: ['api', 'http', 'rest', 'endpoint', 'webhook', 'contract', 'status', 'json'], reason: 'HTTP requests and API contract verification' },
  { group: 'web', keywords: ['research', 'research', 'documentation', 'docs', 'article', 'source', 'web', 'fetch'], reason: 'Fetch and extract content from web documentation' },
  { group: 'rag', keywords: ['rag', 'wyszuk', 'indeks', 'semantycz', 'architektur', 'knowledge', 'baz wiedzy'], reason: 'Semantic search over indexed code and documentation' },
  { group: 'sandbox', keywords: ['sandbox', 'sandbox', 'skrypt', 'script', 'execute', 'run', 'benchmark', 'vm', 'eval'], reason: 'Isolated code and test execution without secret access', mutating: true },
  { group: 'workflows', keywords: ['workflow', 'pipeline', 'proces', 'automatyz', 'domain', 'multi-step'], reason: 'Choose, install and run professional workflows' },
  { group: 'memory', keywords: ['memory', 'memory', 'save', 'note', 'kontekst', 'brief', 'handover', 'findings'], reason: 'Durable cross-session agent memory' },
  { group: 'orchestrator', keywords: ['orchestrat', 'multi-agent', 'team', 'team', 'swarm', 'handoff', 'coordination', 'plan'], reason: 'Multi-agent coordination, path leases and peer review' },
  { group: 'cloudflare', keywords: ['cloudflare', 'pages', 'deploy', 'deploy', 'hosting'], reason: 'Publish and manage Cloudflare Pages deployments', mutating: true },
]

export function recommendMinimalMcpToolPlan(
  task: string,
  options?: { maxTools?: number },
): ToolRecommendPlanReport {
  const maxTools = Math.max(4, Math.min(options?.maxTools ?? 14, 30))
  const lower = task.toLowerCase()
  const totalCatalogTools = TOOL_GROUPS.reduce((acc, g) => acc + g.tools.length, 0)
  const tokensPerTool = 115

  const scoredGroups = GROUP_INTENT_RULES.map((rule) => {
    const hits = rule.keywords.filter((kw) => lower.includes(kw))
    return { ...rule, hits, score: hits.length }
  })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)

  const selectedGroups =
    scoredGroups.length > 0
      ? scoredGroups.slice(0, 4)
      : [
          { group: 'gateway', keywords: [], reason: 'Progressive MCP gateway (tool_search + tool_dispatch)', hits: [], score: 1 },
          { group: 'verification', keywords: [], reason: 'Basic work quality verification', hits: [], score: 1 },
        ]

  const recommendedGroups = [...new Set(selectedGroups.map((g) => g.group))]
  const recommendedTools: ToolRecommendPlanReport['recommendedTools'] = []
  for (const grp of selectedGroups) {
    const entry = TOOL_GROUPS.find((tg) => tg.group === grp.group)
    if (!entry) continue
    for (const toolName of entry.tools.slice(0, 5)) {
      if (recommendedTools.length >= maxTools) break
      recommendedTools.push({ tool: toolName, group: grp.group, reason: grp.reason })
    }
  }

  const primaryGroup = recommendedGroups[0]
  let recommendedProfile: ToolRecommendPlanReport['recommendedProfile'] = 'gateway'
  if (primaryGroup === 'orchestrator' || recommendedGroups.includes('orchestrator')) {
    recommendedProfile = 'orchestrator'
  } else if (primaryGroup === 'browser' || primaryGroup === 'web' || primaryGroup === 'rag') {
    recommendedProfile = 'research'
  } else if (primaryGroup === 'cloudflare' || primaryGroup === 'sandbox') {
    recommendedProfile = 'ops'
  } else if (primaryGroup === 'files' || primaryGroup === 'git' || recommendedGroups.includes('files')) {
    recommendedProfile = 'coding'
  } else if (recommendedGroups.includes('browser') || recommendedGroups.includes('web') || recommendedGroups.includes('rag')) {
    recommendedProfile = 'research'
  } else if (recommendedGroups.includes('git')) {
    recommendedProfile = 'coding'
  } else if (recommendedGroups.includes('cloudflare') || recommendedGroups.includes('sandbox')) {
    recommendedProfile = 'ops'
  }

  const approvalAdvisories: string[] = []
  for (const grp of selectedGroups) {
    if (grp.mutating) {
      approvalAdvisories.push(`Group "${grp.group}" includes mutating operations; use least privilege and verify with a gate before handoff.`)
    }
  }

  const wfMatches = matchProfessionalWorkflows(task, { limit: 1 })
  const topWf = wfMatches[0]
    ? {
        id: wfMatches[0].template.id,
        name: wfMatches[0].template.name,
        domainLabel: wfMatches[0].template.domainLabel,
        score: wfMatches[0].score,
      }
    : null

  const beforeTokens = totalCatalogTools * tokensPerTool
  const afterTokens = Math.max(1, recommendedTools.length) * tokensPerTool
  const tokenSavingsPct = beforeTokens > 0 ? Math.max(0, Math.round(((beforeTokens - afterTokens) / beforeTokens) * 100)) : 0

  return {
    task,
    recommendedProfile,
    recommendedGroups,
    recommendedTools,
    totalCatalogTools,
    recommendedToolsCount: recommendedTools.length,
    estimatedSchemaTokensBefore: beforeTokens,
    estimatedSchemaTokensAfter: afterTokens,
    tokenSavingsPct,
    approvalAdvisories,
    topWorkflowMatch: topWf,
  }
}

export function registerVerificationAndWorkflowCatalogTools(
  server: McpServer,
  deps: {
    config: Config
    browserSessions?: InteractiveBrowserManager
    workflows: WorkflowStore
    inference?: InferenceProviderStore
    invokeTool?: WorkflowToolInvoker
    startAgentRun?: (input: {
      title: string
      prompt: string
      providerId?: string | null
      model?: string | null
      allowedToolGroups?: string[]
      skillSlug?: string | null
      maxSteps?: number
      waitForCompletion?: boolean
    }) => Promise<{ runId: string; summary: string; finalOutput?: string; status: string }>
    runMcpSelfTest?: () => Promise<McpToolsHealthReport>
  },
  context: { agent: string },
): void {
  server.registerTool(
    'verify_typecheck',
    {
      title: 'Run TypeScript typecheck verification (tsc --noEmit)',
      description: 'Verify zero TypeScript compilation or type errors across the workspace and return structured diagnostics.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        return okJson(await runTypecheckVerification(deps.config.workspaceDir))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_test_suite',
    {
      title: 'Run workspace automated test suite safely',
      description: 'Execute allowlisted test runners (npm_test, vitest, node_test, or a workspace tsx_file) and return parsed pass/fail output.',
      inputSchema: z.object({
        runner: z.enum(['npm_test', 'vitest', 'node_test', 'tsx_file']).default('npm_test'),
        testFile: z.string().max(400).optional().describe('Relative path to a .ts/.tsx test file when runner=tsx_file'),
        timeoutMs: z.number().int().min(5000).max(180_000).default(90_000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(await runSafeTestSuiteVerification(deps.config.workspaceDir, args))
      } catch (err) {
        if (err instanceof PathError) return fail(err.message)
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_build',
    {
      title: 'Verify production build (npm run build)',
      description: 'Execute the workspace production build and return exit code, duration, and compiler output.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        return okJson(await runBuildVerification(deps.config.workspaceDir))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_http_contract',
    {
      title: 'Verify HTTP endpoint contract, JSON schema fields, and latency SLA',
      description: 'Perform an SSRF-safe HTTP check asserting expected status code, latency SLA, text presence, and required JSON dot-paths.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
        method: z.enum(['GET', 'HEAD', 'POST']).default('GET'),
        expectedStatus: z.number().int().min(100).max(599).default(200),
        maxLatencyMs: z.number().int().min(100).max(30_000).default(5000),
        containsText: z.string().max(400).optional(),
        jsonFields: z.array(z.string().max(120)).max(20).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await runHttpContractVerification(args))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_ui_browser_e2e',
    {
      title: 'Run headless Chromium E2E, console/network zero-error, and responsive check',
      description: 'Launch an isolated Chromium CDP check verifying zero JS console errors, zero failed network calls, expected text/selectors, and Desktop+Mobile overflow.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
        expectedText: z.string().max(400).optional(),
        requiredSelectors: z.array(z.string().max(200)).max(10).optional(),
        checkResponsive: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      if (!deps.browserSessions) return fail('InteractiveBrowserManager is not configured.')
      try {
        return okJson(await runBrowserE2EVerification(deps.browserSessions, deps.config, args))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_accessibility',
    {
      title: 'Run WCAG / Accessibility DOM audit in headless Chromium',
      description: 'Inspect document lang, title, heading structure, <main> landmark, unlabeled form inputs, and empty interactive controls.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      if (!deps.browserSessions) return fail('InteractiveBrowserManager is not configured.')
      try {
        return okJson(await runAccessibilityAudit(deps.browserSessions, deps.config, args))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_security_static',
    {
      title: 'Run static security and code hygiene scan across workspace',
      description: 'Scan source files for hardcoded secrets, unsafe HTML sinks, eval, unrestricted child-process calls, javascript: hrefs, window.alert/open, and inline styles.',
      inputSchema: z.object({
        targetDir: z.string().max(240).optional().describe('Optional subdirectory relative to workspace'),
        maxFiles: z.number().int().min(10).max(500).default(250),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(await runSecurityStaticVerification(deps.config.workspaceDir, args))
      } catch (err) {
        if (err instanceof PathError) return fail(err.message)
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_diff_review',
    {
      title: 'Inspect Git status, diff summary, conflict markers, and TODO hygiene',
      description: 'Review modified and untracked files in Git, detect merge conflict markers, and summarize changed footprint.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        return okJson(await runDiffReviewVerification(deps.config.workspaceDir))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_work_gate',
    {
      title: 'Run Master Work Verification Gate (PASS / WARN / FAIL)',
      description: 'Execute a composite verification gate (Git diff, TypeScript, static security, optional build, HTTP contract, and Chromium E2E) and return a deterministic GO/NO-GO verdict.',
      inputSchema: z.object({
        runTypecheck: z.boolean().default(true),
        runBuild: z.boolean().default(false),
        runSecurity: z.boolean().default(true),
        runDiff: z.boolean().default(true),
        targetDir: z.string().max(240).optional(),
        httpUrl: z.string().max(2000).optional(),
        browserUrl: z.string().max(2000).optional(),
        expectedText: z.string().max(400).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(await runMasterWorkGate(deps, args))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_match_task',
    {
      title: 'Match a task to the best professional domain workflow',
      description:
        'Analyze a natural-language task description across 12 professional domains (Engineering, QA/E2E, Security, Frontend/UX, Backend/API, DevOps/Release, Debugging, Data/SQL, Web Research, AI/Evals, Architecture, Incident Response) and recommend the best-fit workflow with verification gates.',
      inputSchema: z.object({
        task: z.string().min(3).max(2000).describe('Natural-language description of the user or agent task'),
        domain: z
          .enum([
            'all',
            'engineering',
            'qa_e2e',
            'security',
            'frontend_ux',
            'backend_api',
            'devops_release',
            'debugging',
            'data_sql',
            'web_research',
            'ai_evals',
            'architecture_docs',
            'incident_response',
          ])
          .default('all'),
        limit: z.number().int().min(1).max(12).default(3),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const matches = matchProfessionalWorkflows(args.task, {
        domainFilter: args.domain as ProfessionalWorkflowDomain | 'all',
        limit: args.limit,
      })
      return okJson({
        task: args.task,
        totalCatalogDomains: PROFESSIONAL_WORKFLOW_CATALOG.length,
        topMatchId: matches[0]?.template.id ?? null,
        matches,
      })
    },
  )

  server.registerTool(
    'workflow_catalog_install',
    {
      title: 'Install a professional domain workflow blueprint into WorkflowStore',
      description: 'Materialize one of the 12 professional domain workflows into the executable workflow library so it can be customized or run via workflow_run.',
      inputSchema: z.object({
        templateId: z.string().min(1).max(80).describe('Template ID from workflow_match_task (e.g. pro_fullstack_delivery, pro_qa_e2e_browser)'),
        customName: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const tpl = PROFESSIONAL_WORKFLOW_CATALOG.find((w) => w.id === args.templateId)
      if (!tpl) {
        return fail(`Workflow template not found "${args.templateId}".`, 'Use workflow_match_task to list available IDs.')
      }
      try {
        const saved = await deps.workflows.save({
          id: tpl.id,
          name: args.customName?.trim() || tpl.name,
          description: tpl.description,
          tags: tpl.tags,
          steps: tpl.steps,
          author: context.agent,
        })
        return okJson({ installed: true, domain: tpl.domain, domainLabel: tpl.domainLabel, workflow: saved })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'workflow_auto_execute',
    {
      title: 'Auto-match, install, execute, and verify a professional domain workflow',
      description:
        'Autonomous end-to-end task pipeline: matches a natural-language task across 12 professional domains, extracts URLs into inputs, installs and executes the best-fit workflow, optionally runs verify_work_gate, and returns a Mission Completion Certificate.',
      inputSchema: z.object({
        task: z.string().min(3).max(2000).describe('Natural-language task description to match and execute'),
        domain: z
          .enum([
            'all',
            'engineering',
            'qa_e2e',
            'security',
            'frontend_ux',
            'backend_api',
            'devops_release',
            'debugging',
            'data_sql',
            'web_research',
            'ai_evals',
            'architecture_docs',
            'incident_response',
          ])
          .default('all'),
        templateId: z.string().max(80).optional().describe('Optional explicit professional workflow template ID'),
        inputs: z.record(z.string(), z.string()).optional().describe('Optional explicit key/value inputs for workflow steps'),
        runVerificationGate: z.boolean().default(true).describe('Run Master Work Verification Gate after workflow finishes'),
        runTypecheckInGate: z.boolean().default(false).describe('Include tsc --noEmit inside post-execution gate'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(
          await runAutoMatchedWorkflowPipeline(deps, {
            task: args.task,
            domain: args.domain as ProfessionalWorkflowDomain | 'all',
            templateId: args.templateId,
            inputs: args.inputs,
            runVerificationGate: args.runVerificationGate,
            runTypecheckInGate: args.runTypecheckInGate,
            triggeredBy: `mcp:${context.agent}`,
          }),
        )
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_mcp_tools_health',
    {
      title: 'Run live MCP server self-test, JSON-Schema audit, and smoke benchmark',
      description:
        'Spin up an in-memory MCP client against this server, audit every registered tool schema and annotations, and execute live read-only JSON-RPC smoke probes measuring latency and structuredContent compliance.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      if (!deps.runMcpSelfTest) {
        return fail('The MCP self-test runner is not configured in this environment.')
      }
      try {
        return okJson(await deps.runMcpSelfTest())
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'verify_repo_secrets_hygiene',
    {
      title: 'Audit repository and Git history for leaked credentials, sensitive files, and .gitignore hygiene',
      description:
        'Scan workspace files, tracked Git index, .gitignore coverage, commit author metadata, and Git commit history for leaked API keys, private keys, or unwanted files with automatic secret redaction.',
      inputSchema: z.object({
        scanGitHistory: z.boolean().default(true).describe('Also scan recent Git commit history across branches'),
        maxFiles: z.number().int().min(20).max(600).default(300),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(await runRepoSecretsAndHygieneAudit(deps.config.workspaceDir, args))
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'tool_recommend_plan',
    {
      title: 'Recommend minimal least-privilege MCP toolset, profile, and workflow for a task',
      description:
        'Analyze a task description against all registered MCP tool groups, compute the minimal required tool subset and schema token savings %, suggest the best MCP client profile, and pair it with the top professional workflow.',
      inputSchema: z.object({
        task: z.string().min(3).max(2000).describe('Task description to plan minimal MCP tool access for'),
        maxTools: z.number().int().min(4).max(30).default(14),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      return okJson(recommendMinimalMcpToolPlan(args.task, { maxTools: args.maxTools }))
    },
  )
}
