/**
 * R206 (L7): the recommender lives in the pure `console/src/lib/skill-recommend.ts`
 * module (no Node imports, safe for the Vite browser bundle). The server
 * re-exports it here so MCP tools and the console use one implementation.
 */
import type { SkillRecord } from '../store/skills.js'

export {
  buildLocalSemanticVector,
  buildSkillDocumentText,
  buildSkillMatchReason,
  cosineSimilarity,
  extractConcepts,
  recommendSkill,
  searchSkillsLocalVector,
  type LocalSkillMatch,
  type SkillVectorRecord,
} from '../../../src/lib/skill-recommend.js'

export function approvedVersion(skill: Pick<SkillRecord, 'slug' | 'updatedAt' | 'latestVersion'>, promoted: { slug: string; promotedAt: string | null; skillVersion?: string; skillUpdatedAt?: string }[]): string | null {
  const approval = promoted.find(entry => entry.slug === skill.slug)
  if (!approval?.promotedAt || !skill.latestVersion || !(Date.parse(skill.updatedAt) <= Date.parse(approval.promotedAt))) return null
  if (approval.skillVersion && approval.skillVersion !== skill.latestVersion) return null
  if (approval.skillUpdatedAt && approval.skillUpdatedAt !== skill.updatedAt) return null
  return skill.latestVersion
}
