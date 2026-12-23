import assert from 'node:assert/strict'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  buildClientCompatibilityReport,
  exportSanitizedSettings,
  runPostUpdateSelfDiagnostics,
} from '../agent-env-mcp-server/src/lib/operator-export.js'

// 1. Secret-free settings export passes self-audit and strips host paths.
const clean = exportSanitizedSettings({
  version: '0.1.75',
  config: baseConfig,
  projects: [{ projectId: 'proj_abc123def456', alias: 'demo', isPrimary: true, state: 'detected' }],
  sources: [
    {
      id: 'skills-sh',
      kind: 'skills-sh',
      label: 'skills.sh',
      target: 'skills.sh',
      path: '',
      ref: 'main',
      builtin: true,
      lastSyncAt: '2026-12-23T12:00:00Z',
      lastError: null,
    },
  ],
  tokens: [
    {
      id: 'tok_1',
      label: 'codex',
      role: 'agent',
      scopes: ['memory:read'],
      mcpProfile: 'coding',
      mcpAllowedGroups: null,
      defaultSessionId: null,
      agentId: null,
      prefix: 'aenv_xxxx',
      createdAt: '2026-12-23T12:00:00Z',
      expiresAt: null,
      lastUsedAt: null,
      uses: 3,
      revokedAt: null,
      dpopJkt: null,
      expired: false,
      active: true,
    },
  ],
  autoUpdate: { enabled: true, branch: 'main', currentSha: 'a'.repeat(40), lastResult: 'success' },
})
assert.equal(clean.secretFreeVerified, true)
assert.equal(clean.secretFindingsCount, 0)
assert.equal(JSON.stringify(clean).includes('aenv_xxxx'), false)
assert.equal(JSON.stringify(clean).includes(baseConfig.workspaceDir), false)

// 2. Embedded fake secret triggers secretFreeVerified: false.
const fakePat = 'ghp_' + 'A1b2C3d4E5f6'.repeat(3)
const leaky = exportSanitizedSettings({
  version: '0.1.75',
  config: baseConfig,
  projects: [],
  sources: [],
  tokens: [
    {
      ...clean.tokens[0]!,
      label: `bad-${fakePat}`,
      mcpAllowedGroups: null,
      defaultSessionId: null,
      agentId: null,
      prefix: 'aenv_test',
      createdAt: '2026-12-23T12:00:00Z',
      lastUsedAt: null,
      uses: 0,
      revokedAt: null,
      dpopJkt: null,
      role: 'agent',
      scopes: ['memory:read'],
      mcpProfile: 'coding',
      active: true,
    },
  ],
  autoUpdate: null,
})
assert.equal(leaky.secretFreeVerified, false)
assert.ok(leaky.secretFindingsCount > 0)

// 3. Post-update self-diagnostics: `not_run` MUST result in `incomplete`, never `healthy`.
const incomplete = await runPostUpdateSelfDiagnostics({
  version: '0.1.75',
  autoUpdate: null,
  checks: [
    { id: 'c1', label: 'Store ok', run: async () => ({ ok: true, detail: 'ok' }) },
    { id: 'c2', label: 'Optional CLI', enabled: false, run: async () => ({ ok: true, detail: 'ok' }) },
  ],
})
assert.equal(incomplete.counts.passed, 1)
assert.equal(incomplete.counts.not_run, 1)
assert.equal(incomplete.overall, 'incomplete')

const degraded = await runPostUpdateSelfDiagnostics({
  version: '0.1.75',
  autoUpdate: null,
  checks: [
    { id: 'c1', label: 'Boom', run: async () => ({ ok: false, detail: 'broken' }) },
    { id: 'c2', label: 'Skipped', enabled: false, skipReason: 'disabled', run: async () => ({ ok: true, detail: 'ok' }) },
  ],
})
assert.equal(degraded.counts.failed, 1)
assert.equal(degraded.counts.skipped, 1)
assert.equal(degraded.overall, 'degraded')

// 4. Client compatibility report includes claude-code and codex as primary pilot clients.
const compat = buildClientCompatibilityReport({ version: '0.1.75' })
assert.ok(compat.summary.totalHosts > 0)
assert.equal(compat.hosts[0]!.pilotPrimary, true)
assert.ok(compat.hosts.some((h) => h.host === 'claude-code'))
assert.ok(compat.hosts.some((h) => h.host === 'codex'))
assert.ok(compat.matrixCheckedAt)

console.log('PASS operator-export-and-compat tests (secret-free export, not_run!=passed, client compat matrix)')
