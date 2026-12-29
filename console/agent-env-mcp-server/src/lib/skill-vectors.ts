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


export { approvedVersion } from './skill-approval.js'
