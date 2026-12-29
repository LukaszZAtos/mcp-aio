// Locale-aware words for seeded demo rows and product records.
//
// The stores keep their seed rows, while the console API asks for a language.
// This module translates on the way out, in the single place every route uses
// (`sendRedactedJson`):
//   - product records (role/tool bundles, playbooks, registry entries, sample
//     handoff and grounder) are matched by id/slug and translated in all six
//     languages from `product-i18n.ts`;
//   - legacy seeded strings are translated by exact text or known fragment,
//     with English as the fallback for languages that have no translated row;
//   - user/agent data (Blackboard slots, memory notes, logs) is not in any
//     table and is returned as-is.
//
// A request in Polish keeps Polish seeded text; product records still receive
// their Polish catalogue text even when the stored row was seeded in English.

import {
  PRODUCT_BUNDLES,
  PRODUCT_BUNDLE_IDS,
  PRODUCT_GROUNDERS,
  PRODUCT_HANDOFF_CAPSULES,
  PRODUCT_PLAYBOOKS,
  PRODUCT_PLAYBOOK_IDS,
  PRODUCT_STATUS_LABELS,
  PRODUCT_UNIVERSAL_SKILL_IDS,
  PRODUCT_UNIVERSAL_SKILLS,
  pickProductText,
  resolveProductKey,
} from './product-i18n.js'

export type SeedLang = 'pl' | 'en' | 'de' | 'es' | 'uk' | 'fr'

import { readFileSync } from 'node:fs'
interface SeedData {
  ENGLISH: Record<string, string>
  MEMORY_EN: Record<string, string>
  FALLBACK_EN: Record<string, string>
  LEGACY_FRAGMENTS: Array<[string, string]>
  PATTERNS: Array<{ source: string; flags: string; english: string }>
}
const SEED_DATA = JSON.parse(readFileSync(new URL('./seed-lang-data.json', import.meta.url), 'utf8')) as SeedData
const ENGLISH = SEED_DATA.ENGLISH
const MEMORY_EN = SEED_DATA.MEMORY_EN
const FALLBACK_EN = SEED_DATA.FALLBACK_EN
const LEGACY_FRAGMENTS = SEED_DATA.LEGACY_FRAGMENTS
const PATTERNS: Array<[RegExp, string]> = SEED_DATA.PATTERNS.map((item) => [new RegExp(item.source, item.flags), item.english])

const lookup = (text: string, lang: SeedLang = 'en'): string => {
  const status = PRODUCT_STATUS_LABELS[text]
  if (status && lang !== 'pl') return pickProductText(status, lang)
  const exact = ENGLISH[text] ?? MEMORY_EN[text] ?? FALLBACK_EN[text]
  if (exact) return exact
  for (const [pattern, english] of PATTERNS) {
    const match = pattern.exec(text)
    if (match) return english.replace(/\{0\}/g, match[1] ?? '')
  }
  // A short preview cut from a seeded string (`value.slice(0, 180)`) keeps the
  // start of the text, so the English is cut the same way.
  for (const table of [ENGLISH, MEMORY_EN, FALLBACK_EN]) {
    for (const [polish, english] of Object.entries(table)) {
      if (polish.length > text.length && polish.startsWith(text)) {
        const cut = english.slice(0, text.length)
        const space = cut.lastIndexOf(' ')
        return space > 20 ? `${cut.slice(0, space)}…` : cut
      }
    }
  }
  return text
}

type RenameMap = Map<string, string>

function rememberRename(renames: RenameMap, from: unknown, to: string): void {
  if (typeof from !== 'string' || !from || from === to) return
  renames.set(from, to)
}

function collectRenames(value: unknown, lang: SeedLang, renames: RenameMap): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRenames(item, lang, renames)
    return
  }
  if (!value || typeof value !== 'object') return
  const obj = value as Record<string, unknown>
  const bundleKey = resolveProductKey(obj, PRODUCT_BUNDLES, PRODUCT_BUNDLE_IDS)
  if (bundleKey) {
    const t = PRODUCT_BUNDLES[bundleKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
    rememberRename(renames, obj.targetRole, pickProductText(t.targetRole, lang))
  }
  const playbookKey = resolveProductKey(obj, PRODUCT_PLAYBOOKS, PRODUCT_PLAYBOOK_IDS)
  if (playbookKey) {
    const t = PRODUCT_PLAYBOOKS[playbookKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
    rememberRename(renames, obj.targetRole, pickProductText(t.targetRole, lang))
    if (Array.isArray(obj.steps)) {
      const steps = obj.steps as Array<Record<string, unknown>>
      steps.forEach((step, index) => {
        const tr = t.steps[index]
        if (tr) rememberRename(renames, step.title, pickProductText(tr.title, lang))
      })
    }
  }
  const universalKey = resolveProductKey(obj, PRODUCT_UNIVERSAL_SKILLS, PRODUCT_UNIVERSAL_SKILL_IDS)
  if (universalKey) {
    const t = PRODUCT_UNIVERSAL_SKILLS[universalKey]!
    rememberRename(renames, obj.name, pickProductText(t.name, lang))
  }
  const handoffKey = typeof obj.id === 'string' ? (PRODUCT_HANDOFF_CAPSULES[obj.id] ? obj.id : null) : null
  if (handoffKey) {
    const t = PRODUCT_HANDOFF_CAPSULES[handoffKey]!
    rememberRename(renames, obj.taskTitle, pickProductText(t.taskTitle, lang))
    rememberRename(renames, obj.fromAgentRole, pickProductText(t.fromAgentRole, lang))
    rememberRename(renames, obj.toAgentRole, pickProductText(t.toAgentRole, lang))
  }
  const grounderKey = resolveProductKey(obj, PRODUCT_GROUNDERS)
  if (grounderKey) {
    const t = PRODUCT_GROUNDERS[grounderKey]!
    rememberRename(renames, obj.title, pickProductText(t.title, lang))
  }
  for (const item of Object.values(obj)) collectRenames(item, lang, renames)
}

function applyProductOverride(
  source: Record<string, unknown>,
  out: Record<string, unknown>,
  lang: SeedLang,
): void {
  const bundleKey = resolveProductKey(source, PRODUCT_BUNDLES, PRODUCT_BUNDLE_IDS)
  if (bundleKey) {
    const t = PRODUCT_BUNDLES[bundleKey]!
    out.name = pickProductText(t.name, lang)
    out.targetRole = pickProductText(t.targetRole, lang)
    out.description = pickProductText(t.description, lang)
    out.readinessChecklist = t.readinessChecklist.map((item) => pickProductText(item, lang))
  }
  const playbookKey = resolveProductKey(source, PRODUCT_PLAYBOOKS, PRODUCT_PLAYBOOK_IDS)
  if (playbookKey) {
    const t = PRODUCT_PLAYBOOKS[playbookKey]!
    out.name = pickProductText(t.name, lang)
    out.description = pickProductText(t.description, lang)
    out.targetRole = pickProductText(t.targetRole, lang)
    if (Array.isArray(out.steps)) {
      out.steps = (out.steps as Array<Record<string, unknown>>).map((step, index) => {
        const order = typeof step.stepOrder === 'number' ? step.stepOrder - 1 : index
        const tr = t.steps[order] ?? t.steps[index]
        if (!tr) return step
        return {
          ...step,
          title: pickProductText(tr.title, lang),
          purpose: pickProductText(tr.purpose, lang),
        }
      })
    }
  }
  const universalKey = resolveProductKey(source, PRODUCT_UNIVERSAL_SKILLS, PRODUCT_UNIVERSAL_SKILL_IDS)
  if (universalKey) {
    const t = PRODUCT_UNIVERSAL_SKILLS[universalKey]!
    out.name = pickProductText(t.name, lang)
    out.description = pickProductText(t.description, lang)
    if (Array.isArray(out.versions)) {
      out.versions = (out.versions as Array<Record<string, unknown>>).map((version) => {
        if (version.versionNumber === 1 || version.versionId === 'v1') {
          return { ...version, changelog: pickProductText(t.initialChangelog, lang) }
        }
        return version
      })
    }
  }
  const handoffKey = typeof source.id === 'string' ? (PRODUCT_HANDOFF_CAPSULES[source.id] ? source.id : null) : null
  if (handoffKey) {
    const t = PRODUCT_HANDOFF_CAPSULES[handoffKey]!
    out.taskTitle = pickProductText(t.taskTitle, lang)
    out.fromAgentRole = pickProductText(t.fromAgentRole, lang)
    out.toAgentRole = pickProductText(t.toAgentRole, lang)
    out.executiveSummary = pickProductText(t.executiveSummary, lang)
    out.completedDeliverables = t.completedDeliverables.map((item) => pickProductText(item, lang))
    out.nextStepChecklist = t.nextStepChecklist.map((item) => pickProductText(item, lang))
  }
  const grounderKey = resolveProductKey(source, PRODUCT_GROUNDERS)
  if (grounderKey) {
    const t = PRODUCT_GROUNDERS[grounderKey]!
    out.title = pickProductText(t.title, lang)
  }
}

function localizeString(text: string, lang: SeedLang, renames: RenameMap): string {
  let out = text
  if (lang !== 'pl') {
    out = lookup(out, lang)
    for (const [from, to] of LEGACY_FRAGMENTS) {
      if (out.includes(from)) out = out.split(from).join(to)
    }
  }
  for (const [from, to] of renames) {
    if (out.includes(from)) out = out.split(from).join(to)
  }
  return out
}

function localizeNode(value: unknown, lang: SeedLang, renames: RenameMap): unknown {
  if (typeof value === 'string') return localizeString(value, lang, renames)
  if (Array.isArray(value)) return value.map((item) => localizeNode(item, lang, renames))
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(source)) {
      out[key] = localizeNode(item, lang, renames)
    }
    applyProductOverride(source, out, lang)
    return out
  }
  return value
}

/**
 * A copy of `value` with product records translated by id/slug and seeded
 * Polish strings translated (English fallback for languages without a row).
 * Objects, arrays and primitive fields are walked recursively.
 */
export function localizeSeed<T>(value: T, lang: SeedLang): T {
  const renames: RenameMap = new Map()
  collectRenames(value, lang, renames)
  return localizeNode(value, lang, renames) as T
}

/** The localized text for one seeded string, for code that needs a single value. */
export function seedText(text: string, lang: SeedLang): string {
  if (lang === 'pl') return text
  return lookup(text, lang)
}
