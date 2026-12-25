/**
 * Read-only workspace Markdown link & heading-anchor validator (`GET /api/code/links`).
 *
 * Pure Node, zero subprocesses, zero network calls, bounded file walk.
 * Checks relative local links and `#heading` anchors while skipping fenced code
 * blocks and external protocols (`http(s):`, `mailto:`, `tel:`, `data:`, `javascript:`).
 */
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'

import type { Config } from '../config.js'
import { resolveInsideReal, walk } from './fsx.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface BrokenLinkFinding {
  file: string
  line: number
  target: string
  reason: 'missing_file' | 'missing_anchor' | 'escapes_workspace'
}

export interface WorkspaceLinksResult {
  ok: true
  cwd: string
  filesChecked: number
  totalLinks: number
  brokenCount: number
  truncated: boolean
  broken: BrokenLinkFinding[]
}

const IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'dist-server', 'build', '.next',
  'target', 'vendor', 'coverage',
])
const MAX_FILES = 300
const MAX_FILE_BYTES = 512 * 1024
const MAX_BROKEN = 200
const EXTERNAL_RE = /^(?:https?:|mailto:|tel:|data:|javascript:|sidecar:|conversation:|file:)/i
const LINE_REF_RE = /^L\d+(?:-L?\d+)?$/i

function safeDecodeAnchor(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function slugifyHeading(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
}

function extractHeadingSlugs(content: string): Set<string> {
  const slugs = new Set<string>()
  const counts = new Map<string, number>()
  let inFence = false
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const m = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (!m) continue
    const base = slugifyHeading(m[1]!)
    if (!base) continue
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    slugs.add(seen === 0 ? base : `${base}-${seen}`)
  }
  return slugs
}

function extractLocalLinks(content: string): Array<{ line: number; target: string }> {
  const links: Array<{ line: number; target: string }> = []
  let inFence = false
  const lines = content.split(/\r?\n/)
  const linkRe = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    linkRe.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = linkRe.exec(line)) !== null) {
      const rawTarget = m[1]!.replace(/^<|>$/g, '').trim()
      if (!rawTarget || EXTERNAL_RE.test(rawTarget)) continue
      links.push({ line: i + 1, target: rawTarget })
    }
  }
  return links
}

export async function validateWorkspaceLinks(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<WorkspaceLinksResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)
  const info = await stat(cwd).catch(() => null)
  if (!info || !info.isDirectory()) {
    throw new Error(`Directory "${relPath}" does not exist inside the workspace.`)
  }

  const entries = await walk(cwd, { limit: MAX_FILES * 4, depth: 8 })
  const mdFiles: Array<{ rel: string; abs: string }> = []
  let truncated = false
  for (const entry of entries) {
    if (entry.type !== 'file') continue
    const norm = entry.path.replace(/\\/g, '/')
    if (norm.split('/').some((p) => IGNORED_DIRS.has(p))) continue
    const ext = extname(norm).toLowerCase()
    if (ext !== '.md' && ext !== '.mdx') continue
    if (entry.size > MAX_FILE_BYTES) continue
    if (mdFiles.length >= MAX_FILES) { truncated = true; break }
    mdFiles.push({ rel: norm, abs: join(cwd, entry.path) })
  }

  const fileContents = new Map<string, string>()
  const headingCache = new Map<string, Set<string>>()
  const getHeadings = (abs: string): Set<string> | null => {
    const cached = headingCache.get(abs)
    if (cached) return cached
    const content = fileContents.get(abs)
    if (content === undefined) return null
    const slugs = extractHeadingSlugs(content)
    headingCache.set(abs, slugs)
    return slugs
  }

  for (const f of mdFiles) {
    try {
      fileContents.set(f.abs, await readFile(f.abs, 'utf8'))
    } catch {
      // Ignore unreadable files.
    }
  }

  const rootAbs = resolve(cwd)
  let totalLinks = 0
  let brokenCount = 0
  const broken: BrokenLinkFinding[] = []

  const addBroken = (finding: BrokenLinkFinding) => {
    brokenCount += 1
    if (broken.length < MAX_BROKEN) broken.push(finding)
    else truncated = true
  }

  for (const f of mdFiles) {
    const content = fileContents.get(f.abs)
    if (content === undefined) continue
    const links = extractLocalLinks(content)
    for (const link of links) {
      totalLinks += 1
      const hashIdx = link.target.indexOf('#')
      const pathPartRaw = hashIdx >= 0 ? link.target.slice(0, hashIdx) : link.target
      const anchorRaw = hashIdx >= 0 ? link.target.slice(hashIdx + 1) : ''
      const pathPart = pathPartRaw.split('?')[0]!
      const anchor = safeDecodeAnchor(anchorRaw).trim()

      // Same-file anchor
      if (!pathPart && anchor) {
        if (LINE_REF_RE.test(anchor)) continue
        const slugs = getHeadings(f.abs)
        if (slugs && !slugs.has(slugifyHeading(anchor))) {
          addBroken({ file: f.rel, line: link.line, target: link.target, reason: 'missing_anchor' })
        }
        continue
      }

      if (!pathPart) continue
      const targetAbs = pathPart.startsWith('/')
        ? resolve(rootAbs, pathPart.replace(/^\/+/, ''))
        : resolve(dirname(f.abs), pathPart)
      const relCheck = relative(rootAbs, targetAbs)
      if (relCheck === '..' || relCheck.startsWith('../') || relCheck.startsWith('..\\')) {
        addBroken({ file: f.rel, line: link.line, target: link.target, reason: 'escapes_workspace' })
        continue
      }
      // Resolve through the symlink-refusing guard so a workspace symlink
      // cannot make the validator read a file outside the allowed root.
      let resolvedTarget: string
      try {
        resolvedTarget = await resolveInsideReal(rootAbs, targetAbs)
      } catch {
        addBroken({ file: f.rel, line: link.line, target: link.target, reason: 'escapes_workspace' })
        continue
      }
      if (!existsSync(resolvedTarget)) {
        addBroken({ file: f.rel, line: link.line, target: link.target, reason: 'missing_file' })
        continue
      }
      if (anchor && !LINE_REF_RE.test(anchor)) {
        const tExt = extname(resolvedTarget).toLowerCase()
        if (tExt === '.md' || tExt === '.mdx') {
          let slugs = getHeadings(resolvedTarget)
          if (!slugs) {
            try {
              const tInfo = await stat(resolvedTarget)
              if (!tInfo.isFile() || tInfo.size > MAX_FILE_BYTES) {
                slugs = null
              } else {
                const tText = await readFile(resolvedTarget, 'utf8')
                fileContents.set(resolvedTarget, tText)
                slugs = getHeadings(resolvedTarget)
              }
            } catch {
              slugs = null
            }
          }
          if (slugs && !slugs.has(slugifyHeading(anchor))) {
            addBroken({ file: f.rel, line: link.line, target: link.target, reason: 'missing_anchor' })
          }
        }
      }
    }
  }

  return {
    ok: true,
    cwd,
    filesChecked: mdFiles.length,
    totalLinks,
    brokenCount,
    truncated,
    broken,
  }
}
