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
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_SKILL_NAME = 'mcp-aio'
export const REPO_SKILL_RELATIVE_PATH = '.agents/skills/mcp-aio/SKILL.md'

const here = dirname(fileURLToPath(import.meta.url))

const SKILL_DIR_CANDIDATES = [
  // Server build copies the whole skill folder to dist-server/skills/mcp-aio/.
  join(here, 'skills', REPO_SKILL_NAME),
  // Source tree: console/agent-env-mcp-server/src/lib -> repository root.
  join(here, '..', '..', '..', '..', '.agents', 'skills', REPO_SKILL_NAME),
  // Built bundle in console/dist-server -> repository root.
  join(here, '..', '..', '.agents', 'skills', REPO_SKILL_NAME),
  // Run from the repository root or from console/.
  join(process.cwd(), '.agents', 'skills', REPO_SKILL_NAME),
  join(process.cwd(), '..', '.agents', 'skills', REPO_SKILL_NAME),
]

const MAX_REPO_SKILL_FILES = 200
const MAX_REPO_SKILL_FILE_BYTES = 512 * 1024
const MAX_REPO_SKILL_TOTAL_BYTES = 2 * 1024 * 1024

function safeRepoPath(rel: string): boolean {
  if (!rel || rel.includes('\\') || rel.startsWith('/')) return false
  const parts = rel.split('/')
  return parts.every((part) => part && part !== '.' && part !== '..')
}

function readSkillFolder(root: string): Record<string, string> | null {
  const files: Record<string, string> = {}
  let total = 0
  let count = 0
  const walk = (dir: string, prefix: string): boolean => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return false
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = join(dir, entry.name)
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (!safeRepoPath(rel)) return false
      let stat
      try {
        stat = lstatSync(full)
      } catch {
        return false
      }
      if (stat.isSymbolicLink()) return false
      if (stat.isDirectory()) {
        if (!walk(full, rel)) return false
        continue
      }
      if (!stat.isFile() || stat.size > MAX_REPO_SKILL_FILE_BYTES) return false
      count += 1
      total += stat.size
      if (count > MAX_REPO_SKILL_FILES || total > MAX_REPO_SKILL_TOTAL_BYTES) return false
      try {
        files[rel] = readFileSync(full, 'utf8')
      } catch {
        return false
      }
    }
    return true
  }
  if (!existsSync(join(root, 'SKILL.md')) || !walk(root, '')) return null
  if (!files['SKILL.md']) return null
  const sorted: Record<string, string> = {}
  for (const key of Object.keys(files).sort()) sorted[key] = files[key]!
  return sorted
}

function loadRepoSkillFiles(): Record<string, string> | null {
  for (const candidate of SKILL_DIR_CANDIDATES) {
    try {
      if (!existsSync(candidate)) continue
      const files = readSkillFolder(candidate)
      if (files) return files
    } catch {
      // Try the next location; a missing skill must not stop the server.
    }
  }
  return null
}

let cached: Record<string, string> | null | undefined

/** All files of the repository skill folder, relative to its root, or null when not found. */
export function readRepoSkillFiles(): Record<string, string> | null {
  if (cached === undefined) cached = loadRepoSkillFiles()
  return cached
}

/** Reads SKILL.md of the repository skill once; returns null when no copy is found. */
export function readRepoSkillMarkdown(): string | null {
  return readRepoSkillFiles()?.['SKILL.md'] ?? null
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
