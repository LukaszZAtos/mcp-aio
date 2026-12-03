import { join } from 'node:path'

import type { Config } from '../config.js'
import { runCommand } from '../lib/exec.js'
import { ensureDir, pathExists, readTextFile, removeTree, walk } from '../lib/fsx.js'
import { splitFrontmatter } from '../store/skills.js'
import type { CatalogEntry, RemoteSkill, SourceRecord } from './types.js'

/** Single-quote for the shell, so a repository URL can never become a command. */
function quote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

const ALLOWED = /^(https?:\/\/|git@|ssh:\/\/|git:\/\/|file:\/\/)/
const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|out|vendor)(\/|$)/

export function assertGitTarget(target: string): string {
  const cleaned = target.trim()
  if (!ALLOWED.test(cleaned) || /\s/.test(cleaned)) {
    throw new Error(
      `"${target}" is not a git URL. Use https://, git@host:owner/repo, ssh://, git:// or file:// — the clone runs as a plain git command.`,
    )
  }
  return cleaned
}

async function git(args: string, cwd: string, config: Config): Promise<void> {
  const outcome = await runCommand({
    command: `git ${args}`,
    cwd,
    shell: config.shell,
    timeoutMs: Math.min(config.fetchTimeoutMs * 3, 180_000),
    env: {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: cwd,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: 'echo',
      ...(process.env.GIT_SSH_COMMAND ? { GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND } : {}),
    },
    bufferLimit: 200_000,
  })
  if (outcome.exitCode !== 0) {
    throw new Error(`git ${args.split(' ')[0]} failed (${outcome.exitCode ?? 'no exit code'}): ${(outcome.stderr || outcome.stdout).trim().slice(0, 600)}`)
  }
}

/**
 * Clone or update a repository in the source cache. Shallow, single branch, no
 * terminal prompts: a private repository without credentials fails loudly
 * instead of hanging on a password question.
 */
export async function syncGitRepo(source: SourceRecord, config: Config, workDir: string): Promise<string> {
  const target = assertGitTarget(source.target)
  const repoDir = join(workDir, 'repo')
  await ensureDir(workDir)
  const cloned = await pathExists(join(repoDir, '.git'))
  if (!cloned) {
    await removeTree(repoDir)
    await git(`clone --depth 1 --single-branch ${quote(target)} ${quote(repoDir)}`, workDir, config)
  } else {
    try {
      await git(`-C ${quote(repoDir)} fetch --depth 1 origin HEAD`, repoDir, config)
      await git(`-C ${quote(repoDir)} reset --hard FETCH_HEAD`, repoDir, config)
    } catch (error) {
      await removeTree(repoDir)
      await git(`clone --depth 1 --single-branch ${quote(target)} ${quote(repoDir)}`, workDir, config)
      void error
    }
  }
  return repoDir
}

export async function gitHead(repoDir: string, config: Config): Promise<string | null> {
  const outcome = await runCommand({
    command: `git -C ${quote(repoDir)} rev-parse --short HEAD`,
    cwd: repoDir,
    shell: config.shell,
    timeoutMs: 15_000,
    env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin', HOME: repoDir, GIT_TERMINAL_PROMPT: '0' },
    bufferLimit: 4_000,
  })
  return outcome.exitCode === 0 ? outcome.stdout.trim() || null : null
}

export async function gitCatalog(source: SourceRecord, config: Config, repoDir: string): Promise<CatalogEntry[]> {
  const entries = await walk(repoDir, { limit: 8000, depth: 8 })
  const skillFiles = entries.filter((entry) => entry.type === 'file' && /(^|\/)SKILL\.md$/.test(entry.path) && !SKIP_DIRS.test(entry.path))
  const dirs = skillFiles
    .map((entry) => entry.path.slice(0, entry.path.length - 'SKILL.md'.length).replace(/\/$/, ''))
    .filter((dir) => !source.path || dir === source.path || dir.startsWith(`${source.path.replace(/^\/+|\/+$/g, '')}/`))
    .slice(0, config.sourceMaxSkills)

  const catalog: CatalogEntry[] = []
  for (const dir of dirs) {
    const raw = await readTextFile(join(repoDir, dir, 'SKILL.md'))
    if (raw === null) continue
    const { data } = splitFrontmatter(raw)
    const files = entries
      .filter((entry) => entry.type === 'file' && (dir === '' || entry.path.startsWith(`${dir}/`)))
      .map((entry) => ({ path: dir === '' ? entry.path : entry.path.slice(dir.length + 1), size: entry.size }))
      .filter((file) => file.path !== 'SKILL.md')
    catalog.push({
      name: (data.name || dir.split('/').pop() || source.label).trim(),
      description: (data.description || '').replace(/\s+/g, ' ').trim(),
      path: dir,
      url: source.target,
      provenance: `git:${source.target}/${dir}`,
      files: files.filter((file) => file.size <= 200_000).slice(0, config.sourceMaxFiles),
    })
  }
  return catalog.sort((a, b) => a.name.localeCompare(b.name))
}

export async function gitSkill(source: SourceRecord, repoDir: string, entry: CatalogEntry, config: Config): Promise<RemoteSkill> {
  const raw = await readTextFile(join(repoDir, entry.path, 'SKILL.md'))
  if (raw === null) throw new Error(`${entry.path}/SKILL.md disappeared from the clone; refresh the catalog.`)
  const { body } = splitFrontmatter(raw)
  const files: Record<string, string> = {}
  const skippedFiles: string[] = []
  let budget = 2_000_000
  for (const file of (entry.files ?? []).slice(0, config.sourceMaxFiles)) {
    if (file.size > budget) {
      skippedFiles.push(file.path)
      continue
    }
    const content = await readTextFile(join(repoDir, entry.path, file.path))
    if (content === null) {
      skippedFiles.push(file.path)
      continue
    }
    budget -= content.length
    files[file.path] = content
  }
  return {
    name: entry.name,
    description: entry.description,
    instructions: body.trim(),
    files,
    provenance: entry.provenance,
    sourceUrl: source.target,
    ref: await gitHead(repoDir, config),
    skippedFiles,
  }
}
