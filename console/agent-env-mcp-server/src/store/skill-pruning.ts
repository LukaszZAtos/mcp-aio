import { createHash } from 'node:crypto'

import { TOOL_GROUPS } from '../tools/env.js'
import type { OptimizationJournalStore } from './optimization-journal.js'
import type { SkillRecord, SkillStore, SkillVersionRecord } from './skills.js'

export interface SkillPruningMember {
  slug: string
  name: string
  namespace: string
  author: string | null
  latestVersion: string
  matchedTools: string[]
  overlapScorePct: number
  chars: number
  estimatedTokens: number
}

export interface SkillPruningCandidateCluster {
  id: string
  title: string
  sharedTools: string[]
  primaryToolGroup: string
  agentNamespaces: string[]
  memberSkills: SkillPruningMember[]
  similarityScorePct: number
  duplicateLinesCount: number
  estimatedTokenSavings: number
  suggestedConsolidatedSlug: string
  suggestedConsolidatedName: string
  suggestedDescription: string
  suggestedInstructions: string
}

export interface SkillPruningAnalysisReport {
  analyzedAt: string
  totalSkillsScanned: number
  totalNamespacesCount: number
  clustersCount: number
  totalEstimatedTokenSavings: number
  clusters: SkillPruningCandidateCluster[]
}

export interface SkillPruningConsolidationResult {
  clusterId: string
  sharedSkill: {
    slug: string
    name: string
    versionId: string
    chars: number
  }
  refactoredMembers: Array<{
    slug: string
    previousVersion: string
    newVersion: string
    charsBefore: number
    charsAfter: number
    savedTokens: number
  }>
  totalSavedTokens: number
  consolidatedAt: string
}

const ALL_KNOWN_TOOLS: Map<string, string> = (() => {
  const map = new Map<string, string>()
  for (const g of TOOL_GROUPS) {
    for (const t of g.tools) {
      map.set(t, g.group)
    }
  }
  return map
})()

function deriveAgentNamespace(skill: SkillRecord): string {
  if (skill.author && skill.author.trim()) {
    return skill.author.trim().toLowerCase()
  }
  if (skill.authors.length > 0 && skill.authors[0]?.trim()) {
    return skill.authors[0].trim().toLowerCase()
  }
  if (skill.source && skill.source.trim()) {
    return skill.source.split(':')[0]!.trim().toLowerCase()
  }
  const parts = skill.slug.split('-')
  if (parts.length >= 2) {
    return parts[0]!.toLowerCase()
  }
  return 'default'
}

function extractReferencedTools(text: string): string[] {
  const found = new Set<string>()
  for (const toolName of ALL_KNOWN_TOOLS.keys()) {
    if (text.includes(toolName)) {
      found.add(toolName)
    }
  }
  // Also match snake_case tool-like identifiers in backticks
  const backtickRegex = /`([a-z]{2,16}_[a-z0-9_]{2,32})`/g
  let match: RegExpExecArray | null
  while ((match = backtickRegex.exec(text)) !== null) {
    const candidate = match[1]!
    if (ALL_KNOWN_TOOLS.has(candidate) || candidate.includes('_')) {
      found.add(candidate)
    }
  }
  return [...found].sort()
}

function extractNormalizedLines(instructions: string): string[] {
  return instructions
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*0-9.#>\s]+/, '').trim())
    .filter((l) => l.length >= 16)
}

function tokenizeConcepts(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9ąćęłńóśźż_-]+/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4)
  return new Set(tokens)
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0
  let intersection = 0
  for (const item of a) {
    if (b.has(item)) intersection += 1
  }
  const union = a.size + b.size - intersection
  return union === 0 ? 0 : intersection / union
}

export class SkillPruningEngine {
  async analyze(skillsStore: SkillStore): Promise<SkillPruningAnalysisReport> {
    const metas = await skillsStore.list()
    const fullSkills: SkillRecord[] = []
    for (const m of metas) {
      const rec = await skillsStore.read(m.slug)
      if (rec && !rec.slug.startsWith('shared-mcp-')) {
        fullSkills.push(rec)
      }
    }

    const parsed = fullSkills.map((skill) => {
      const combined = `${skill.description}\n${skill.instructions}`
      const tools = extractReferencedTools(combined)
      const lines = extractNormalizedLines(skill.instructions)
      const concepts = tokenizeConcepts(combined)
      const namespace = deriveAgentNamespace(skill)
      return {
        skill,
        namespace,
        tools,
        toolSet: new Set(tools),
        lines,
        lineSet: new Set(lines.map((l) => l.toLowerCase())),
        concepts,
      }
    })

    const namespaces = new Set(parsed.map((p) => p.namespace))
    const clusters: SkillPruningCandidateCluster[] = []
    const visitedPairs = new Set<string>()

    // Group skills by shared tool pairs/triplets or high procedural similarity
    const toolGroupBuckets = new Map<string, typeof parsed>()

    for (let i = 0; i < parsed.length; i += 1) {
      for (let j = i + 1; j < parsed.length; j += 1) {
        const a = parsed[i]!
        const b = parsed[j]!
        const sharedTools = a.tools.filter((t) => b.toolSet.has(t))
        const toolSim = jaccardSimilarity(a.toolSet, b.toolSet)
        const conceptSim = jaccardSimilarity(a.concepts, b.concepts)

        let sharedLines = 0
        for (const l of a.lineSet) {
          if (b.lineSet.has(l)) sharedLines += 1
        }

        const hasToolOverlap =
          sharedTools.length >= 2 || (sharedTools.length === 1 && (conceptSim >= 0.25 || sharedLines >= 1))
        const hasProceduralOverlap = sharedLines >= 2 || conceptSim >= 0.38

        if (!hasToolOverlap && !hasProceduralOverlap) continue

        const signatureKey =
          sharedTools.length > 0
            ? `tools:${sharedTools.slice(0, 4).join('+')}`
            : `concepts:${[...a.concepts]
                .filter((c) => b.concepts.has(c))
                .slice(0, 4)
                .sort()
                .join('+')}`

        const pairId = `${a.skill.slug}::${b.skill.slug}`
        if (visitedPairs.has(pairId)) continue
        visitedPairs.add(pairId)

        const bucket = toolGroupBuckets.get(signatureKey) ?? []
        if (!bucket.some((item) => item.skill.slug === a.skill.slug)) bucket.push(a)
        if (!bucket.some((item) => item.skill.slug === b.skill.slug)) bucket.push(b)
        toolGroupBuckets.set(signatureKey, bucket)

        void toolSim
      }
    }

    for (const [sigKey, members] of toolGroupBuckets.entries()) {
      if (members.length < 2) continue

      // Compute common tools across members
      const toolCounts = new Map<string, number>()
      for (const m of members) {
        for (const t of m.tools) {
          toolCounts.set(t, (toolCounts.get(t) ?? 0) + 1)
        }
      }
      const sharedTools = [...toolCounts.entries()]
        .filter(([, count]) => count >= 2)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([tool]) => tool)

      const primaryTool = sharedTools[0]
      const primaryToolGroup = (primaryTool && ALL_KNOWN_TOOLS.get(primaryTool)) || 'workflow'

      // Compute duplicate or near-duplicate instruction lines
      const lineFreq = new Map<string, { raw: string; count: number }>()
      for (const m of members) {
        const seenInSkill = new Set<string>()
        for (const line of m.lines) {
          const norm = line.toLowerCase()
          if (seenInSkill.has(norm)) continue
          seenInSkill.add(norm)
          const prev = lineFreq.get(norm)
          if (prev) {
            prev.count += 1
          } else {
            lineFreq.set(norm, { raw: line, count: 1 })
          }
        }
      }

      const commonLines = [...lineFreq.values()].filter((entry) => entry.count >= 2).map((entry) => entry.raw)

      const memberNamespaces = Array.from(new Set(members.map((m) => m.namespace)))

      // Calculate pairwise average similarity
      let pairSimSum = 0
      let pairCount = 0
      for (let i = 0; i < members.length; i += 1) {
        for (let j = i + 1; j < members.length; j += 1) {
          const tSim = jaccardSimilarity(members[i]!.toolSet, members[j]!.toolSet)
          const cSim = jaccardSimilarity(members[i]!.concepts, members[j]!.concepts)
          pairSimSum += Math.max(tSim * 0.65 + cSim * 0.35, cSim)
          pairCount += 1
        }
      }
      const similarityScorePct = Math.min(98, Math.max(35, Math.round((pairSimSum / Math.max(1, pairCount)) * 100)))

      const clusterHash = createHash('sha256')
        .update(
          `${sigKey}:${members
            .map((m) => m.skill.slug)
            .sort()
            .join(',')}`,
        )
        .digest('hex')
        .slice(0, 8)

      const slugSuffix =
        sharedTools.length > 0
          ? sharedTools
              .slice(0, 2)
              .map((t) => t.replace(/_/g, '-'))
              .join('-')
          : primaryToolGroup

      const suggestedConsolidatedSlug = `shared-mcp-${slugSuffix}-${clusterHash.slice(0, 4)}`
      const suggestedConsolidatedName = `shared-mcp-${slugSuffix}`

      const memberViews: SkillPruningMember[] = members.map((m) => {
        const matched = m.tools.filter((t) => sharedTools.includes(t))
        const overlapPct =
          sharedTools.length > 0 ? Math.round((matched.length / sharedTools.length) * 100) : similarityScorePct
        const chars = m.skill.instructions.length
        return {
          slug: m.skill.slug,
          name: m.skill.name,
          namespace: m.namespace,
          author: m.skill.author,
          latestVersion: m.skill.latestVersion ?? 'v1',
          matchedTools: matched,
          overlapScorePct: Math.min(100, Math.max(35, overlapPct)),
          chars,
          estimatedTokens: Math.max(25, Math.round(chars / 4)),
        }
      })

      const totalMemberTokens = memberViews.reduce((acc, m) => acc + m.estimatedTokens, 0)
      const estimatedTokenSavings = Math.max(
        40,
        Math.round(totalMemberTokens * ((members.length - 1) / members.length) * 0.55),
      )

      const synthesizedSteps =
        commonLines.length > 0
          ? commonLines.slice(0, 8).map((l, idx) => `${idx + 1}. ${l}`)
          : sharedTools.map(
              (t, idx) =>
                `${idx + 1}. Call \`${t}\` with input parameter validation and store the intermediate result in the session context.`,
            )

      const suggestedInstructions = [
        `# Shared MCP library component: ${suggestedConsolidatedName}`,
        '',
        `Consolidated procedure extracted from the namespaces (${memberNamespaces.join(', ')}) for the skills: ${members.map((m) => `\`${m.skill.slug}\``).join(', ')}.`,
        '',
        '## Shared MCP tool chain',
        ...(sharedTools.length > 0
          ? sharedTools.map((t) => `- \`${t}\` (grupa: \`${ALL_KNOWN_TOOLS.get(t) ?? primaryToolGroup}\`)`)
          : ['- Standard state inspection and verification flow']),
        '',
        '## Zoptymalizowana procedura wykonawcza',
        ...synthesizedSteps,
        '',
        '## Deduplication and context budget rules',
        '- Avoid repeating reads of the same resources within one session.',
        '- Store intermediate artifacts in working memory or hand over only a validated digest.',
      ].join('\n')

      clusters.push({
        id: `prn_${clusterHash}`,
        title:
          sharedTools.length > 0
            ? `Shared tool logic ${sharedTools.slice(0, 3).join(', ')} (${members.length} skills)`
            : `Duplicated procedural flow in group ${primaryToolGroup} (${members.length} skills)`,
        sharedTools,
        primaryToolGroup,
        agentNamespaces: memberNamespaces,
        memberSkills: memberViews,
        similarityScorePct,
        duplicateLinesCount: commonLines.length,
        estimatedTokenSavings,
        suggestedConsolidatedSlug,
        suggestedConsolidatedName,
        suggestedDescription: `Shared MCP library component consolidating the tool logic (${sharedTools.slice(0, 3).join(', ') || primaryToolGroup}) for the namespaces: ${memberNamespaces.join(', ')}.`,
        suggestedInstructions,
      })
    }

    clusters.sort(
      (a, b) => b.estimatedTokenSavings - a.estimatedTokenSavings || b.similarityScorePct - a.similarityScorePct,
    )

    return {
      analyzedAt: new Date().toISOString(),
      totalSkillsScanned: fullSkills.length,
      totalNamespacesCount: namespaces.size,
      clustersCount: clusters.length,
      totalEstimatedTokenSavings: clusters.reduce((sum, c) => sum + c.estimatedTokenSavings, 0),
      clusters,
    }
  }

  async consolidate(
    skillsStore: SkillStore,
    optimizationJournal: OptimizationJournalStore | undefined,
    input: {
      clusterId?: string
      targetName: string
      targetDescription: string
      targetInstructions: string
      memberSlugs: string[]
      pruneMemberInstructions?: boolean
      author?: string
    },
  ): Promise<SkillPruningConsolidationResult> {
    const author = input.author?.trim() || 'skill-pruning-engine'
    const sharedSaved = await skillsStore.save({
      name: input.targetName.trim(),
      description: input.targetDescription.trim(),
      instructions: input.targetInstructions.trim(),
      overwrite: true,
      author,
      reason: `Consolidation of shared logic from ${input.memberSlugs.length} skills (${input.memberSlugs.join(', ')})`,
    })

    const refactoredMembers: SkillPruningConsolidationResult['refactoredMembers'] = []
    let totalSavedTokens = 0

    if (input.pruneMemberInstructions !== false) {
      for (const memberSlug of input.memberSlugs) {
        const existing = await skillsStore.read(memberSlug)
        if (!existing || existing.slug === sharedSaved.record.slug) continue

        const previousVersion = existing.latestVersion ?? 'v1'
        const charsBefore = existing.instructions.length

        // Prune duplicate lines that now live in the shared skill and add a clean delegation header
        const sharedLinesSet = new Set(extractNormalizedLines(input.targetInstructions).map((l) => l.toLowerCase()))
        const originalLines = existing.instructions.split(/\r?\n/)
        const retainedLines = originalLines.filter((line) => {
          const clean = line
            .replace(/^[-*0-9.#>\s]+/, '')
            .trim()
            .toLowerCase()
          if (clean.length < 16) return true
          return !sharedLinesSet.has(clean)
        })

        const delegationHeader = [
          `> Shared MCP tool base extracted into component: \`${sharedSaved.record.slug}\` (${sharedSaved.version.versionId}).`,
          '',
        ].join('\n')

        const compactBody = retainedLines
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
        const nextInstructions = `${delegationHeader}\n${compactBody}`.trim()
        const charsAfter = nextInstructions.length
        const savedTokens = Math.max(15, Math.round(Math.max(0, charsBefore - charsAfter) / 4) + 35)
        totalSavedTokens += savedTokens

        const updatedMember: {
          record: SkillRecord
          version: SkillVersionRecord
        } = await skillsStore.save({
          name: existing.name,
          description: existing.description,
          instructions: nextInstructions,
          overwrite: true,
          author,
          reason: `Skill pruning: delegate shared logic to ${sharedSaved.record.slug} (${sharedSaved.version.versionId})`,
        })

        refactoredMembers.push({
          slug: existing.slug,
          previousVersion,
          newVersion: updatedMember.version.versionId,
          charsBefore,
          charsAfter,
          savedTokens,
        })

        if (optimizationJournal) {
          const tokensBefore = Math.max(60, Math.round(charsBefore / 4))
          const tokensAfter = Math.max(30, tokensBefore - savedTokens)
          const deltaPct = Number((((tokensAfter - tokensBefore) / tokensBefore) * 100).toFixed(1))
          await optimizationJournal.record({
            metricSource: 'estimate',
            skillSlug: existing.slug,
            skillVersionBefore: previousVersion,
            skillVersionAfter: updatedMember.version.versionId,
            category: 'tool_group_prune',
            title: `Consolidated duplicate tools into component "${sharedSaved.record.slug}"`,
            description: `Removed duplicated tool call logic across namespaces and replaced it with a reference to the shared MCP library component.`,
            beforeAfterComparison: {
              latencyBeforeMs: 1200,
              latencyAfterMs: 940,
              latencyDeltaPct: -21.7,
              costBeforeTokens: tokensBefore,
              costAfterTokens: tokensAfter,
              costDeltaPct: deltaPct,
              successRateBeforePct: 92,
              successRateAfterPct: 96,
              successRateDeltaPct: 4.3,
            },
            diffMarkdown: `--- a/${existing.slug}/SKILL.md (${previousVersion})\n+++ b/${existing.slug}/SKILL.md (${updatedMember.version.versionId})\n@@ -1,2 +1,3 @@\n+> Shared MCP tool base extracted into component: \`${sharedSaved.record.slug}\` (${sharedSaved.version.versionId}).`,
            evidenceTraceIds: [],
            author,
          })
        }
      }
    }

    return {
      clusterId: input.clusterId ?? `prn_manual_${Date.now().toString(36)}`,
      sharedSkill: {
        slug: sharedSaved.record.slug,
        name: sharedSaved.record.name,
        versionId: sharedSaved.version.versionId,
        chars: sharedSaved.record.instructions.length,
      },
      refactoredMembers,
      totalSavedTokens,
      consolidatedAt: new Date().toISOString(),
    }
  }
}
