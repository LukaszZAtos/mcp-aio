import { readFileSync } from 'node:fs'
// i18n-data: locale-aware product text for server-side seeds and demo records.
// Seeded product records (role/tool bundles, playbooks, universal registry
// entries, the sample handoff capsule and the sample multimodal grounder) are
// fetched by id or slug and translated on the API boundary. User/agent records
// (Blackboard slots, memory notes, logs, handoff text created by an agent) are
// not in these tables and stay untouched.

export const PRODUCT_LANGS = ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const

export type ProductLang = (typeof PRODUCT_LANGS)[number]

export type LocalizedText = Record<ProductLang, string>

export interface ProductBundleTranslation {
  name: LocalizedText
  targetRole: LocalizedText
  description: LocalizedText
  readinessChecklist: LocalizedText[]
}

export interface ProductPlaybookStepTranslation {
  title: LocalizedText
  purpose: LocalizedText
}

export interface ProductPlaybookTranslation {
  name: LocalizedText
  description: LocalizedText
  targetRole: LocalizedText
  steps: ProductPlaybookStepTranslation[]
}

export interface ProductUniversalSkillTranslation {
  name: LocalizedText
  description: LocalizedText
  initialChangelog: LocalizedText
}

export interface ProductHandoffTranslation {
  taskTitle: LocalizedText
  fromAgentRole: LocalizedText
  toAgentRole: LocalizedText
  executiveSummary: LocalizedText
  completedDeliverables: LocalizedText[]
  nextStepChecklist: LocalizedText[]
}

interface ProductData {
  PRODUCT_BUNDLES: Record<string, ProductBundleTranslation>
  PRODUCT_PLAYBOOKS: Record<string, ProductPlaybookTranslation>
  PRODUCT_UNIVERSAL_SKILLS: Record<string, ProductUniversalSkillTranslation>
  PRODUCT_HANDOFF_CAPSULES: Record<string, ProductHandoffTranslation>
  PRODUCT_GROUNDERS: Record<string, { title: LocalizedText }>
  PRODUCT_BUNDLE_IDS: Record<string, string>
  PRODUCT_PLAYBOOK_IDS: Record<string, string>
  PRODUCT_UNIVERSAL_SKILL_IDS: Record<string, string>
  PRODUCT_STATUS_LABELS: Record<string, LocalizedText>
  CAPABILITY_STATUS_LABELS: Record<'full' | 'partial' | 'none', LocalizedText>
}

const PRODUCT_DATA = JSON.parse(readFileSync(new URL('./product-i18n-data.json', import.meta.url), 'utf8')) as ProductData
export const PRODUCT_BUNDLES: Record<string, ProductBundleTranslation> = PRODUCT_DATA.PRODUCT_BUNDLES
export const PRODUCT_PLAYBOOKS: Record<string, ProductPlaybookTranslation> = PRODUCT_DATA.PRODUCT_PLAYBOOKS
export const PRODUCT_UNIVERSAL_SKILLS: Record<string, ProductUniversalSkillTranslation> = PRODUCT_DATA.PRODUCT_UNIVERSAL_SKILLS
export const PRODUCT_HANDOFF_CAPSULES: Record<string, ProductHandoffTranslation> = PRODUCT_DATA.PRODUCT_HANDOFF_CAPSULES
export const PRODUCT_GROUNDERS: Record<string, { title: LocalizedText }> = PRODUCT_DATA.PRODUCT_GROUNDERS
export const PRODUCT_BUNDLE_IDS: Record<string, string> = PRODUCT_DATA.PRODUCT_BUNDLE_IDS
export const PRODUCT_PLAYBOOK_IDS: Record<string, string> = PRODUCT_DATA.PRODUCT_PLAYBOOK_IDS
export const PRODUCT_UNIVERSAL_SKILL_IDS: Record<string, string> = PRODUCT_DATA.PRODUCT_UNIVERSAL_SKILL_IDS
export const PRODUCT_STATUS_LABELS: Record<string, LocalizedText> = PRODUCT_DATA.PRODUCT_STATUS_LABELS
export const CAPABILITY_STATUS_LABELS: Record<'full' | 'partial' | 'none', LocalizedText> = PRODUCT_DATA.CAPABILITY_STATUS_LABELS

export function pickProductText(text: LocalizedText, lang: ProductLang): string {
  return text[lang] ?? text.en
}

export function resolveProductKey(
  value: unknown,
  table: Record<string, unknown>,
  aliases: Record<string, string> = {},
): string | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  const slug = typeof entry.slug === 'string' ? entry.slug : ''
  const id = typeof entry.id === 'string' ? entry.id : ''
  if (slug && slug in table) return slug
  if (slug && slug in aliases && aliases[slug]! in table) return aliases[slug]!
  if (id && id in table) return id
  if (id && id in aliases && aliases[id]! in table) return aliases[id]!
  return null
}

// i18n-data-end
