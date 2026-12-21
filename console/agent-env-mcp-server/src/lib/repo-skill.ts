/**
 * The repository Agent Skill (`.agents/skills/mcp-aio/SKILL.md`).
 *
 * One canonical file lives in the repository so hosts that scan project skill
 * folders pick it up on launch. The console server publishes the same bytes as
 * `skill://mcp-aio/mcp-aio/SKILL.md` through Skills over MCP, and the server
 * build copies the file next to the bundle so the container image ships it.
 *
 * The path resolver works from source (`tsx`), from the built bundle
 * (`dist-server/`) and from the container (`/app/dist-server`).
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_SKILL_NAME = 'mcp-aio'
export const REPO_SKILL_RELATIVE_PATH = '.agents/skills/mcp-aio/SKILL.md'

const here = dirname(fileURLToPath(import.meta.url))

const CANDIDATES = [
  // Server build copies the skill to dist-server/skills/mcp-aio/SKILL.md.
  join(here, 'skills', REPO_SKILL_NAME, 'SKILL.md'),
  // Source tree: console/agent-env-mcp-server/src/lib -> repository root.
  join(here, '..', '..', '..', '..', REPO_SKILL_RELATIVE_PATH),
  // Built bundle in console/dist-server -> repository root.
  join(here, '..', '..', REPO_SKILL_RELATIVE_PATH),
  // Run from the repository root or from console/.
  join(process.cwd(), REPO_SKILL_RELATIVE_PATH),
  join(process.cwd(), '..', REPO_SKILL_RELATIVE_PATH),
]

function loadRepoSkillMarkdown(): string | null {
  for (const candidate of CANDIDATES) {
    try {
      if (!existsSync(candidate)) continue
      return readFileSync(candidate, 'utf8')
    } catch {
      // Try the next location; a missing skill must not stop the server.
    }
  }
  return null
}

let cached: string | null | undefined

/** Reads the repository skill once; returns null when no copy is found. */
export function readRepoSkillMarkdown(): string | null {
  if (cached === undefined) cached = loadRepoSkillMarkdown()
  return cached
}

function frontmatterValue(markdown: string, key: string): string | null {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown)
  if (!block) return null
  const line = block[1]!.split(/\r?\n/).find((item) => item.trimStart().startsWith(`${key}:`))
  if (!line) return null
  const raw = line.slice(line.indexOf(':') + 1).trim()
  if (!raw) return null
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return JSON.parse(raw) as string
    } catch {
      return raw.slice(1, -1)
    }
  }
  return raw
}

/** Frontmatter description of the repository skill, or a short fallback. */
export function repoSkillDescription(): string {
  const markdown = readRepoSkillMarkdown()
  const description = markdown ? frontmatterValue(markdown, 'description') : null
  return description ?? 'MCP AIO agent skill: connect, discover tools, call tools and save learning.'
}
