import { readFileSync } from 'node:fs'
import type { LocalizedText } from './product-i18n.js'

interface UserLanguageCatalog {
  INVALID_ARGUMENTS_TITLE: LocalizedText
  PROJECT_NOT_FOUND: LocalizedText
  FILE_NOT_FOUND: LocalizedText
  READ_ONLY_MESSAGE: LocalizedText
  READ_ONLY_HINT: LocalizedText
  EXACT_CATALOG: Record<string, LocalizedText>
  PHRASE_CATALOG: Array<{ en: string; text: LocalizedText }>
}

const CATALOG = JSON.parse(readFileSync(new URL('./user-language-catalog-data.json', import.meta.url), 'utf8')) as UserLanguageCatalog
export const INVALID_ARGUMENTS_TITLE = CATALOG.INVALID_ARGUMENTS_TITLE
export const PROJECT_NOT_FOUND = CATALOG.PROJECT_NOT_FOUND
export const FILE_NOT_FOUND = CATALOG.FILE_NOT_FOUND
export const READ_ONLY_MESSAGE = CATALOG.READ_ONLY_MESSAGE
export const READ_ONLY_HINT = CATALOG.READ_ONLY_HINT
export const EXACT_CATALOG = CATALOG.EXACT_CATALOG
export const PHRASE_CATALOG = CATALOG.PHRASE_CATALOG
