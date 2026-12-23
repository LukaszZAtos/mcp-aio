/**
 * Stage 18 tests: read-only `GitService.insights()` covering non-repo
 * fallback, worktrees, stashes, annotated tags, churn hotspots, and top
 * contributors.
 *
 * Run from console/:
 *   npx tsx tests/git-insights.test.ts
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { GitService } from '../agent-env-mcp-server/src/git/service.js'

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test Author',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test Author',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
    stdio: 'pipe',
  })
}

async function run(): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-stage18-'))
  try {
    // 1. Non-repo fallback
    const plainCfg: Config = { ...config, workspaceDir: root, extraWorkspaceRoots: [] }
    const plainGit = new GitService(plainCfg)
    const emptyReport = await plainGit.insights()
    assert.equal(emptyReport.isRepo, false)
    assert.equal(emptyReport.worktrees.length, 0)
    assert.equal(emptyReport.stashCount, 0)

    // 2. Real temporary git repo with commits, tag, stash, and second worktree
    const repoDir = join(root, 'repo')
    const wtDir = join(root, 'repo-wt')
    await (await import('node:fs/promises')).mkdir(repoDir, { recursive: true })
    git(repoDir, ['init', '-b', 'main'])
    await writeFile(join(repoDir, 'hot.ts'), 'export const v = 1\n', 'utf8')
    await writeFile(join(repoDir, 'once.ts'), 'export const a = 1\n', 'utf8')
    git(repoDir, ['add', '-A'])
    git(repoDir, ['commit', '-m', 'init'])

    await writeFile(join(repoDir, 'hot.ts'), 'export const v = 2\n', 'utf8')
    git(repoDir, ['add', 'hot.ts'])
    git(repoDir, ['commit', '-m', 'bump v2'])

    await writeFile(join(repoDir, 'hot.ts'), 'export const v = 3\n', 'utf8')
    git(repoDir, ['add', 'hot.ts'])
    git(repoDir, ['commit', '-m', 'bump v3'])

    git(repoDir, ['tag', '-a', 'v1.0.0', '-m', 'First release'])

    await writeFile(join(repoDir, 'hot.ts'), 'export const v = 4\n', 'utf8')
    git(repoDir, ['stash', 'push', '-m', 'wip change'])

    git(repoDir, ['worktree', 'add', '-b', 'feature/wt', wtDir])

    const repoGit = new GitService({ ...config, workspaceDir: repoDir, extraWorkspaceRoots: [] })
    const report = await repoGit.insights({ maxCommits: 50 })
    assert.equal(report.isRepo, true)
    assert.equal(report.worktrees.length, 2)
    assert.equal(report.stashCount, 1)
    assert.match(report.stashes[0]?.message ?? '', /wip change/)
    assert.equal(report.tags[0]?.name, 'v1.0.0')
    assert.equal(report.analyzedCommits, 3)
    assert.equal(report.hotspots[0]?.path, 'hot.ts')
    assert.equal(report.hotspots[0]?.touches, 3)
    assert.equal(report.contributors[0]?.name, 'Test Author')
    assert.equal(report.contributors[0]?.commits, 3)
  } finally {
    await rm(root, { recursive: true, force: true })
  }

  console.log('PASS git-insights tests (non-repo fallback, worktrees, stash, tags, hotspots, contributors)')
}

await run()
