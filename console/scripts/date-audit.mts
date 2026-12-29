#!/usr/bin/env tsx
/**
 * R568: date-fixture audit for tests.
 *
 * Finds wall-clock date reads (`new Date()` and `Date.now()`) that feed
 * calendar-sensitive logic: UTC/local day/month/year getters, date-only
 * formatting (`toISOString().slice(0, 10)`), weekday formatting, or lines that
 * derive a `today` / `utcDay` / `weekday` value. A finding means the test result
 * can change with the calendar day on which it runs.
 *
 * A reviewed line can opt out with an inline `date-audit: allow` marker and a
 * short reason, for example:
 *   const today = new Date() // date-audit: allow temporary fixture timestamp
 *
 * Run from console/:
 *   npx tsx scripts/date-audit.mts [--root <dir>] [--tests-dir=<dir>] [--json] [--fix] [--report=<path>]
 *
 * R569 `--fix` adds ` // date-audit: allow reviewed by date-audit --fix` to each
 * finding (use `--fix --dry-run` to only print proposed markers) and
 * `--report=<path>` writes the JSON report consumed by CI.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface DateAuditFinding {
  file: string
  line: number
  text: string
  reason: string
}

export interface DateAuditResult {
  schemaVersion: 1
  scannedFiles: number
  findings: DateAuditFinding[]
  allowed: number
  clean: boolean
}

const WALL_CLOCK = /\bnew\s+Date\s*\(\s*\)|\bDate\.now\s*\(\s*\)/
const CALENDAR = /getUTC(?:Date|Day|Month|FullYear)|getDate\s*\(|getMonth\s*\(|getFullYear\s*\(|getDay\s*\(|toISOString\s*\(\s*\)\s*\.slice\s*\(\s*0\s*,\s*10\s*\)|toDateString|toLocaleDateString|Intl\.DateTimeFormat|weekday|\btoday\b|\butcDay\b|\bweekday\b/i
const ALLOW = /date-audit:\s*allow\b/i

function walkTests(dir: string, out: string[]): void {
  let entries: string[]
  try {
    entries = readdirSync(dir).sort()
  } catch {
    return
  }
  for (const name of entries) {
    const full = join(dir, name)
    const info = statSync(full)
    if (info.isDirectory()) walkTests(full, out)
    else if (/\.(?:ts|mts)$/.test(name) && !name.endsWith('.d.ts')) out.push(full)
  }
}

export function auditDateFixtures(root: string, testsDir = 'tests'): DateAuditResult {
  const files: string[] = []
  walkTests(resolve(root, testsDir), files)
  const findings: DateAuditFinding[] = []
  let allowed = 0
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]!
      if (!WALL_CLOCK.test(line) || !CALENDAR.test(line)) continue
      if (ALLOW.test(line) || (index > 0 && ALLOW.test(lines[index - 1]!))) {
        allowed += 1
        continue
      }
      findings.push({
        file: relative(resolve(root), file).split('\\').join('/'),
        line: index + 1,
        text: line.trim().slice(0, 180),
        reason: 'wall-clock date feeds calendar-sensitive logic; inject a fixed date or add date-audit: allow with a reason',
      })
    }
  }
  return { schemaVersion: 1, scannedFiles: files.length, findings, allowed, clean: findings.length === 0 }
}

export interface DateAuditFix {
  file: string
  line: number
  original: string
  proposed: string
}

export interface DateAuditFixResult {
  applied: boolean
  fixes: DateAuditFix[]
  result: DateAuditResult
}

const FIX_MARKER = ' // date-audit: allow reviewed by date-audit --fix'

/** R569: propose (or with apply=true write) a date-audit: allow marker for each finding. */
export function fixDateFixtures(root: string, testsDir = 'tests', options: { apply?: boolean } = {}): DateAuditFixResult {
  const apply = options.apply !== false
  const audit = auditDateFixtures(root, testsDir)
  const byFile = new Map<string, Set<number>>()
  for (const finding of audit.findings) {
    const path = resolve(root, finding.file)
    const set = byFile.get(path) ?? new Set<number>()
    set.add(finding.line)
    byFile.set(path, set)
  }
  const fixes: DateAuditFix[] = []
  for (const [path, linesSet] of byFile) {
    const lines = readFileSync(path, 'utf8').split(/\r?\n/)
    let changed = false
    for (const lineNumber of [...linesSet].sort((a, b) => b - a)) {
      const index = lineNumber - 1
      const original = lines[index]!
      if (ALLOW.test(original)) continue
      const proposed = `${original}${FIX_MARKER}`
      fixes.push({ file: relative(resolve(root), path).split('\\').join('/'), line: lineNumber, original, proposed })
      if (apply) {
        lines[index] = proposed
        changed = true
      }
    }
    if (apply && changed) writeFileSync(path, lines.join('\n'))
  }
  fixes.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  return { applied: apply, fixes, result: apply ? auditDateFixtures(root, testsDir) : audit }
}

function main(): void {
  const arg = (name: string): string | null => {
    const hit = process.argv.find((entry) => entry.startsWith(`--${name}=`))
    return hit ? hit.slice(hit.indexOf('=') + 1) : null
  }
  const scriptDir = fileURLToPath(new URL('.', import.meta.url))
  const consoleRoot = resolve(scriptDir, '..')
  const root = arg('root') ? resolve(arg('root') as string) : consoleRoot
  const filesDir = arg('tests-dir') ?? 'tests'
  const report = arg('report')
  const fixMode = process.argv.includes('--fix')
  const dryRun = process.argv.includes('--dry-run')
  let result = auditDateFixtures(root, filesDir)
  if (fixMode) {
    const fixed = fixDateFixtures(root, filesDir, { apply: !dryRun })
    for (const fix of fixed.fixes) {
      console.log(`${dryRun ? 'PROPOSE' : 'FIX'} DATE_AUDIT_FIX ${fix.file}:${fix.line} proposed=${JSON.stringify(fix.proposed)}`)
    }
    result = fixed.result
    if (fixed.fixes.length === 0) console.log('DATE_AUDIT_FIX no findings to fix')
    console.log(`DATE_AUDIT_FIX applied=${fixed.applied} fixes=${fixed.fixes.length} dryRun=${dryRun}`)
  }
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else {
    for (const finding of result.findings) {
      console.log(`FAIL DATE_AUDIT ${finding.file}:${finding.line} ${finding.reason} :: ${finding.text}`)
    }
    console.log(
      `DATE_AUDIT ${result.clean ? 'PASS' : 'FAIL'} scanned=${result.scannedFiles} findings=${result.findings.length} allowed=${result.allowed} root=${root}`,
    )
    if (fixMode) console.log(`DATE_AUDIT_FIX_MODE applied=${!dryRun} fixesReported=${fixMode}`)
  }
  if (report) {
    writeFileSync(resolve(process.cwd(), report), `${JSON.stringify(result, null, 2)}\n`)
    console.log(`DATE_AUDIT_REPORT path=${report} scanned=${result.scannedFiles} findings=${result.findings.length} allowed=${result.allowed} clean=${result.clean}`)
  }
  if (!result.clean) process.exitCode = 1
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
