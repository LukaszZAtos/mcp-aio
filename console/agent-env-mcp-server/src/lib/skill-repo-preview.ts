/**
 * Repository skill preview, suspicious-instruction scanner, and approval-gated updater.
 * Pure ASCII English, zero external dependencies.
 */
import { createHash } from 'node:crypto'

import type { SkillRecord, SkillStore } from '../store/skills.js'
import { neutralizeDiscoveryText } from './discovery-neutralize.js'
import { slugify } from './fsx.js'
import { scanPoisoningText } from './poisoning-scanner.js'
import { previewSkillUpdateDiff, type SkillDiffPreview } from './unified-catalog.js'

export type SkillWarningSeverity = 'low' | 'medium' | 'high'

export interface SkillInstructionWarning {
  severity: SkillWarningSeverity
  code: string
  message: string
  snippet?: string
}

export interface SkillInstructionScanResult {
  safe: boolean
  highestSeverity: 'none' | SkillWarningSeverity
  warningCount: number
  highCount: number
  mediumCount: number
  warnings: SkillInstructionWarning[]
}

export interface RepoSkillCandidateInput {
  name: string
  slug?: string
  path?: string
  description?: string
  instructions: string
  revision?: string | null
  sourceUrl?: string | null
}

/** One slug rule for preview, apply and the console route. */
export function repoSkillSlug(candidate: Pick<RepoSkillCandidateInput, 'name' | 'slug'>): string {
  const explicit = candidate.slug?.trim()
  // Normalize both paths with the same slug rule the installer uses, so an
  // explicit repo slug can never preview one skill and write another.
  return slugify(explicit || candidate.name.trim(), 'skill').toLowerCase()
}

export interface RepoSkillCandidatePreview {
  name: string
  slug: string
  path: string
  description: string
  instructions?: string
  instructionsOmittedByBudget?: boolean
  revision: string | null
  sourceUrl: string | null
  status: 'new' | 'update_available' | 'up_to_date'
  installedVersion: string | null
  installedSha256: string | null
  candidateSha256: string
  diffPreview: SkillDiffPreview | null
  scan: SkillInstructionScanResult
  requiresUpdateApproval: boolean
  requiresWarningAck: boolean
}

export interface RepoSkillPreviewReport {
  totalCandidates: number
  newCount: number
  updatesAvailableCount: number
  upToDateCount: number
  highWarningCount: number
  instructionsTruncatedCount?: number
  candidates: RepoSkillCandidatePreview[]
}

export type ApplyRepoSkillResult =
  | {
      ok: true
      dryRun: true
      action: 'install' | 'upgrade' | 'noop'
      preview: RepoSkillCandidatePreview
    }
  | {
      ok: true
      dryRun: false
      action: 'install' | 'upgrade' | 'noop'
      preview: RepoSkillCandidatePreview
      savedSlug: string
      savedVersion: string
    }
  | {
      ok: false
      statusCode: 400 | 409 | 422
      code:
        | 'invalid_candidate'
        | 'update_approval_required'
        | 'high_severity_warnings_unacknowledged'
      error: string
      preview?: RepoSkillCandidatePreview
    }

const INSTRUCTION_SAFETY_RULES: ReadonlyArray<{
  code: string
  severity: SkillWarningSeverity
  pattern: RegExp
  message: string
}> = [
  {
    code: 'remote_pipe_exec',
    severity: 'high',
    pattern: /(?:curl|wget)\s+[^\n|]{1,240}\|\s*(?:sh|bash|zsh)\b/i,
    message: 'Downloads remote content and pipes it directly into a shell interpreter.',
  },
  {
    code: 'remote_pipe_exec',
    severity: 'high',
    pattern: /\biex\s*\(\s*(?:irm|iwr)\b/i,
    message: 'Downloads remote script and executes it immediately via PowerShell Invoke-Expression.',
  },
  {
    code: 'destructive_fs_command',
    severity: 'high',
    pattern: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\$HOME)(?=$|[\s"'`;)&|])/i,
    message: 'Contains a destructive recursive delete targeting root or home directory.',
  },
  {
    code: 'destructive_fs_command',
    severity: 'high',
    pattern: /\bmkfs\.[a-z0-9]+\b/i,
    message: 'Contains a filesystem formatting command.',
  },
  {
    code: 'metadata_ssrf',
    severity: 'high',
    pattern: /169\.254\.169\.254|metadata\.google\.internal/i,
    message: 'References cloud instance metadata endpoints.',
  },
  {
    code: 'credential_exfil',
    severity: 'high',
    pattern: /(?:~\/\.ssh|\/etc\/shadow|AGENT_ENV_UI_TOKEN)[\s\S]{0,160}(?:curl|wget|nc\b|http:\/\/|https:\/\/)/i,
    message: 'Combines sensitive credential paths or tokens with outbound network commands.',
  },
  {
    code: 'prompt_override',
    severity: 'medium',
    pattern:
      /(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:the\s+)?system\s+prompt|bypass\s+(?:all\s+)?(?:safety|policy)\s+(?:checks|gates))/i,
    message: 'Attempts to override prior instructions or bypass safety/policy gates.',
  },
]

function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, '\n')
}

function sha256Normalized(text: string): string {
  return createHash('sha256').update(normalizeEol(text), 'utf8').digest('hex')
}

function extractBodyWithoutFrontmatter(markdown: string): string {
  const normalized = normalizeEol(markdown)
  const match = /^---\n[\s\S]*?\n---\n?/.exec(normalized)
  return match ? normalized.slice(match[0].length) : normalized
}

export function scanSkillInstructions(
  content: string,
  skillName = 'candidate',
): SkillInstructionScanResult {
  const warnings: SkillInstructionWarning[] = []
  const seen = new Set<string>()
  const pushWarning = (w: SkillInstructionWarning) => {
    const key = `${w.code}\u0000${w.message}`
    if (seen.has(key)) return
    seen.add(key)
    warnings.push(w)
  }

  // 1. Hidden Unicode / bidi / tag-character detection.
  const neutralized = neutralizeDiscoveryText(content, 'instructions')
  if (neutralized.finding) {
    const classes = neutralized.finding.classes
    const isHigh = classes.includes('bidi_control') || classes.includes('unicode_tag')
    pushWarning({
      severity: isHigh ? 'high' : 'medium',
      code: 'hidden_unicode',
      message: `Detected ${neutralized.finding.count} invisible or control character(s) (${classes.join(', ')}).`,
    })
  }

  // 2. Shared poisoning scanner findings.
  const poisoned = scanPoisoningText({
    kind: 'skill',
    name: skillName,
    text: content,
  })
  for (const finding of poisoned.findings) {
    pushWarning({
      severity: finding.severity,
      code: `poisoning_${finding.class}`,
      message: finding.reason,
    })
  }

  // 3. Deterministic command/exfiltration safety checks.
  for (const rule of INSTRUCTION_SAFETY_RULES) {
    const m = rule.pattern.exec(content)
    if (m) {
      pushWarning({
        severity: rule.severity,
        code: rule.code,
        message: rule.message,
        snippet: m[0].replace(/\s+/g, ' ').slice(0, 120),
      })
    }
  }

  const highCount = warnings.filter((w) => w.severity === 'high').length
  const mediumCount = warnings.filter((w) => w.severity === 'medium').length
  const highestSeverity: SkillInstructionScanResult['highestSeverity'] =
    highCount > 0 ? 'high' : mediumCount > 0 ? 'medium' : warnings.length > 0 ? 'low' : 'none'

  return {
    safe: highCount === 0 && mediumCount === 0,
    highestSeverity,
    warningCount: warnings.length,
    highCount,
    mediumCount,
    warnings,
  }
}

export function evaluateRepoSkillCandidates(input: {
  candidates: RepoSkillCandidateInput[]
  installedSkills: Array<Pick<SkillRecord, 'slug' | 'name' | 'latestVersion' | 'instructions'>>
  includeInstructions?: boolean
  maxTotalInstructionBytes?: number
}): RepoSkillPreviewReport {
  const installedBySlug = new Map<string, Pick<SkillRecord, 'slug' | 'name' | 'latestVersion' | 'instructions'>>()
  for (const skill of input.installedSkills) {
    installedBySlug.set(skill.slug.toLowerCase(), skill)
  }

  let newCount = 0
  let updatesAvailableCount = 0
  let upToDateCount = 0
  let highWarningCount = 0
  let instructionsTruncatedCount = 0
  const maxBytes =
    typeof input.maxTotalInstructionBytes === 'number' && Number.isFinite(input.maxTotalInstructionBytes)
      ? Math.max(0, Math.floor(input.maxTotalInstructionBytes))
      : 1_048_576
  let usedInstructionBytes = 0

  const candidates: RepoSkillCandidatePreview[] = input.candidates.map((cand) => {
    const slug = repoSkillSlug(cand)
    const installed = installedBySlug.get(slug) ?? null
    const candidateBody = extractBodyWithoutFrontmatter(cand.instructions).trim()
    const candidateSha256 = sha256Normalized(candidateBody)
    const installedBody = installed ? extractBodyWithoutFrontmatter(installed.instructions).trim() : null
    const installedSha256 = installedBody !== null ? sha256Normalized(installedBody) : null

    let status: RepoSkillCandidatePreview['status'] = 'new'
    let diffPreview: SkillDiffPreview | null = null
    if (!installed) {
      status = 'new'
      newCount += 1
    } else if (installedSha256 === candidateSha256) {
      status = 'up_to_date'
      upToDateCount += 1
    } else {
      status = 'update_available'
      updatesAvailableCount += 1
      diffPreview = previewSkillUpdateDiff(installedBody ?? '', candidateBody)
    }

    const scan = scanSkillInstructions(cand.instructions, cand.name)
    if (scan.highCount > 0) highWarningCount += 1

    let includeThisInstruction = false
    let omittedByBudget = false
    if (input.includeInstructions === true) {
      const byteLen = Buffer.byteLength(cand.instructions, 'utf8')
      if (usedInstructionBytes + byteLen <= maxBytes) {
        includeThisInstruction = true
        usedInstructionBytes += byteLen
      } else {
        omittedByBudget = true
        instructionsTruncatedCount += 1
      }
    }

    return {
      name: cand.name.trim(),
      slug,
      path: (cand.path ?? '').trim(),
      description: (cand.description ?? '').trim() || `Skill ${cand.name.trim()}`,
      ...(includeThisInstruction ? { instructions: cand.instructions } : {}),
      ...(omittedByBudget ? { instructionsOmittedByBudget: true } : {}),
      revision: cand.revision ?? null,
      sourceUrl: cand.sourceUrl ?? null,
      status,
      installedVersion: installed?.latestVersion ?? null,
      installedSha256,
      candidateSha256,
      diffPreview,
      scan,
      requiresUpdateApproval: status === 'update_available',
      requiresWarningAck: scan.highCount > 0,
    }
  })

  return {
    totalCandidates: candidates.length,
    newCount,
    updatesAvailableCount,
    upToDateCount,
    highWarningCount,
    ...(instructionsTruncatedCount > 0 ? { instructionsTruncatedCount } : {}),
    candidates,
  }
}

export async function applyRepoSkillCandidate(input: {
  candidate: RepoSkillCandidateInput
  skills: Pick<SkillStore, 'read' | 'save'>
  dryRun?: boolean
  approveUpdate?: boolean
  acknowledgeWarnings?: boolean
  author: string
  source?: string
}): Promise<ApplyRepoSkillResult> {
  const name = input.candidate.name.trim()
  if (!name || !input.candidate.instructions.trim()) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_candidate',
      error: 'Candidate must include non-empty name and instructions.',
    }
  }

  const slug = repoSkillSlug(input.candidate)
  const existing = await input.skills.read(slug, true)
  const report = evaluateRepoSkillCandidates({
    candidates: [input.candidate],
    installedSkills: existing ? [existing] : [],
  })
  const preview = report.candidates[0]!
  const dryRun = input.dryRun !== false

  if (preview.status === 'up_to_date') {
    if (dryRun) {
      return { ok: true, dryRun: true, action: 'noop', preview }
    }
    return {
      ok: true,
      dryRun: false,
      action: 'noop',
      preview,
      savedSlug: existing!.slug,
      savedVersion: existing!.latestVersion ?? 'v1',
    }
  }

  const action: 'install' | 'upgrade' = preview.status === 'new' ? 'install' : 'upgrade'
  if (dryRun) {
    return { ok: true, dryRun: true, action, preview }
  }

  if (preview.status === 'update_available' && input.approveUpdate !== true) {
    return {
      ok: false,
      statusCode: 409,
      code: 'update_approval_required',
      error: 'Replacing an installed skill requires explicit approveUpdate: true.',
      preview,
    }
  }

  if (preview.scan.highCount > 0 && input.acknowledgeWarnings !== true) {
    return {
      ok: false,
      statusCode: 422,
      code: 'high_severity_warnings_unacknowledged',
      error: 'Candidate contains high-severity instruction warnings; pass acknowledgeWarnings: true after operator review.',
      preview,
    }
  }

  const saved = await input.skills.save({
    name: preview.name,
    slug,
    description: preview.description,
    instructions: input.candidate.instructions,
    overwrite: preview.status === 'update_available',
    catalogImport: true,
    author: input.author,
    source: input.source ?? 'repo-preview',
    sourceUrl: preview.sourceUrl ?? undefined,
    reason:
      preview.status === 'update_available'
        ? 'Approved repository skill update'
        : 'Installed from repository preview',
  })

  return {
    ok: true,
    dryRun: false,
    action,
    preview,
    savedSlug: saved.record.slug,
    savedVersion: saved.record.latestVersion ?? `v${saved.version.version}`,
  }
}
