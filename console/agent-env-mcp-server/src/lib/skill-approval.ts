import type { SkillRecord } from '../store/skills.js'

export function approvedVersion(skill: Pick<SkillRecord, 'slug' | 'updatedAt' | 'latestVersion'>, promoted: { slug: string; promotedAt: string | null; skillVersion?: string; skillUpdatedAt?: string }[]): string | null {
  const approval = promoted.find(entry => entry.slug === skill.slug)
  if (!approval?.promotedAt || !skill.latestVersion || !(Date.parse(skill.updatedAt) <= Date.parse(approval.promotedAt))) return null
  if (approval.skillVersion && approval.skillVersion !== skill.latestVersion) return null
  if (approval.skillUpdatedAt && approval.skillUpdatedAt !== skill.updatedAt) return null
  return skill.latestVersion
}
