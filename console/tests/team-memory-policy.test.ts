import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  defaultTeamMemoryRules,
  filterVisibleMemoryRecords,
  TeamMemoryGovernanceStore,
} from '../agent-env-mcp-server/src/lib/team-memory-policy.js'
import { MemoryStore } from '../agent-env-mcp-server/src/store/memory.js'

const tempDir = await mkdtemp(join(tmpdir(), 'team-memory-policy-'))
try {
  const memory = new MemoryStore(join(tempDir, 'memory'))
  await memory.init()
  const governance = new TeamMemoryGovernanceStore(tempDir)

  await memory.set('public/readme', 'Public onboarding guide', ['public'])
  await memory.set('team/sprint', 'Sprint 42 goals', ['team'])
  await memory.set('security/keys', 'Key rotation schedule', ['security'])

  const all = await memory.list()
  const rules = defaultTeamMemoryRules()

  // 1. Three roles see strictly distinct subsets of notes.
  const viewerVisible = filterVisibleMemoryRecords(all, 'viewer', rules).map((r) => r.key).sort()
  const contribVisible = filterVisibleMemoryRecords(all, 'contributor', rules).map((r) => r.key).sort()
  const adminVisible = filterVisibleMemoryRecords(all, 'admin', rules).map((r) => r.key).sort()
  assert.deepEqual(viewerVisible, ['public/readme'])
  assert.deepEqual(contribVisible, ['public/readme', 'team/sprint'])
  assert.deepEqual(adminVisible, ['public/readme', 'security/keys', 'team/sprint'])

  // 2. Viewer write is refused (403).
  const deniedWrite = await governance.proposeChange({
    key: 'team/sprint',
    value: 'Unauthorized edit',
    author: 'readonly-bot',
    authorRole: 'viewer',
    memoryStore: memory,
  })
  assert.equal(deniedWrite.ok, false)
  assert.equal(deniedWrite.statusCode, 403)
  assert.equal(deniedWrite.code, 'forbidden_write')

  // 3. Contributor edit queues a pending proposal without modifying MemoryStore.
  const queued = await governance.proposeChange({
    key: 'team/sprint',
    value: 'Sprint 42 updated goals',
    tags: ['team', 'updated'],
    author: 'alice',
    authorRole: 'contributor',
    reason: 'Added E3 milestone',
    memoryStore: memory,
  })
  assert.equal(queued.ok, true)
  assert.equal(queued.statusCode, 201)
  assert.equal(queued.code, 'review_required')
  assert.ok(queued.proposal)
  assert.equal((await memory.get('team/sprint'))?.value, 'Sprint 42 goals')

  // 4. Self-approval refused (409, including case-spoofed author names), viewer review refused (403), admin approval applies change.
  const selfApprove = await governance.reviewProposal({
    proposalId: queued.proposal.id,
    reviewer: 'alice',
    reviewerRole: 'admin',
    decision: 'approve',
    memoryStore: memory,
  })
  assert.equal(selfApprove.ok, false)
  assert.equal(selfApprove.statusCode, 409)
  assert.equal(selfApprove.code, 'self_approval_forbidden')

  const selfApproveCase = await governance.reviewProposal({
    proposalId: queued.proposal.id,
    reviewer: 'Alice',
    reviewerRole: 'admin',
    decision: 'approve',
    memoryStore: memory,
  })
  assert.equal(selfApproveCase.ok, false)
  assert.equal(selfApproveCase.statusCode, 409)
  assert.equal(selfApproveCase.code, 'self_approval_forbidden')

  const selfApproveUpper = await governance.reviewProposal({
    proposalId: queued.proposal.id,
    reviewer: 'ALICE',
    reviewerRole: 'admin',
    decision: 'approve',
    memoryStore: memory,
  })
  assert.equal(selfApproveUpper.ok, false)
  assert.equal(selfApproveUpper.statusCode, 409)
  assert.equal(selfApproveUpper.code, 'self_approval_forbidden')

  const viewerReview = await governance.reviewProposal({
    proposalId: queued.proposal.id,
    reviewer: 'bob',
    reviewerRole: 'viewer',
    decision: 'approve',
    memoryStore: memory,
  })
  assert.equal(viewerReview.ok, false)
  assert.equal(viewerReview.statusCode, 403)
  assert.equal(viewerReview.code, 'reviewer_role_forbidden')

  const approved = await governance.reviewProposal({
    proposalId: queued.proposal.id,
    reviewer: 'lead',
    reviewerRole: 'admin',
    decision: 'approve',
    comment: 'Looks good',
    memoryStore: memory,
  })
  assert.equal(approved.ok, true)
  assert.equal(approved.code, 'approved')
  assert.equal((await memory.get('team/sprint'))?.value, 'Sprint 42 updated goals')

  // 4b. A proposal reviewed against a note that changed meanwhile is refused
  // with 409 instead of overwriting the newer value.
  const queuedStale = await governance.proposeChange({
    key: 'team/sprint',
    value: 'Stale queued update',
    author: 'dave',
    authorRole: 'contributor',
    memoryStore: memory,
  })
  assert.ok(queuedStale.proposal)
  await memory.set('team/sprint', 'Hotfix written after proposal', ['team'], 'overwrite', { author: 'lead' })
  const staleApproval = await governance.reviewProposal({
    proposalId: queuedStale.proposal.id,
    reviewer: 'lead',
    reviewerRole: 'admin',
    decision: 'approve',
    memoryStore: memory,
  })
  assert.equal(staleApproval.ok, false)
  assert.equal(staleApproval.statusCode, 409)
  assert.equal(staleApproval.code, 'proposal_base_changed')
  assert.equal((await memory.get('team/sprint'))?.value, 'Hotfix written after proposal')
  const staleStillPending = (await governance.listProposals('pending')).find((p) => p.id === queuedStale.proposal!.id)
  assert.ok(staleStillPending, 'stale proposal stays pending so the author can re-queue it')
  const staleRejected = await governance.reviewProposal({
    proposalId: queuedStale.proposal.id,
    reviewer: 'lead',
    reviewerRole: 'admin',
    decision: 'reject',
    comment: 'Base changed, please re-queue',
    memoryStore: memory,
  })
  assert.equal(staleRejected.ok, true)
  assert.equal(staleRejected.code, 'rejected')

  // 5. Rejecting a second proposal leaves MemoryStore untouched.
  await memory.set('team/sprint', 'Sprint 42 updated goals', ['team', 'updated'], 'overwrite', { author: 'lead' })
  const queued2 = await governance.proposeChange({
    key: 'team/sprint',
    value: 'Bad update',
    author: 'carol',
    authorRole: 'contributor',
    memoryStore: memory,
  })
  assert.ok(queued2.proposal)
  const rejected = await governance.reviewProposal({
    proposalId: queued2.proposal.id,
    reviewer: 'lead',
    reviewerRole: 'admin',
    decision: 'reject',
    comment: 'Not aligned',
    memoryStore: memory,
  })
  assert.equal(rejected.ok, true)
  assert.equal(rejected.code, 'rejected')
  assert.equal((await memory.get('team/sprint'))?.value, 'Sprint 42 updated goals')

  // 6. setRules validates visibility, roles, and duplicate prefixes.
  await assert.rejects(
    () =>
      governance.setRules([
        {
          prefix: 'team/',
          visibility: 'secret' as 'team',
          readableRoles: ['admin'],
          writableRoles: ['admin'],
          requireReviewForRoles: [],
          reviewerRoles: ['admin'],
          allowSelfApproval: false,
        },
      ]),
    /visibility/i,
  )
  await assert.rejects(
    () =>
      governance.setRules([
        {
          prefix: 'team/',
          visibility: 'team',
          readableRoles: ['superadmin' as 'admin'],
          writableRoles: ['admin'],
          requireReviewForRoles: [],
          reviewerRoles: ['admin'],
          allowSelfApproval: false,
        },
      ]),
    /role/i,
  )
  await assert.rejects(
    () =>
      governance.setRules([
        {
          prefix: 'team/',
          visibility: 'team',
          readableRoles: ['admin'],
          writableRoles: ['admin'],
          requireReviewForRoles: [],
          reviewerRoles: ['admin'],
          allowSelfApproval: false,
        },
        {
          prefix: 'team/',
          visibility: 'public',
          readableRoles: ['viewer'],
          writableRoles: ['admin'],
          requireReviewForRoles: [],
          reviewerRoles: ['admin'],
          allowSelfApproval: false,
        },
      ]),
    /duplicate/i,
  )

  const snap = await governance.snapshot()
  assert.equal(snap.counts.approved, 1)
  assert.equal(snap.counts.rejected, 2)
  assert.equal(snap.counts.pending, 0)

  console.log('PASS team-memory-policy tests (3-role visibility isolation, viewer 403, review queue, case-insensitive self-approval 409, stale-base 409, rule validation, approve/reject lifecycle)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
