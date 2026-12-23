import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  diagnoseProjectBinding,
  listAllowedProjects,
  verifyWriteBinding,
} from '../src/server/project-binding.js'

const execFileAsync = promisify(execFile)

async function git(cwd: string, args: string[], extraEnv?: Record<string, string>) {
  await execFileAsync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_AUTHOR_DATE: '2026-12-23T12:00:00Z',
      GIT_COMMITTER_DATE: '2026-12-23T12:00:00Z',
      ...extraEnv,
    },
  })
}

const root = await mkdtemp(join(tmpdir(), 'project-binding-'))
const alpha = join(root, 'alpha')
const beta = join(root, 'beta')
try {
  await mkdir(alpha, { recursive: true })
  await writeFile(join(alpha, 'README.md'), 'alpha-beta shared\n', 'utf8')
  await git(alpha, ['init', '-b', 'main'])
  await git(alpha, ['add', 'README.md'])
  await git(alpha, ['commit', '-m', 'init'])
  const { stdout: shaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: alpha })
  const sharedSha = shaOut.trim()

  // Clone alpha into beta so BOTH repos have the exact same HEAD SHA.
  await execFileAsync('git', ['clone', alpha, beta])
  const { stdout: betaShaOut } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: beta })
  assert.equal(betaShaOut.trim(), sharedSha)

  const cfg = {
    ...baseConfig,
    workspaceDir: alpha,
    extraWorkspaceRoots: [beta],
  }
  const writer = {
    tokenId: 'tok_writer',
    label: 'writer',
    role: 'agent',
    scopes: ['memory:read', 'memory:write'],
    mcpProfile: 'coding',
  }
  const reader = {
    tokenId: 'tok_reader',
    label: 'reader',
    role: 'agent',
    scopes: ['memory:read'],
    mcpProfile: 'minimal',
  }

  // 1. Allowlist lists both roots with distinct projectIds and identical SHA.
  const listed = await listAllowedProjects(cfg)
  assert.equal(listed.projects.length, 2)
  const pAlpha = listed.projects.find((p) => p.isPrimary)!
  const pBeta = listed.projects.find((p) => !p.isPrimary)!
  assert.ok(pAlpha && pBeta)
  assert.notEqual(pAlpha.projectId, pBeta.projectId)
  assert.equal(pAlpha.revision, sharedSha)
  assert.equal(pBeta.revision, sharedSha)
  // Never leak raw host absolute paths.
  assert.equal(JSON.stringify(listed).includes(root), false)

  // 2. Bindings are distinct even when SHA matches identically.
  const diagAlpha = await diagnoseProjectBinding({
    config: cfg,
    caller: writer,
    projectId: pAlpha.projectId,
    expectedRevision: sharedSha,
    client: 'codex',
  })
  const diagBeta = await diagnoseProjectBinding({
    config: cfg,
    caller: writer,
    projectId: pBeta.projectId,
    expectedRevision: sharedSha,
    client: 'claude',
  })
  assert.equal(diagAlpha.ready, true)
  assert.equal(diagBeta.ready, true)
  assert.equal(diagAlpha.remediation, null)
  assert.ok(diagAlpha.bindingToken && diagBeta.bindingToken)
  assert.notEqual(diagAlpha.bindingToken, diagBeta.bindingToken)

  // 3. Valid write verification passes for alpha.
  const okAlpha = await verifyWriteBinding({
    config: cfg,
    caller: writer,
    projectId: pAlpha.projectId,
    expectedRevision: sharedSha,
    bindingToken: diagAlpha.bindingToken,
  })
  assert.equal(okAlpha.ok, true)
  assert.equal(okAlpha.reason, 'ok')

  // 4. Cross-project token reuse fails even with identical SHA.
  const cross = await verifyWriteBinding({
    config: cfg,
    caller: writer,
    projectId: pBeta.projectId,
    expectedRevision: sharedSha,
    bindingToken: diagAlpha.bindingToken,
  })
  assert.equal(cross.ok, false)
  assert.equal(cross.reason, 'binding_mismatch')
  assert.ok(cross.remediation)

  // 5. Unknown projectId is refused.
  const unknown = await verifyWriteBinding({
    config: cfg,
    caller: writer,
    projectId: 'proj_000000000000',
  })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.reason, 'project_not_allowed')
  assert.ok(unknown.remediation)

  // 6. Read-only caller is refused for write verification.
  const readOnly = await verifyWriteBinding({
    config: cfg,
    caller: reader,
    projectId: pAlpha.projectId,
    expectedRevision: sharedSha,
  })
  assert.equal(readOnly.ok, false)
  assert.equal(readOnly.reason, 'missing_write_scope')
  assert.ok(readOnly.remediation)

  // 7. Missing tools remediation surfaced during diagnosis.
  const missingTools = await diagnoseProjectBinding({
    config: cfg,
    caller: writer,
    projectId: pAlpha.projectId,
    requiredTools: ['git_log', 'nonexistent_tool'],
    advertisedTools: ['git_log'],
  })
  assert.equal(missingTools.ready, false)
  assert.deepEqual(missingTools.permissions.missingTools, ['nonexistent_tool'])
  assert.ok(missingTools.remediation?.includes('nonexistent_tool'))

  // 8. Mid-session HEAD change invalidates previous binding.
  await writeFile(join(alpha, 'README.md'), 'alpha updated\n', 'utf8')
  await git(alpha, ['add', 'README.md'])
  await git(alpha, ['commit', '-m', 'update'], { GIT_COMMITTER_DATE: '2026-12-23T12:05:00Z' })
  const stale = await verifyWriteBinding({
    config: cfg,
    caller: writer,
    projectId: pAlpha.projectId,
    expectedRevision: sharedSha,
    bindingToken: diagAlpha.bindingToken,
  })
  assert.equal(stale.ok, false)
  assert.equal(stale.reason, 'revision_mismatch')
  assert.ok(stale.remediation)

  console.log('PASS project-binding tests (allowlist, same-SHA cross-project block, HEAD drift, scope/tool remediation)')
} finally {
  await rm(root, { recursive: true, force: true })
}
