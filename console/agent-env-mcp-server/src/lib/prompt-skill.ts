import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import { approvedVersion } from './skill-approval.js'
import { recommendSkill } from './skill-vectors.js'

export async function resolvePromptSkill(
  stores: { skills: SkillStore; skillGate: SkillGateService },
  input: { prompt: string; skillSlug?: string | null; skillVersion?: string | null; autoSelectSkill?: boolean },
): Promise<{ slug: string; name: string; version: string; similarityPct: number } | null> {
  if (input.skillSlug) {
    const skill = await stores.skills.read(input.skillSlug)
    if (!skill || skill.slug !== input.skillSlug) return null
    const version = input.skillVersion
      ? (await stores.skills.getVersion(skill.slug, input.skillVersion, { readOnly: true }))?.versionId
      : skill.latestVersion
    return version ? { slug: skill.slug, name: skill.name, version, similarityPct: 100 } : null
  }
  if (input.autoSelectSkill === false || input.skillVersion) return null
  // Use the same metadata and approval rules as the Dojo run endpoint.
  const skills = (await stores.skills.list()).map(skill => ({ ...skill, instructions: '' }))
  const hit = recommendSkill(skills, input.prompt)
  if (!hit) return null
  const version = approvedVersion(hit.skill, (await stores.skillGate.report()).promoted)
  return version ? { slug: hit.skill.slug, name: hit.skill.name, version, similarityPct: hit.similarityPct } : null
}
