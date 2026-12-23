/**
 * Stage 27 tests: Conventional Commits release-notes generator
 * (`GitService.releaseNotes()`) and SPDX license compliance audit
 * (`auditWorkspaceLicenses()`).
 *
 * Run from console/:
 *   npx tsx tests/release-notes-and-licenses.test.ts
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { GitService } from '../agent-env-mcp-server/src/git/service.js'
import { auditWorkspaceLicenses, classifySpdxLicense } from '../agent-env-mcp-server/src/lib/license-audit.js'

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
  assert.equal(classifySpdxLicense('MIT'), 'permissive')
  assert.equal(classifySpdxLicense('Apache-2.0'), 'permissive')
  assert.equal(classifySpdxLicense('MPL-2.0'), 'weak_copyleft')
  assert.equal(classifySpdxLicense('GPL-3.0-only'), 'strong_copyleft')
  assert.equal(classifySpdxLicense(null), 'unknown')

  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-stage27-'))
  try {
    // 1. Non-repo fallback
    const plainGit = new GitService({ ...config, workspaceDir: root, extraWorkspaceRoots: [] })
    const nonRepo = await plainGit.releaseNotes()
    assert.equal(nonRepo.isRepo, false)

    // 2. Real git repo with tag + Conventional Commits
    const repoDir = join(root, 'repo')
    await mkdir(repoDir, { recursive: true })
    git(repoDir, ['init', '-b', 'main'])
    await writeFile(join(repoDir, 'a.txt'), 'v1\n', 'utf8')
    git(repoDir, ['add', '-A'])
    git(repoDir, ['commit', '-m', 'chore: initial release'])
    git(repoDir, ['tag', 'v0.1.0'])

    await writeFile(join(repoDir, 'a.txt'), 'v2\n', 'utf8')
    git(repoDir, ['add', 'a.txt'])
    git(repoDir, ['commit', '-m', 'feat: add search mode'])

    await writeFile(join(repoDir, 'a.txt'), 'v3\n', 'utf8')
    git(repoDir, ['add', 'a.txt'])
    git(repoDir, ['commit', '-m', 'fix(auth): handle expired token'])

    await writeFile(join(repoDir, 'a.txt'), 'v4\n', 'utf8')
    git(repoDir, ['add', 'a.txt'])
    git(repoDir, ['commit', '-m', 'feat!: rename config key'])

    await writeFile(join(repoDir, 'a.txt'), 'v5\n', 'utf8')
    git(repoDir, ['add', 'a.txt'])
    git(repoDir, ['commit', '-m', 'docs: update README'])

    const repoGit = new GitService({ ...config, workspaceDir: repoDir, extraWorkspaceRoots: [] })
    const notes = await repoGit.releaseNotes()
    assert.equal(notes.isRepo, true)
    assert.equal(notes.since, 'v0.1.0')
    assert.equal(notes.commitCount, 4)
    assert.equal(notes.breakingCount, 1)
    assert.equal(notes.sections['Breaking Changes']?.length, 1)
    assert.equal(notes.sections.Features?.length, 2)
    assert.equal(notes.sections['Bug Fixes']?.length, 1)
    assert.equal(notes.sections.Documentation?.length, 1)
    assert.match(notes.markdown, /# Release Notes \(since v0\.1\.0\)/)
    assert.match(notes.markdown, /## Breaking Changes/)

    // Invalid ref must be rejected
    await assert.rejects(() => repoGit.releaseNotes({ since: '--exec=evil' }))

    // 3. License compliance audit
    const licDir = join(root, 'lic')
    await mkdir(licDir, { recursive: true })
    await writeFile(
      join(licDir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        license: 'MIT',
        dependencies: { p1: '1.0.0', p2: '1.0.0', p3: '1.0.0', p4: '1.0.0' },
      }),
      'utf8',
    )
    await writeFile(
      join(licDir, 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          'node_modules/p1': { license: 'MIT' },
          'node_modules/p2': { license: 'MPL-2.0' },
          'node_modules/p3': { license: 'GPL-3.0-only' },
        },
      }),
      'utf8',
    )
    const testCfg: Config = { ...config, workspaceDir: licDir, extraWorkspaceRoots: [] }
    const audit = await auditWorkspaceLicenses(testCfg, { path: '.' })
    assert.equal(audit.ok, true)
    assert.equal(audit.projectLicense, 'MIT')
    assert.equal(audit.summary.permissive, 1)
    assert.equal(audit.summary.weakCopyleft, 1)
    assert.equal(audit.summary.strongCopyleft, 1)
    assert.equal(audit.summary.unknown, 1)
    assert.equal(audit.copyleftPackages.length, 2)
    assert.equal(audit.unknownPackages.length, 1)

    await assert.rejects(() => auditWorkspaceLicenses(testCfg, { path: '../etc' }))
  } finally {
    await rm(root, { recursive: true, force: true })
  }

  console.log('PASS release-notes-and-licenses tests (Conventional Commits, auto-tag, ref guard, SPDX license audit)')
}

await run()
