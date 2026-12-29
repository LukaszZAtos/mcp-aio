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
 *   npx tsx scripts/date-audit.mts [--root <dir>] [--json] [--files <glob-dir>]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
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

function main(): void {
  const arg = (name: string): string | null => {
    const hit = process.argv.find((entry) => entry.startsWith(`--${name}=`))
    return hit ? hit.slice(hit.indexOf('=') + 1) : null
  }
  const scriptDir = fileURLToPath(new URL('.', import.meta.url))
  const consoleRoot = resolve(scriptDir, '..')
  const root = arg('root') ? resolve(arg('root') as string) : consoleRoot
  const filesDir = arg('tests-dir') ?? 'tests'
  const result = auditDateFixtures(root, filesDir)
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else {
    for (const finding of result.findings) {
      console.log(`FAIL DATE_AUDIT ${finding.file}:${finding.line} ${finding.reason} :: ${finding.text}`)
    }
    console.log(
      `DATE_AUDIT ${result.clean ? 'PASS' : 'FAIL'} scanned=${result.scannedFiles} findings=${result.findings.length} allowed=${result.allowed} root=${root}`,
    )
  }
  if (!result.clean) process.exitCode = 1
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
