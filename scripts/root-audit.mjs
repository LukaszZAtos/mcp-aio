#!/usr/bin/env node
/**
 * Root site dependency audit gate (R577).
 *
 * The root site installs from bun.lock, so `npm audit` does not work there.
 * This wrapper runs `bun audit --json` from the repository root and turns its
 * output into a small, deterministic gate: exit 0 only for zero advisories.
 * BUN_BIN can point to a fake binary in tests.
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cleanText(value, max = 300) {
  if (typeof value !== 'string') return ''
  // Drop terminal control characters so advisory text cannot rewrite the log.
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)
}

function summarizeAdvisory(raw, fallbackName = '') {
  if (!isPlainObject(raw)) {
    return {
      name: cleanText(fallbackName, 120) || 'unknown',
      severity: 'unknown',
      title: cleanText(String(raw)),
      range: '',
      url: '',
    }
  }
  const name = cleanText(
    raw.name ?? raw.module_name ?? raw.package ?? raw.package_name ?? fallbackName,
    120,
  ) || 'unknown'
  const severity = cleanText(raw.severity, 40).toLowerCase() || 'unknown'
  const title = cleanText(raw.title ?? raw.message ?? raw.summary ?? raw.overview)
  const range = cleanText(raw.range ?? raw.vulnerable_versions ?? raw.version ?? raw.versions, 120)
  const url = cleanText(raw.url ?? raw.advisory_url ?? raw.github_advisory_url, 300)
  return { name, severity, title, range, url }
}

function findingsFromCollection(collection) {
  if (Array.isArray(collection)) {
    return collection.map((entry) => summarizeAdvisory(entry))
  }
  if (isPlainObject(collection)) {
    return Object.entries(collection).map(([key, value]) => {
      if (!isPlainObject(value)) return summarizeAdvisory(value, key)
      const via = Array.isArray(value.via) ? value.via.find((entry) => isPlainObject(entry)) : undefined
      const merged = via ? { ...via, ...value, title: value.title ?? via.title } : value
      return summarizeAdvisory(merged, key)
    })
  }
  return null
}

/** Parse `bun audit --json` output; never throws. */
export function evaluateBunAuditOutput(output) {
  const text = typeof output === 'string' ? output.trim() : ''
  if (!text) return { ok: false, error: 'invalid', findings: [], message: 'bun audit printed no JSON output' }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'invalid', findings: [], message: 'bun audit output is not valid JSON' }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'invalid', findings: [], message: 'bun audit JSON is not an object' }
  }
  if (Object.keys(parsed).length === 0) return { ok: true, findings: [] }

  let findings = []
  let sawAuditShape = false

  if ('advisories' in parsed) {
    const advisories = findingsFromCollection(parsed.advisories)
    if (advisories === null) {
      return { ok: false, error: 'invalid', findings: [], message: 'bun audit advisories field has an unsupported shape' }
    }
    sawAuditShape = true
    findings.push(...advisories)
  }
  if ('vulnerabilities' in parsed) {
    const vulnerabilities = findingsFromCollection(parsed.vulnerabilities)
    if (vulnerabilities === null) {
      return { ok: false, error: 'invalid', findings: [], message: 'bun audit vulnerabilities field has an unsupported shape' }
    }
    sawAuditShape = true
    for (const entry of vulnerabilities) {
      if (!findings.some((item) => item.name === entry.name && item.title === entry.title && item.severity === entry.severity)) {
        findings.push(entry)
      }
    }
  }

  if (!sawAuditShape) {
    const direct = findingsFromCollection(parsed)
    findings = direct ?? []
  }

  const unique = new Map()
  for (const finding of findings) {
    const key = `${finding.name}|${finding.severity}|${finding.title}|${finding.range}`
    if (!unique.has(key)) unique.set(key, finding)
  }
  const list = [...unique.values()].sort((a, b) =>
    a.name.localeCompare(b.name) || a.severity.localeCompare(b.severity) || a.title.localeCompare(b.title),
  )
  return list.length === 0 ? { ok: true, findings: [] } : { ok: false, error: 'advisories', findings: list }
}

export function formatFindings(findings) {
  return findings.map((finding) => {
    const version = finding.range ? `@${finding.range}` : ''
    const title = finding.title ? ` — ${finding.title}` : ''
    const url = finding.url ? ` (${finding.url})` : ''
    return `- ${finding.name}${version} [${finding.severity}]${title}${url}`
  }).join('\n')
}

export function runRootAudit(options = {}) {
  const bunBin = options.bunBin ?? process.env.BUN_BIN ?? 'bun'
  const cwd = options.cwd ?? rootDir
  const result = spawnSync(bunBin, ['audit', '--json'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 120_000,
  })
  if (result.error) {
    const code = result.error.code
    return {
      status: 2,
      stdout: '',
      stderr: `root audit: cannot run ${bunBin}: ${code === 'ENOENT' ? 'command not found' : cleanText(result.error.message)}\n`,
    }
  }
  const evaluated = evaluateBunAuditOutput(result.stdout)
  if (evaluated.error === 'invalid') {
    const detail = cleanText(result.stderr, 500)
    return {
      status: 1,
      stdout: '',
      stderr: `root audit: ${evaluated.message} (exit ${result.status ?? 'unknown'})${detail ? `: ${detail}` : ''}\n`,
    }
  }
  if (evaluated.findings.length > 0) {
    return {
      status: 1,
      stdout: '',
      stderr: `root audit: ${evaluated.findings.length} known advisor${evaluated.findings.length === 1 ? 'y' : 'ies'} in bun.lock:\n${formatFindings(evaluated.findings)}\n`,
    }
  }
  if (result.status !== 0) {
    return {
      status: 1,
      stdout: '',
      stderr: `root audit: bun audit exited with status ${result.status ?? 'unknown'} without advisories\n`,
    }
  }
  return { status: 0, stdout: 'root audit: 0 advisories (bun audit --json)\n', stderr: '' }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const outcome = runRootAudit()
  if (outcome.stdout) process.stdout.write(outcome.stdout)
  if (outcome.stderr) process.stderr.write(outcome.stderr)
  process.exit(outcome.status)
}
