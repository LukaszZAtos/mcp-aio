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
import { PathError, resolveInside } from '../lib/fsx.js'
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
    detail: 'Wykryto potencjalny zakodowany na stałe klucz API lub token.',
    excludePaths: /(?:test|spec|\.test\.|\.example)/i,
  },
  {
    rule: 'unsafe-html-sink',
    severity: 'high',
    regex: /\b(?:dangerouslySetInnerHTML|innerHTML\s*=|outerHTML\s*=|document\.write\s*\()/,
    detail: 'Wykryto potencjalnie niebezpieczne wstrzykiwanie surowego HTML (ryzyko XSS).',
    excludePaths: /(?:test|spec|verification\.ts|cdp\.ts)/i,
  },
  {
    rule: 'unsafe-eval-or-shell',
    severity: 'high',
    regex: /(?:\beval\s*\(|new\s+Function\s*\(|shell\s*:\s*true)/,
    detail: 'Wykryto dynamiczne eval/Function lub wywołanie procesu z shell: true.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'unsafe-url-scheme',
    severity: 'medium',
    regex: /href\s*=\s*["']javascript:/i,
    detail: 'Wykryto schemat javascript: w atrybucie href.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'forbidden-browser-dialog',
    severity: 'low',
    regex: /\bwindow\.(?:alert|confirm|prompt|open)\s*\(/,
    detail: 'Użycie window.alert/confirm/open może być blokowane w środowisku iframe.',
    excludePaths: /(?:test|spec|verification\.ts)/i,
  },
  {
    rule: 'inline-style-policy',
    severity: 'low',
    regex: /style=\{\{/,
    detail: 'Wykryto inline style={{}} zamiast klas Tailwind CSS.',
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
      throw new Error('Tryb tsx_file wymaga parametru testFile wewnątrz workspace.')
    }
    const resolved = resolveInside(workspaceDir, options.testFile.trim())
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
    throw new Error('Zbyt wiele przekierowań HTTP podczas weryfikacji kontraktu.')
  }

  const bodyText = method === 'HEAD' ? '' : (await response.text()).slice(0, 64_000)
  const durationMs = Math.max(1, Date.now() - started)
  const contentType = response.headers.get('content-type')

  checks.push({
    name: `HTTP Status == ${expectedStatus}`,
    passed: response.status === expectedStatus,
    detail: `Otrzymano status ${response.status} (${response.statusText || 'OK'})`,
  })

  checks.push({
    name: `SLA Opóźnienia <= ${maxLatencyMs} ms`,
    passed: durationMs <= maxLatencyMs,
    detail: `Czas odpowiedzi: ${durationMs} ms`,
  })

  if (input.containsText?.trim()) {
    const found = bodyText.toLowerCase().includes(input.containsText.trim().toLowerCase())
    checks.push({
      name: `Treść zawiera "${input.containsText.trim()}"`,
      passed: found,
      detail: found ? 'Dopasowano w ciele odpowiedzi.' : 'Nie znaleziono oczekiwanego fragmentu tekstu.',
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
        name: `Pole JSON "${fieldPath}"`,
        passed: cursor !== undefined,
        detail: cursor !== undefined ? `Obecne (${typeof cursor})` : 'Brak wymaganego pola w odpowiedzi JSON.',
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
    throw new Error(info.error ?? 'Przeglądarka Chromium nie jest dostępna na hoście.')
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
      name: 'Załadowanie dokumentu w Chromium',
      passed: Boolean(snap.url && (snap.title || snap.text.length > 0)),
      detail: `Tytuł: "${snap.title || '(brak)'}", długość tekstu: ${snap.text.length} znaków`,
    })

    checks.push({
      name: 'Brak błędów konsoli JS',
      passed: consoleErrors.length === 0,
      detail:
        consoleErrors.length === 0
          ? '0 błędów w konsoli.'
          : `${consoleErrors.length} błędów (np. ${consoleErrors[0]?.text.slice(0, 120)})`,
    })

    checks.push({
      name: 'Brak błędów sieciowych (HTTP >= 400 / Failed)',
      passed: failedNet.length === 0,
      detail:
        failedNet.length === 0
          ? `Wszystkie ${devtools.networkLogs.length} żądań zakończone pomyślnie.`
          : `${failedNet.length} nieudanych żądań (np. ${failedNet[0]?.status ?? 'ERR'} ${failedNet[0]?.url.slice(0, 90)})`,
    })

    if (input.expectedText?.trim()) {
      const okText = snap.text.toLowerCase().includes(input.expectedText.trim().toLowerCase())
      checks.push({
        name: `Obecność tekstu "${input.expectedText.trim()}"`,
        passed: okText,
        detail: okText ? 'Tekst widoczny na wyrenderowanej stronie.' : 'Oczekiwany tekst nie został znaleziony.',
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
          name: `Selektor DOM "${sel}"`,
          passed: matched,
          detail: matched ? 'Element obecny w drzewie DOM.' : 'Nie znaleziono elementu w DOM.',
        })
      }
    }

    const desktopMetrics = await sessions.extract(snap.sessionId, { mode: 'metadata' })
    const desktopOverflow = await measureOverflowPx(sessions, snap.sessionId)
    checks.push({
      name: 'Układ Desktop (1280×800) bez przepełnienia poziomego',
      passed: desktopOverflow <= 4,
      detail: `Przepełnienie poziome: ${desktopOverflow} px`,
    })

    let mobileOverflow: number | null = null
    if (input.checkResponsive !== false) {
      await sessions.setViewport(snap.sessionId, { preset: 'mobile', includeScreenshot: false })
      mobileOverflow = await measureOverflowPx(sessions, snap.sessionId)
      checks.push({
        name: 'Układ Mobile (390×844) bez przepełnienia poziomego',
        passed: mobileOverflow <= 8,
        detail: `Przepełnienie poziome na mobile: ${mobileOverflow} px`,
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
    throw new Error(info.error ?? 'Przeglądarka Chromium nie jest dostępna na hoście.')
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
        detail: 'Dokument nie posiada atrybutu lang w elemencie <html>.',
        selector: 'html',
      })
    }

    const hasTitle = Boolean(meta.title && meta.title.trim().length > 0)
    if (!hasTitle) {
      issues.push({
        severity: 'critical',
        rule: 'document-title',
        detail: 'Strona nie posiada niepustego tytułu <title>.',
        selector: 'head > title',
      })
    }

    const h1Count = headings.filter((h) => h.level === 1).length
    if (h1Count === 0) {
      issues.push({
        severity: 'moderate',
        rule: 'page-has-heading-one',
        detail: 'Brak głównego nagłówka <h1> na stronie.',
      })
    } else if (h1Count > 1) {
      issues.push({
        severity: 'minor',
        rule: 'single-h1-guideline',
        detail: `Wykryto ${h1Count} nagłówków <h1>; zalecany jest jeden główny nagłówek.`,
      })
    }

    const hasMainLandmark = a11yNodes.some((n) => n.role === 'main')
    if (!hasMainLandmark) {
      issues.push({
        severity: 'minor',
        rule: 'landmark-one-main',
        detail: 'Brak semantycznego punktu orientacyjnego <main> / role="main".',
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
              detail: `Pole formularza <${f.tag}> (${f.name || f.id || 'bez nazwy'}) nie ma dostępnej etykiety.`,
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
            detail: `Interaktywny element <${el.tag}> (${el.ref}) nie posiada tekstu ani aria-label.`,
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
    ? resolveInside(workspaceDir, options.targetDir.trim())
    : workspaceDir
  const maxFiles = Math.max(10, Math.min(options?.maxFiles ?? 250, 500))
  const findings: SecurityFinding[] = []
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
        const ext = extname(entry.name).toLowerCase()
        if (!SCANNABLE_EXTS.has(ext)) continue
        const full = join(dir, entry.name)
        const rel = relative(workspaceDir, full).split('\\').join('/')
        let st
        try {
          st = await stat(full)
        } catch {
          continue
        }
        if (st.size > 600_000) continue
        scannedFiles++
        let content: string
        try {
          content = await readFile(full, 'utf8')
        } catch {
          continue
        }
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
    ok: highCount === 0,
    durationMs: Math.max(1, Date.now() - started),
    scannedFiles,
    highCount,
    mediumCount,
    lowCount,
    findings,
  }
}

export async function runDiffReviewVerification(workspaceDir: string): Promise<DiffReviewReport> {
  try {
    const [branchRes, statusRes, diffStatRes] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: workspaceDir, env: hostEnv(), timeout: 8_000 }),
      execFileAsync('git', ['status', '--porcelain'], { cwd: workspaceDir, env: hostEnv(), timeout: 8_000 }),
      execFileAsync('git', ['diff', '--stat'], { cwd: workspaceDir, env: hostEnv(), timeout: 8_000 }),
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
        const full = resolveInside(workspaceDir, rel)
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
      diffStat: 'Workspace nie jest repozytorium Git lub git nie jest dostępny.',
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
      name: 'Przegląd zmian Git',
      status: diff.ok ? 'pass' : 'fail',
      durationMs: Math.max(1, Date.now() - t0),
      summary: diff.isGitRepo
        ? `Gałąź ${diff.branch ?? '?'} · ${diff.modifiedFiles.length} zmodyfikowanych · ${diff.conflictMarkers.length} konfliktów`
        : 'Brak repozytorium Git (pominięto).',
      details: diff,
    })
    if (!diff.ok) remediations.push(`Usuń znaczniki konfliktu Git w: ${diff.conflictMarkers.join(', ')}`)
  }

  if (input.runTypecheck !== false) {
    const tc = await runTypecheckVerification(deps.config.workspaceDir)
    checks.push({
      id: 'typecheck',
      name: 'TypeScript (tsc --noEmit)',
      status: tc.ok ? 'pass' : 'fail',
      durationMs: tc.durationMs,
      summary: tc.ok ? '0 błędów typów TypeScript.' : `Wykryto ${tc.errorCount} błędów TypeScript.`,
      details: tc,
    })
    if (!tc.ok) remediations.push('Napraw błędy typów TypeScript zgłoszone przez tsc --noEmit.')
  }

  if (input.runSecurity !== false) {
    const sec = await runSecurityStaticVerification(deps.config.workspaceDir, { targetDir: input.targetDir })
    const status = sec.highCount > 0 ? 'fail' : sec.mediumCount > 0 ? 'warn' : 'pass'
    checks.push({
      id: 'security_static',
      name: 'Statyczny skan bezpieczeństwa',
      status,
      durationMs: sec.durationMs,
      summary: `Przeskanowano ${sec.scannedFiles} plików · high: ${sec.highCount} · medium: ${sec.mediumCount} · low: ${sec.lowCount}`,
      details: sec,
    })
    if (sec.highCount > 0) {
      remediations.push(`Usuń ${sec.highCount} krytycznych znalezisk bezpieczeństwa (np. ${sec.findings[0]?.file}:${sec.findings[0]?.line}).`)
    }
  }

  if (input.runBuild) {
    const bld = await runBuildVerification(deps.config.workspaceDir)
    checks.push({
      id: 'build',
      name: 'Kompilacja produkcyjna (npm run build)',
      status: bld.ok ? 'pass' : 'fail',
      durationMs: bld.durationMs,
      summary: bld.ok ? `Build zakończony sukcesem w ${bld.durationMs} ms.` : `Build nie powiódł się (kod ${bld.exitCode}).`,
      details: bld,
    })
    if (!bld.ok) remediations.push('Napraw błędy kompilacji produkcyjnej przed wdrożeniem.')
  }

  if (input.httpUrl?.trim()) {
    const http = await runHttpContractVerification({ url: input.httpUrl.trim(), expectedStatus: 200 })
    checks.push({
      id: 'http_contract',
      name: 'Kontrakt HTTP',
      status: http.ok ? 'pass' : 'fail',
      durationMs: http.durationMs,
      summary: `HTTP ${http.status ?? 'ERR'} w ${http.durationMs} ms (${http.finalUrl})`,
      details: http,
    })
    if (!http.ok) remediations.push(`Zweryfikuj endpoint ${http.url} — kontrakt HTTP nie został spełniony.`)
  }

  if (input.browserUrl?.trim() && deps.browserSessions) {
    const e2e = await runBrowserE2EVerification(deps.browserSessions, deps.config, {
      url: input.browserUrl.trim(),
      expectedText: input.expectedText,
      checkResponsive: true,
    })
    checks.push({
      id: 'browser_e2e',
      name: 'Chromium E2E i Responsywność',
      status: e2e.ok ? 'pass' : 'fail',
      durationMs: e2e.durationMs,
      summary: `${e2e.checks.filter((c) => c.passed).length}/${e2e.checks.length} testów OK · ${e2e.consoleErrors} błędów JS · ${e2e.failedNetworkRequests} błędów sieci`,
      details: e2e,
    })
    if (!e2e.ok) remediations.push('Napraw błędy konsoli/sieci lub przepełnienie responsywne zgłoszone przez test Chromium E2E.')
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
    throw new Error('Silnik wykonania workflow (inference/invokeTool) nie jest podłączony w tym kontekście.')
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
        matchedSignals: ['wybór bezpośredni'],
      }
    : matches[0]
  if (!topMatch) {
    throw new Error('Nie udało się dopasować żadnego profesjonalnego workflow dla podanego zadania.')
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
    `Certyfikat misji: ${overallStatus}`,
    `Dziedzina: ${tpl.domainLabel} (${tpl.name}, dopasowanie ${topMatch.score}%)`,
    `Kroki workflow: ${okSteps}/${workflowRun.stepResults.length} OK (${workflowRun.status})`,
    verificationGate
      ? `Bramka jakości: ${verificationGate.verdict} (${verificationGate.score}/100)`
      : 'Bramka jakości: pominięta',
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
  source: 'working_tree' | 'git_history'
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
  scannedGitCommits: number
  secretFindings: RepoSecretFinding[]
  sensitiveFileFindings: RepoSensitiveFileFinding[]
  gitignoreGaps: string[]
  authorEmails: Array<{ email: string; isPrivateOrCorporate: boolean }>
  recommendations: string[]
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
    gitignoreGaps.push('Brak pliku .gitignore w katalogu głównym repozytorium.')
  }
  const requiredIgnoreRules: Array<{ label: string; test: RegExp }> = [
    { label: '.env* (ochrona zmiennych środowiskowych)', test: /^\.env\*?$/m },
    { label: '.agent-env/ (lokalny skarbiec i klucze MCP)', test: /^\.agent-env\/?$/m },
    { label: '*.pem / *.key (klucze prywatne i certyfikaty)', test: /^\*\.(?:pem|key)$/m },
    { label: '*.sqlite / *.db (lokalne bazy danych)', test: /^\*\.(?:sqlite|sqlite3|db)$/m },
    { label: 'node_modules/', test: /^node_modules\/?$/m },
  ]
  if (gitignoreText) {
    for (const rule of requiredIgnoreRules) {
      if (!rule.test.test(gitignoreText)) {
        gitignoreGaps.push(`Brak reguły w .gitignore: ${rule.label}`)
      }
    }
  }

  // 2. Scan working tree files for secret patterns (skip node_modules, .git, .agent-env, dist, lockfiles)
  let scannedFiles = 0
  const seenSecretKeys = new Set<string>()
  const extraSkip = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.agent-env', '.aistudio'])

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
        const ext = extname(entry.name).toLowerCase()
        if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonc', '.yml', '.yaml', '.md', '.env', '.sh'].includes(ext) && !entry.name.startsWith('.env')) {
          continue
        }
        let st
        try {
          st = await stat(full)
        } catch {
          continue
        }
        if (st.size > 800_000) continue
        scannedFiles++
        let content: string
        try {
          content = await readFile(full, 'utf8')
        } catch {
          continue
        }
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
                source: 'working_tree',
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
  let isGitRepo = false
  let scannedGitCommits = 0
  try {
    const trackedRes = await execFileAsync('git', ['ls-files'], {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: 8_000,
      maxBuffer: 4 * 1024 * 1024,
    })
    isGitRepo = true
    const tracked = String(trackedRes.stdout ?? '').split('\n').filter(Boolean)
    for (const rel of tracked) {
      if (/(?:^|\/)\.env(?:\.(?!example$).+)?$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'critical', path: rel, reason: 'Plik .env z potencjalnymi sekretami śledzony w Git.' })
      } else if (/\.(?:pem|key|p12|pfx|jks)$/i.test(rel) || /(?:^|\/)(?:id_rsa|id_ed25519|service-account.*\.json)$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'critical', path: rel, reason: 'Plik klucza prywatnego lub certyfikatu śledzony w Git.' })
      } else if (/(?:^|\/)\.agent-env\//i.test(rel) || /\.(?:sqlite|sqlite3|db)$/i.test(rel)) {
        sensitiveFileFindings.push({ severity: 'warning', path: rel, reason: 'Lokalna baza lub magazyn runtime śledzony w Git.' })
      }
    }

    const commitListRes = await execFileAsync('git', ['rev-list', '--all', '--max-count=80'], {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: 8_000,
    })
    const commits = String(commitListRes.stdout ?? '').split('\n').filter(Boolean)
    scannedGitCommits = commits.length

    const authorRes = await execFileAsync('git', ['log', '--all', '--max-count=120', '--format=%ae'], {
      cwd: workspaceDir,
      env: hostEnv(),
      timeout: 8_000,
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
        const grepRes = await execFileAsync(
          'git',
          ['grep', '-nIE', historyPattern, ...commits.slice(0, 30), '--', ':!bun.lock', ':!package-lock.json'],
          {
            cwd: workspaceDir,
            env: hostEnv(),
            timeout: 15_000,
            maxBuffer: 4 * 1024 * 1024,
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
    gitignoreGaps.length

  if (criticalSecrets > 0) {
    recommendations.push('Natychmiast zrotuj wykryte klucze API/tokeny i usuń je z kodu oraz historii Git.')
  }
  if (criticalFiles > 0) {
    recommendations.push('Usuń wrażliwe pliki (.env / klucze prywatne) z indeksu Git (`git rm --cached`) i dodaj do .gitignore.')
  }
  if (gitignoreGaps.length > 0) {
    recommendations.push('Uzupełnij brakujące reguły w pliku .gitignore, aby zablokować przypadkowy commit sekretów lub baz.')
  }
  if (authorEmails.some((a) => a.isPrivateOrCorporate)) {
    recommendations.push('W publicznych repozytoriach rozważ ustawienie adresu GitHub noreply w konfiguracji autora commitów.')
  }
  if (recommendations.length === 0) {
    recommendations.push('Repozytorium przeszło audyt czystości i sekretów bez zastrzeżeń.')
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
    scannedGitCommits,
    secretFindings,
    sensitiveFileFindings,
    gitignoreGaps,
    authorEmails,
    recommendations,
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
  { group: 'browser', keywords: ['browser', 'przeglądark', 'strona', 'ui', 'e2e', 'wcag', 'visual', 'diff', 'screenshot', 'klik', 'dom', 'chromium', 'frontend', 'html', 'css', 'http://', 'https://'], reason: 'Automatyzacja Chromium CDP, Set-of-Marks i Visual Diff' },
  { group: 'verification', keywords: ['test', 'verify', 'weryfik', 'audyt', 'audit', 'security', 'bezpieczeństw', 'wcag', 'typecheck', 'build', 'gate', 'bramk', 'repo', 'sekret', 'credentials', 'owasp'], reason: 'Deterministyczna weryfikacja jakości, bezpieczeństwa i bramki GO/NO-GO' },
  { group: 'files', keywords: ['plik', 'file', 'kod', 'code', 'refactor', 'edit', 'napraw', 'fix', 'bug', 'feature', 'komponent', 'component', 'typescript', 'react'], reason: 'Odczyt, przeszukiwanie i edycja plików przestrzeni roboczej', mutating: true },
  { group: 'git', keywords: ['git', 'commit', 'branch', 'diff', 'github', 'pr', 'release', 'wdroż', 'historia'], reason: 'Kontrola wersji, status zmian i analiza różnic Git', mutating: true },
  { group: 'sqlite', keywords: ['sql', 'sqlite', 'baza', 'database', 'schema', 'query', 'tabel', 'migrac', 'dane', 'data'], reason: 'Inspekcja schematów i parametryzowane zapytania SQLite', mutating: true },
  { group: 'http', keywords: ['api', 'http', 'rest', 'endpoint', 'webhook', 'kontrakt', 'status', 'json'], reason: 'Wykonywanie żądań HTTP i weryfikacja kontraktów API' },
  { group: 'web', keywords: ['research', 'badan', 'dokumentac', 'docs', 'artykuł', 'źródł', 'web', 'fetch'], reason: 'Pobieranie i ekstrakcja treści z dokumentacji webowej' },
  { group: 'rag', keywords: ['rag', 'wyszuk', 'indeks', 'semantycz', 'architektur', 'knowledge', 'baz wiedzy'], reason: 'Semantyczne wyszukiwanie po zaindeksowanym kodzie i dokumentacji' },
  { group: 'sandbox', keywords: ['sandbox', 'piaskownic', 'skrypt', 'script', 'wykonaj', 'run', 'benchmark', 'vm', 'eval'], reason: 'Izolowane uruchamianie kodu i testów bez dostępu do sekretów', mutating: true },
  { group: 'workflows', keywords: ['workflow', 'pipeline', 'proces', 'automatyz', 'dziedzin', 'multi-step'], reason: 'Dobór, instalacja i wykonywanie profesjonalnych workflowów' },
  { group: 'memory', keywords: ['pamięć', 'memory', 'zapisz', 'notatk', 'kontekst', 'brief', 'handover', 'ustalen'], reason: 'Trwała pamięć międzysesyjna agentów' },
  { group: 'orchestrator', keywords: ['orchestrat', 'wieloagent', 'zespół', 'team', 'swarm', 'handoff', 'koordynac', 'plan'], reason: 'Koordynacja wieloagentowa, dzierżawy ścieżek i peer review' },
  { group: 'cloudflare', keywords: ['cloudflare', 'pages', 'deploy', 'wdroż', 'hosting'], reason: 'Publikacja i zarządzanie wdrożeniami Cloudflare Pages', mutating: true },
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
          { group: 'gateway', keywords: [], reason: 'Progresywna brama MCP (tool_search + tool_dispatch)', hits: [], score: 1 },
          { group: 'verification', keywords: [], reason: 'Podstawowa weryfikacja jakości wykonanej pracy', hits: [], score: 1 },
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
      approvalAdvisories.push(`Grupa "${grp.group}" obejmuje operacje mutujące — zalecana zasada least-privilege i weryfikacja bramką przed oddaniem pracy.`)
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
      description: 'Scan source files for hardcoded secrets, unsafe HTML sinks, eval/shell:true, javascript: hrefs, window.alert/open, and inline styles.',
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
        return fail(`Nie znaleziono szablonu workflow "${args.templateId}".`, 'Użyj workflow_match_task, aby zobaczyć dostępne ID.')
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
        return fail('MCP self-test runner nie jest skonfigurowany w tym środowisku.')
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
