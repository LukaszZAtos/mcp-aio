import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { resolveInsideReal, toPosix } from './fsx.js'

export interface SecretRule {
  id: string
  kind: string
  severity: 'high' | 'medium'
  regex: RegExp
  detail: string
}

/**
 * R464 / T189: one local secret rule set shared by `secret_scan` and the
 * extended QA tools (`verify_repo_secrets_hygiene`, `verify_security_static`).
 * The patterns match common high-confidence credential formats only; they are
 * a static hint, not a complete secret scanner.
 */
export const SECRET_RULES: SecretRule[] = [
  {
    id: 'google-api-key',
    kind: 'Google API Key',
    severity: 'high',
    regex: /\bAIza[0-9A-Za-z_-]{30,}\b/,
    detail: 'Potential Google API key found.',
  },
  {
    id: 'anthropic-api-key',
    kind: 'Anthropic API Key',
    severity: 'high',
    regex: /\bsk-ant-[A-Za-z0-9_-]{15,}\b/,
    detail: 'Potential Anthropic API key found.',
  },
  {
    id: 'openai-api-key',
    kind: 'OpenAI / Provider Secret Key',
    severity: 'high',
    regex: /\bsk-(?!ant-)[A-Za-z0-9_-]{20,}\b/,
    detail: 'Potential OpenAI or compatible provider API key found.',
  },
  {
    id: 'github-token',
    kind: 'GitHub Personal Access Token',
    severity: 'high',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{25,})\b/,
    detail: 'Potential GitHub token found.',
  },
  {
    id: 'aws-access-key',
    kind: 'AWS Access Key ID',
    severity: 'high',
    regex: /\bAKIA[0-9A-Z]{16}\b/,
    detail: 'Potential AWS access key ID found.',
  },
  {
    id: 'slack-token',
    kind: 'Slack Token',
    severity: 'high',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{15,}\b/,
    detail: 'Potential Slack token found.',
  },
  {
    id: 'private-key',
    kind: 'Private Key PEM Block',
    severity: 'high',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
    detail: 'Private key PEM block found.',
  },
  {
    id: 'database-uri',
    kind: 'Database URI with Password',
    severity: 'medium',
    regex: /\b(?:postgres(?:ql)?|mongodb(?:\+srv)?|mysql):\/\/[^/\s:@]+:[^/\s@]+@[^\s"'<>]+/,
    detail: 'Database connection URI with an embedded password found.',
  },
  {
    id: 'mcp-aio-token',
    kind: 'MCP-AIO Bearer Token',
    severity: 'high',
    regex: /\baenv_[0-9a-f]{24,}\b/,
    detail: 'Potential MCP-AIO bearer token found.',
  },
]

export const SECRET_GIT_GREP_REGEX =
  '(AIza[0-9A-Za-z_-]{30,}|sk-ant-[A-Za-z0-9_-]{15,}|sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{25,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{15,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(postgres|postgresql|mongodb|mysql)(\\+srv)?://[^ ]+@[^ ]+|aenv_[0-9a-f]{24,}|glpat-[A-Za-z0-9_-]{20,}|(sk|rk)_live_[0-9A-Za-z]{20,}|SG\\.[A-Za-z0-9_-]{20,}\\.[A-Za-z0-9_-]{30,}|npm_[A-Za-z0-9]{30,}|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{30,}|hf_[A-Za-z0-9]{30,}|https://(ptb\\.|canary\\.)?discord(app)?\\.com/api/webhooks/[0-9]{17,20}/[A-Za-z0-9_-]{40,}|(rediss?|amqps?)://[^ ]+@[^ ]+)'

/** Additional high-confidence rules kept outside the R464-pinned `SECRET_RULES` list. */
export const EXTENDED_SECRET_RULES: SecretRule[] = [
  {
    id: 'gitlab-pat',
    kind: 'GitLab Personal Access Token',
    severity: 'high',
    regex: /\bglpat-[A-Za-z0-9_-]{20,}\b/,
    detail: 'Potential GitLab personal access token found.',
  },
  {
    id: 'stripe-secret-key',
    kind: 'Stripe Live Secret Key',
    severity: 'high',
    regex: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/,
    detail: 'Potential Stripe live secret or restricted key found.',
  },
  {
    id: 'sendgrid-api-key',
    kind: 'SendGrid API Key',
    severity: 'high',
    regex: /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{30,}\b/,
    detail: 'Potential SendGrid API key found.',
  },
  {
    id: 'npm-token',
    kind: 'npm Access Token',
    severity: 'high',
    regex: /\bnpm_[A-Za-z0-9]{30,}\b/,
    detail: 'Potential npm access token found.',
  },
  {
    id: 'pypi-token',
    kind: 'PyPI API Token',
    severity: 'high',
    regex: /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{30,}\b/,
    detail: 'Potential PyPI API token found.',
  },
  {
    id: 'huggingface-token',
    kind: 'Hugging Face Access Token',
    severity: 'high',
    regex: /\bhf_[A-Za-z0-9]{30,}\b/,
    detail: 'Potential Hugging Face access token found.',
  },
  {
    id: 'discord-webhook',
    kind: 'Discord Webhook URL',
    severity: 'high',
    regex: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9_-]{40,}/,
    detail: 'Potential Discord webhook URL with embedded token found.',
  },
  {
    id: 'cache-broker-uri',
    kind: 'Redis/AMQP URI with Password',
    severity: 'medium',
    regex: /\b(?:rediss?|amqps?):\/\/[^/\s:@]+:[^/\s@]+@[^\s"'<>]+/,
    detail: 'Redis or AMQP connection URI with an embedded password found.',
  },
]

export const ALL_SECRET_RULES: SecretRule[] = [...SECRET_RULES, ...EXTENDED_SECRET_RULES]

export const SECRET_SCAN_DEFAULT_MAX_FINDINGS = 50
export const SECRET_SCAN_MAX_FINDINGS = 200
export const SECRET_SCAN_MAX_TEXT_CHARS = 100_000
export const SECRET_SCAN_MAX_FILES = 500
export const SECRET_SCAN_MAX_FILE_BYTES = 512 * 1024
export const SECRET_SCAN_MAX_TOTAL_BYTES = 4 * 1024 * 1024
const MAX_LINE_CHARS = 20_000
const MAX_SKIPPED_FILES = 40

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'build',
  'coverage',
  '.next',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.tox',
  'target',
  '.agent-env',
])

export type SecretFindingSource = 'text' | 'workspace' | 'staged'

export interface SecretFinding {
  source: SecretFindingSource
  file: string | null
  line: number
  rule: string
  kind: string
  severity: 'high' | 'medium'
  redactedMatch: string
  likelyTestFixture: boolean
}

export interface SkippedSecretFile {
  path: string
  reason: string
}

export interface SecretScanCore {
  findings: SecretFinding[]
  scannedFiles: number
  scannedLines: number
  bytesScanned: number
  skippedFiles: SkippedSecretFile[]
  warnings: string[]
  truncated: boolean
}

export interface SecretMatchContext {
  source: SecretFindingSource
  file: string | null
  line: number
  lineText: string
}

export function maskSecretMatch(raw: string): string {
  const value = raw.trim()
  if (value.length <= 10) return '[REDACTED]'
  return `${value.slice(0, 6)}…[REDACTED]`
}

export function isLikelyTestFixture(path: string, lineText: string): boolean {
  const lowerPath = path.toLowerCase()
  const lowerLine = lineText.toLowerCase()
  if (
    lowerPath.includes('test') ||
    lowerPath.includes('spec') ||
    lowerPath.includes('smoke') ||
    lowerPath.includes('.example')
  ) {
    if (
      /(?:test|dummy|mock|fake|example|sample|placeholder|fixture|should-not-leak|not-leak|redact|999|777|123)/.test(
        lowerLine,
      )
    ) {
      return true
    }
  }
  return false
}

/**
 * Scan one line of text with the shared rules. The full matched value never
 * leaves this function; only the masked prefix is kept.
 */
export function matchSecretLine(lineText: string, context: Omit<SecretMatchContext, 'lineText'>): SecretFinding[] {
  const findings: SecretFinding[] = []
  const bounded = lineText.length > MAX_LINE_CHARS ? lineText.slice(0, MAX_LINE_CHARS) : lineText
  for (const rule of ALL_SECRET_RULES) {
    const match = rule.regex.exec(bounded)
    if (!match || match[0].length === 0) continue
    findings.push({
      source: context.source,
      file: context.file,
      line: context.line,
      rule: rule.id,
      kind: rule.kind,
      severity: rule.severity,
      redactedMatch: maskSecretMatch(match[0]),
      likelyTestFixture:
        context.file !== null ? isLikelyTestFixture(context.file, bounded) : false,
    })
  }
  return findings
}

function scanContent(
  content: string,
  source: SecretFindingSource,
  file: string | null,
  maxFindings: number,
  findings: SecretFinding[],
  startLine = 1,
): { linesScanned: number; truncated: boolean } {
  const lines = content.split(/\r?\n/)
  let linesScanned = 0
  for (let i = 0; i < lines.length; i += 1) {
    if (findings.length >= maxFindings) {
      return { linesScanned, truncated: true }
    }
    linesScanned += 1
    const matched = matchSecretLine(lines[i] ?? '', {
      source,
      file,
      line: startLine + i,
    })
    for (const finding of matched) {
      if (findings.length >= maxFindings) {
        return { linesScanned, truncated: true }
      }
      findings.push(finding)
    }
  }
  return { linesScanned, truncated: false }
}

export function scanSecretText(text: string, maxFindings: number): SecretScanCore {
  const findings: SecretFinding[] = []
  const { linesScanned, truncated } = scanContent(text, 'text', null, maxFindings, findings)
  return {
    findings,
    scannedFiles: 0,
    scannedLines: linesScanned,
    bytesScanned: Buffer.byteLength(text, 'utf8'),
    skippedFiles: [],
    warnings: truncated ? [`Stopped at maxFindings=${maxFindings}; more matches may exist.`] : [],
    truncated,
  }
}

function decodeDiffPath(raw: string): string | null {
  let value = raw.trim()
  if (value === '/dev/null' || value.length === 0) return null
  if (value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/\\(["\\])/g, '$1')
  }
  if (value.startsWith('b/')) value = value.slice(2)
  return toPosix(value)
}

/**
 * Scan only added lines in a unified Git diff (the staged change a commit would
 * introduce). Line numbers are the new-file lines from the hunk header.
 */
export function scanStagedDiffSecrets(diffText: string, maxFindings: number): SecretScanCore {
  const findings: SecretFinding[] = []
  const scannedFileSet = new Set<string>()
  let currentFile: string | null = null
  let newLine = 0
  let inHunk = false
  let scannedLines = 0
  let truncated = false
  let stopped = false

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith('diff --git ')) {
      currentFile = null
      inHunk = false
      newLine = 0
      continue
    }
    if (rawLine.startsWith('+++ ') && !inHunk) {
      currentFile = decodeDiffPath(rawLine.slice(4))
      continue
    }
    if (rawLine.startsWith('@@ ')) {
      const match = /@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine)
      if (match) {
        newLine = Number.parseInt(match[1]!, 10)
        inHunk = true
      }
      continue
    }
    if (!inHunk || currentFile === null || currentFile.length === 0) continue
    if (rawLine.startsWith('\\')) continue
    if (rawLine.startsWith('+')) {
      if (stopped) continue
      scannedFileSet.add(currentFile)
      scannedLines += 1
      const lineText = rawLine.slice(1)
      const matched = matchSecretLine(lineText, {
        source: 'staged',
        file: currentFile,
        line: newLine,
      })
      for (const finding of matched) {
        if (findings.length >= maxFindings) {
          truncated = true
          stopped = true
          break
        }
        findings.push(finding)
      }
      if (findings.length >= maxFindings) {
        truncated = true
        stopped = true
      }
      newLine += 1
      continue
    }
    if (rawLine.startsWith('-')) continue
    if (rawLine.startsWith(' ')) newLine += 1
  }

  return {
    findings,
    scannedFiles: scannedFileSet.size,
    scannedLines,
    bytesScanned: Buffer.byteLength(diffText, 'utf8'),
    skippedFiles: [],
    warnings: truncated ? [`Stopped at maxFindings=${maxFindings}; more matches may exist.`] : [],
    truncated,
  }
}

function looksBinary(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, 8192)
  for (let i = 0; i < limit; i += 1) {
    if (buffer[i] === 0) return true
  }
  return false
}

function addSkipped(skipped: SkippedSecretFile[], path: string, reason: string): void {
  if (skipped.length < MAX_SKIPPED_FILES) skipped.push({ path, reason })
}

/**
 * Scan a file or directory inside one allowed root. Every component under the
 * root is checked against symlink escapes; directory traversal skips symlink
 * entries, `.git`, `node_modules` and binary/large files, and caps files and
 * total bytes.
 */
export async function scanLocalSecrets(
  rootDir: string,
  targetPath: string,
  maxFindings: number,
): Promise<SecretScanCore & { targetKind: 'file' | 'directory'; targetRel: string }> {
  const rootReal = await resolveInsideReal(rootDir, '.')
  const target = await resolveInsideReal(rootDir, targetPath)
  const targetRel = toPosix(relative(rootReal, target)) || '.'
  const info = await stat(target)
  const findings: SecretFinding[] = []
  const skippedFiles: SkippedSecretFile[] = []
  const warnings: string[] = []
  let scannedFiles = 0
  let scannedLines = 0
  let bytesScanned = 0
  let truncated = false

  const scanOneFile = async (absolute: string, rel: string): Promise<void> => {
    if (truncated || findings.length >= maxFindings) {
      truncated = true
      return
    }
    if (scannedFiles >= SECRET_SCAN_MAX_FILES) {
      truncated = true
      if (!warnings.some((w) => w.includes(`max files ${SECRET_SCAN_MAX_FILES}`))) {
        warnings.push(`Stopped at max files ${SECRET_SCAN_MAX_FILES}; more files may exist.`)
      }
      return
    }
    let fileInfo
    try {
      fileInfo = await lstat(absolute)
    } catch {
      return
    }
    if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) return
    if (fileInfo.size > SECRET_SCAN_MAX_FILE_BYTES) {
      addSkipped(skippedFiles, rel, `larger than ${SECRET_SCAN_MAX_FILE_BYTES} bytes`)
      return
    }
    if (bytesScanned + fileInfo.size > SECRET_SCAN_MAX_TOTAL_BYTES) {
      truncated = true
      if (!warnings.some((w) => w.includes('byte budget'))) {
        warnings.push(`Stopped at ${SECRET_SCAN_MAX_TOTAL_BYTES} total bytes; more files may exist.`)
      }
      return
    }
    let buffer: Buffer
    try {
      buffer = await readFile(absolute)
    } catch {
      addSkipped(skippedFiles, rel, 'unreadable')
      return
    }
    if (looksBinary(buffer)) {
      addSkipped(skippedFiles, rel, 'binary')
      return
    }
    scannedFiles += 1
    bytesScanned += buffer.length
    const content = buffer.toString('utf8')
    const scanned = scanContent(content, 'workspace', rel, maxFindings, findings)
    scannedLines += scanned.linesScanned
    if (scanned.truncated) {
      truncated = true
      if (!warnings.some((w) => w.includes(`maxFindings=${maxFindings}`))) {
        warnings.push(`Stopped at maxFindings=${maxFindings}; more matches may exist.`)
      }
    }
  }

  if (info.isFile()) {
    await scanOneFile(target, targetRel)
  } else if (info.isDirectory()) {
    const walkDir = async (dirAbsolute: string): Promise<void> => {
      if (truncated || findings.length >= maxFindings) {
        truncated = true
        return
      }
      let entries
      try {
        entries = await readdir(dirAbsolute, { withFileTypes: true })
      } catch {
        return
      }
      entries.sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (truncated || findings.length >= maxFindings) {
          truncated = true
          break
        }
        const full = join(dirAbsolute, entry.name)
        const rel = toPosix(relative(rootReal, full))
        if (entry.isSymbolicLink()) {
          addSkipped(skippedFiles, rel, 'symlink (not followed)')
          continue
        }
        if (entry.isDirectory()) {
          if (SKIP_DIRS.has(entry.name)) continue
          await walkDir(full)
        } else if (entry.isFile()) {
          await scanOneFile(full, rel)
        }
      }
    }
    await walkDir(target)
  } else {
    throw new Error(`Path "${targetPath}" is neither a file nor a directory.`)
  }

  return {
    findings,
    scannedFiles,
    scannedLines,
    bytesScanned,
    skippedFiles,
    warnings,
    truncated,
    targetKind: info.isFile() ? 'file' : 'directory',
    targetRel,
  }
}
