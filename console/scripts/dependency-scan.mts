/**
 * R5 part 2: dependency and server-surface scan in the style of `mcp-scan`.
 *
 * Reads the console dependency tree from package.json/package-lock.json and
 * scans the server source for known risk patterns. Writes the report to
 * docs/proof-security/dependency-scan.md and exits non-zero on a high finding.
 *
 * Run from console/:
 *   npm run security:scan
 *   npm run security:scan -- --json   (machine-readable findings, no report write)
 *   npm run security:scan -- --check  (check the committed report, no write)
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { POISONING_CLASSES } from '../agent-env-mcp-server/src/lib/poisoning-scanner.js'
import { readSurfacePin } from '../agent-env-mcp-server/src/lib/surface-pin.js'
import { compareSurfaceDigests, surfaceDigestEntry, type SurfaceDigestObservation } from '../agent-env-mcp-server/src/lib/surface-manifest.js'
import { evidenceId, lineNumbers } from './lib/scan-locations.mts'
import { collectRepoSurface } from './lib/surface-corpus.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportPath = join(consoleRoot, 'docs', 'proof-security', 'dependency-scan.md')

interface Finding {
  severity: 'high' | 'medium' | 'info'
  rule: string
  location: string
  detail: string
  file?: string
  lines?: number[]
  evidence?: string
}

const jsonMode = process.argv.includes('--json')
const checkMode = process.argv.includes('--check')

interface SourceFile {
  path: string
  text: string
}

const SOURCE_EXTENSIONS = /\.(?:ts|mts|cts|js|mjs|cjs)$/

async function walkSource(dir: string, out: SourceFile[]): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await walkSource(full, out)
    else if (entry.isFile() && SOURCE_EXTENSIONS.test(entry.name)) {
      out.push({ path: relative(consoleRoot, full).replaceAll('\\', '/'), text: await readFile(full, 'utf8') })
    }
  }
}

const HIGH_RULES: Array<{ rule: string; re: RegExp; detail: string }> = [
  { rule: 'dynamic-code-eval', re: /\beval\s*\(|new\s+Function\s*\(/, detail: 'Dynamic code evaluation in server source.' },
  { rule: 'shell-true', re: /shell\s*:\s*true\b/, detail: 'Child process started through a shell.' },
  { rule: 'tls-verification-disabled', re: /rejectUnauthorized\s*:\s*false\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, detail: 'TLS certificate verification is disabled.' },
  { rule: 'private-key-literal', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, detail: 'Private key material appears in source.' },
  { rule: 'provider-token-literal', re: /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/, detail: 'Provider token literal appears in source.' },
]

const MEDIUM_RULES: Array<{ rule: string; re: RegExp; detail: string }> = [
  { rule: 'child-process-use', re: /from\s+['"]node:child_process['"]/, detail: 'Process execution (reviewed: argv arrays, shell off in sandbox runners).' },
  { rule: 'vm-sandbox-use', re: /\.runIn(?:New|This)?Context\s*\(/, detail: 'node:vm context is used for the JavaScript sandbox.' },
  { rule: 'plain-http-url', re: /['"`]http:\/\/[^\s'"`]+/, detail: 'Plain HTTP URL literal in source; check localhost-only use.' },
]

async function main(): Promise<void> {
  const findings: Finding[] = []
  const pkg = JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }
  const lock = JSON.parse(await readFile(join(consoleRoot, 'package-lock.json'), 'utf8')) as {
    lockfileVersion?: number
    packages?: Record<string, { version?: string; resolved?: string; integrity?: string; hasInstallScript?: boolean; dev?: boolean }>
  }
  const packages = lock.packages ?? {}
  const packageNames = Object.keys(packages).filter((key) => key !== '')
  const directDeps = Object.entries(pkg.dependencies ?? {})
  const devDeps = Object.entries(pkg.devDependencies ?? {})

  const REGISTRY = /^https:\/\/registry\.npmjs\.org\//
  let integrityPresent = 0
  for (const name of packageNames) {
    const meta = packages[name]!
    if (!name.startsWith('node_modules/')) continue
    if (meta.resolved && !REGISTRY.test(meta.resolved)) {
      findings.push({ severity: 'high', rule: 'dependency-non-registry-source', location: name, detail: `Resolved from ${meta.resolved}`, file: 'package-lock.json' })
    }
    if (meta.integrity) integrityPresent += 1
    else if (meta.resolved) {
      findings.push({ severity: 'medium', rule: 'dependency-missing-integrity', location: name, detail: 'Lockfile entry has no integrity hash.', file: 'package-lock.json', lines: [] })
    }
    if (meta.hasInstallScript) {
      findings.push({ severity: 'medium', rule: 'dependency-install-script', location: name, detail: 'Package runs an install lifecycle script; review or allowlist it.', file: 'package-lock.json', lines: [] })
    }
  }
  for (const [name, spec] of [...directDeps, ...devDeps]) {
    if (/^(?:git\+|git:|https?:|file:|link:|workspace:)/.test(spec) || /^[^~^0-9]/.test(spec)) {
      findings.push({ severity: 'high', rule: 'dependency-non-registry-spec', location: `package.json ${name}`, detail: `Specifier "${spec}" is not a registry version range.`, file: 'package.json', lines: [] })
    }
  }

  const sourceFiles: SourceFile[] = []
  await walkSource(join(consoleRoot, 'agent-env-mcp-server', 'src'), sourceFiles)
  await walkSource(join(consoleRoot, 'scripts'), sourceFiles)
  try {
    const serverText = await readFile(join(consoleRoot, 'server.ts'), 'utf8')
    sourceFiles.push({ path: 'server.ts', text: serverText })
  } catch {
    // server.ts is optional for the scan
  }
  // The scanner itself names the risky patterns in its rules, so it is not
  // part of the server surface it scans.
  const scanIndex = sourceFiles.findIndex((file) => file.path === 'scripts/dependency-scan.mts')
  if (scanIndex >= 0) sourceFiles.splice(scanIndex, 1)

  let totalLines = 0
  let toolRegistrations = 0
  let fetchCalls = 0
  let shellFalse = 0
  const childProcessFiles = new Set<string>()
  for (const file of sourceFiles) {
    const source = file.text.split('\n')
    totalLines += source.length
    toolRegistrations += lineNumbers(file.text, /server\.registerTool\s*\(/).length
    fetchCalls += lineNumbers(file.text, /\bfetch\s*\(/).length
    shellFalse += lineNumbers(file.text, /shell\s*:\s*false\b/).length
    for (const rule of HIGH_RULES) {
      const lines = lineNumbers(file.text, rule.re)
      if (lines.length > 0) {
        // jwt-like or documentation mentions of eval in strings still fail the gate on purpose.
        findings.push({
          severity: 'high',
          rule: rule.rule,
          location: `${file.path}:${lines.join(',')}`,
          file: file.path,
          lines,
          detail: rule.detail,
        })
      }
    }
    for (const rule of MEDIUM_RULES) {
      const lines = lineNumbers(file.text, rule.re)
      if (lines.length > 0) {
        if (rule.rule === 'child-process-use') childProcessFiles.add(file.path)
        findings.push({
          severity: 'medium',
          rule: rule.rule,
          location: `${file.path}:${lines.slice(0, 6).join(',')}${lines.length > 6 ? ',…' : ''}`,
          detail: rule.detail,
          file: file.path,
          lines,
          evidence: evidenceId(source, lines),
        })
      }
    }
  }

  const high = findings.filter((finding) => finding.severity === 'high')
  const medium = findings.filter((finding) => finding.severity === 'medium')
  const byRule = (list: Finding[]): Finding[] => list.sort((a, b) => a.rule.localeCompare(b.rule) || a.location.localeCompare(b.location))

  if (jsonMode) {
    const toJson = (finding: Finding) => ({
      severity: finding.severity,
      rule: finding.rule,
      file: finding.file ?? finding.location,
      lines: finding.lines ?? [],
      location: finding.location,
      message: finding.detail,
      ...(finding.evidence ? { evidence: finding.evidence } : {}),
    })
    console.log(
      JSON.stringify(
        {
          summary: {
            high: high.length,
            medium: medium.length,
            files: sourceFiles.length,
            packages: packageNames.length,
            directDependencies: directDeps.length,
            devDependencies: devDeps.length,
            lockfilePackages: packageNames.length,
            packagesWithIntegrity: integrityPresent,
            sourceLines: totalLines,
          },
          high: byRule(high).map(toJson),
          medium: byRule(medium).map(toJson),
        },
        null,
        2,
      ),
    )
    if (high.length > 0) process.exitCode = 1
    return
  }

  // R219 + round 42: scan published tool names, descriptions, input schemas,
  // skill texts and bridge-pinned descriptions. Exact exemptions from
  // console/surface-scan-exemptions.json must state a reason; any unexempted
  // finding fails this gate.
  const surface = await collectRepoSurface({ wireSchemas: true })
  const pinPath = join(consoleRoot, 'surface-pin.json')
  const savedPin = await readSurfacePin(pinPath)
  const pinMatches =
    savedPin !== null &&
    savedPin.toolDescriptionsDigest === surface.pin.toolDescriptionsDigest &&
    savedPin.skillsDigest === surface.pin.skillsDigest &&
    savedPin.toolCount === surface.pin.toolCount &&
    savedPin.skillCount === surface.pin.skillCount

  // R228/T14: compare the observed tool/list, skill and bridge-cache digests
  // with the release manifest surface entry (warn-only, never a block).
  const manifestEntry = surfaceDigestEntry(savedPin)
  const manifestCheck = compareSurfaceDigests(manifestEntry ? { surface: manifestEntry } : null, [
    {
      source: 'security:scan tools/list',
      toolDescriptionsDigest: surface.report.digests.toolDescriptionsDigest,
    },
    { source: 'security:scan skills cache', skillsDigest: surface.report.digests.skillsDigest },
    ...(surface.report.counts.bridgeTools > 0
      ? [
          {
            source: 'bridge-pinned cache',
            bridgeDescriptionsDigest: surface.report.digests.bridgeDescriptionsDigest,
          } satisfies SurfaceDigestObservation,
        ]
      : []),
  ])

  const lines: string[] = []
  lines.push('# Dependency and server-surface scan (R5 part 2)')
  lines.push('')
  lines.push('Generated by `cd console && npm run security:scan` (`console/scripts/dependency-scan.mts`).')
  lines.push('The scan reads `console/package.json` and `console/package-lock.json` and scans the')
  lines.push('server source under `console/server.ts`, `console/agent-env-mcp-server/src` and `console/scripts`.')
  lines.push('The CI job `security-scan` runs this script and fails on any **high** finding')
  lines.push('or any unexempted tool-poisoning finding (exemptions need a written reason in `console/surface-scan-exemptions.json`).')
  lines.push('')
  lines.push('## Summary')
  lines.push('')
  lines.push('| Metric | Value |')
  lines.push('| --- | --- |')
  lines.push(`| High findings | ${high.length} |`)
  lines.push(`| Medium findings | ${medium.length} |`)
  lines.push(`| Direct dependencies | ${directDeps.length} |`)
  lines.push(`| Dev dependencies | ${devDeps.length} |`)
  lines.push(`| Lockfile packages | ${packageNames.length} |`)
  lines.push(`| Packages with integrity hash | ${integrityPresent} |`)
  lines.push(`| Source files scanned | ${sourceFiles.length} |`)
  lines.push(`| \`server.registerTool(\` source matches | ${toolRegistrations} |`)
  lines.push(`| \`fetch(\` call sites | ${fetchCalls} |`)
  lines.push(`| \`shell: false\` occurrences | ${shellFalse} |`)
  lines.push(`| Files importing \`node:child_process\` | ${childProcessFiles.size} |`)
  lines.push('')
  lines.push('## High findings')
  lines.push('')
  if (high.length === 0) {
    lines.push('None. No dynamic code evaluation, `shell: true`, disabled TLS verification,')
    lines.push('private key / provider token literal, or non-registry dependency was found.')
  } else {
    lines.push('| Rule | Location | Detail |')
    lines.push('| --- | --- | --- |')
    for (const finding of byRule(high)) lines.push(`| ${finding.rule} | \`${finding.location}\` | ${finding.detail} |`)
  }
  lines.push('')
  lines.push('## Medium findings (reviewed, do not fail the gate)')
  lines.push('')
  lines.push('Source rows show the file, match count and a fingerprint of the matching lines.')
  lines.push('For exact line numbers and total source lines, run `npm run --silent security:scan -- --json` in `console/`.')
  lines.push('')
  if (medium.length === 0) {
    lines.push('None.')
  } else {
    lines.push('| Rule | Location | Detail |')
    lines.push('| --- | --- | --- |')
    for (const finding of byRule(medium)) {
      const location = finding.evidence
        ? `${finding.file} (matches: ${finding.lines!.length}, ${finding.evidence})`
        : finding.location
      lines.push(`| ${finding.rule} | \`${location}\` | ${finding.detail} |`)
    }
  }
  lines.push('')
  lines.push('## Dependency notes')
  lines.push('')
  const installScripts = packageNames.filter((name) => packages[name]?.hasInstallScript && name.startsWith('node_modules/'))
  lines.push(`- Registry-only resolution: every resolved URL in the lockfile points to \`https://registry.npmjs.org/\`${high.some((f) => f.rule === 'dependency-non-registry-source') ? ' (FAIL)' : ''}.`)
  lines.push(`- Install lifecycle scripts are declared by: ${installScripts.length > 0 ? installScripts.map((name) => `\`${name}\``).join(', ') : 'none'}. They are listed as medium findings above; CI installs with the committed lockfile.`)
  lines.push(`- Lockfile version: ${lock.lockfileVersion ?? 'unknown'}; integrity hash present on ${integrityPresent} of ${packageNames.filter((name) => name.startsWith('node_modules/')).length} installed package entries.`)
  lines.push('')
  lines.push('## Tool, schema and skill poisoning scan (R219, enforced with exemptions)')
  lines.push('')
  lines.push('Generated by `console/agent-env-mcp-server/src/lib/poisoning-scanner.ts` over the')
  lines.push('registered full-profile tool names, descriptions and input schemas, the published skill')
  lines.push('texts (repository playbooks, the repository skill and promoted skills) and any')
  lines.push('bridge-pinned tool descriptions in `console/.agent-env/mcp-bridge.json`. Findings are')
  lines.push('classes of behaviour with a reason, never a blocklist by tool name or ID. Exact')
  lines.push('exemptions live in `console/surface-scan-exemptions.json`; every exemption needs a')
  lines.push('written reason, and any unexempted finding fails `security:scan`.')
  lines.push('')
  lines.push('| Surface | Scanned | Blocking (unexempted) | Exempted | Warnings |')
  lines.push('| --- | ---: | ---: | ---: | ---: |')
  for (const surfaceName of ['tool', 'skill', 'bridge'] as const) {
    const rows = surface.report.findings.filter((row) => row.surface === surfaceName)
    const scanned = surfaceName === 'tool' ? surface.report.counts.tools : surfaceName === 'skill' ? surface.report.counts.skills : surface.report.counts.bridgeTools
    const unexemptHigh = rows.filter((row) => !row.exempted && row.severity === 'high').length
    const exempted = rows.filter((row) => row.exempted).length
    const warnings = rows.filter((row) => !row.exempted && row.severity === 'medium').length
    lines.push(`| ${surfaceName === 'tool' ? 'Tool descriptions and schemas' : surfaceName === 'skill' ? 'Skill texts' : 'Bridge-pinned tools'} | ${scanned} | ${unexemptHigh} | ${exempted} | ${warnings} |`)
  }
  lines.push('')
  lines.push(`Classes checked: ${POISONING_CLASSES.map((cls) => `\`${cls}\``).join(', ')}.`)
  lines.push('Hidden-character findings use reason code `discovery_hidden_chars` with the removed count and character classes (`unicode_tag`, `variation_selector`, `bidi_control`, `zero_width`, `control`, `mixed_script_name`). `tool-shadowing` includes homoglyph names, names that collide after case/separator folding, and names within one edit (or adjacent swap) of another tool.')
  lines.push('')
  lines.push(`- Tool descriptions digest: \`${surface.report.digests.toolDescriptionsDigest}\``)
  lines.push(`- Skill texts digest: \`${surface.report.digests.skillsDigest}\``)
  lines.push(`- Bridge-pinned descriptions digest: \`${surface.report.digests.bridgeDescriptionsDigest}\``)
  lines.push(`- Surface pin \`console/surface-pin.json\`: ${savedPin ? (pinMatches ? 'matches the current surface' : 'DIFFERS from the current surface (warning)') : 'not found (run `npm run surface:pin`)'}`)
  lines.push(
    `- Release manifest surface entry (R228/T14): ${
      manifestCheck.ok
        ? 'all observed digests match (client tools/list, skills cache and bridge when present)'
        : `${manifestCheck.warnings.length} warning(s), warn-only`
    }`,
  )
  for (const warning of manifestCheck.warnings) lines.push(`  - \`${warning.code}\` ${warning.message}`)
  lines.push('')
  if (surface.report.findings.length === 0) {
    lines.push('No findings. Every scanned name, description, schema and skill text is clean for all classes.')
  } else {
    lines.push('| Surface | Name | Class | Severity | Exempted | Reason |')
    lines.push('| --- | --- | --- | --- | --- | --- |')
    for (const row of surface.report.findings) {
      const reason = row.exempted && row.exemptionReason ? `${row.reason} — exemption: ${row.exemptionReason}` : row.reason
      lines.push(`| ${row.surface} | \`${row.name}\` | \`${row.class}\` | ${row.severity} | ${row.exempted ? 'yes' : 'no'} | ${reason.replaceAll('|', '\\|')} |`)
    }
  }
  lines.push('')
  lines.push('## How to read this report')
  lines.push('')
  lines.push('- **High** dependency/source findings and **unexempted** surface findings fail `npm run security:scan` and the CI job `security-scan`.')
  lines.push('- **Medium** findings are expected, reviewed patterns: sandbox process execution with')
  lines.push('  `shell: false`, the `node:vm` JavaScript sandbox, plain HTTP literals in local')
  lines.push('  examples, and declared dependency install scripts. They are listed so a reviewer')
  lines.push('  can see the server attack surface in one place.')
  lines.push('- The server-surface counts are a quick metric: any large jump in `fetch(` call')
  lines.push('  sites, child-process files or `registerTool` count should be checked in review.')
  lines.push('')

  const renderedReport = `${lines.join('\n')}`
  if (checkMode) {
    const currentReport = await readFile(reportPath, 'utf8').catch(() => '')
    if (currentReport !== renderedReport) {
      console.error('FAIL security:scan report is stale; run npm run security:scan from console/.')
      console.error(`  file: ${relative(consoleRoot, reportPath)}`)
      process.exitCode = 1
    } else {
      console.log(`security:scan report is fresh: ${relative(consoleRoot, reportPath)}`)
    }
  } else {
    await writeFile(reportPath, renderedReport, 'utf8')
  }
  console.log(
    `security:scan high=${high.length} medium=${medium.length} files=${sourceFiles.length} sourceLines=${totalLines} packages=${packageNames.length} ` +
      `poisoningTools=${surface.report.counts.tools} poisoningSkills=${surface.report.counts.skills} ` +
      `poisoningBridge=${surface.report.counts.bridgeTools} poisoningFindings=${surface.report.counts.findings} ` +
      `poisoningExempted=${surface.report.counts.exempted} poisoningBlocking=${surface.report.counts.blocking} ` +
      `poisoningWarnings=${surface.report.counts.warnings} surfacePin=${savedPin ? (pinMatches ? 'match' : 'mismatch') : 'missing'} ` +
      `surfaceManifest=${manifestCheck.ok ? 'match' : 'warn'} ` +
      `report=${relative(consoleRoot, reportPath)}`,
  )
  for (const row of surface.report.findings) {
    if (row.exempted) {
      console.warn(`POISONING EXEMPTED ${row.severity} ${row.surface} ${row.name} [${row.class}] ${row.reason} — ${row.exemptionReason ?? ''}`)
    } else {
      console.error(`POISONING ${row.severity} ${row.surface} ${row.name} [${row.class}] ${row.reason}`)
      process.exitCode = 1
    }
  }
  if (high.length > 0) {
    for (const finding of high) console.error(`HIGH ${finding.rule} ${finding.location}: ${finding.detail}`)
    process.exitCode = 1
  }
}

await main()
