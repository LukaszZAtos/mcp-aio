/**
 * R83 Skills over MCP (SEP-2640, io.modelcontextprotocol/skills) suite.
 *
 * Covers:
 * - server/discover advertises io.modelcontextprotocol/skills and resources;
 * - skills/list returns only promoted skills and repository playbooks, never
 *   candidates, demoted, rejected or secret-bearing skills;
 * - every manifest entry has sha256 digests and sizes that match the bytes
 *   served by resources/read; skills/get returns the same entry shape;
 * - an unknown skill answers with a hint, not a silent empty result;
 * - a changed file answers SKILL_DIGEST_MISMATCH until skills/get refreshes
 *   the manifest;
 * - no tool is added to tools/list (gateway 5, minimal 22, full 398), so the
 *   gateway token count is unchanged;
 * - the repository playbooks pass the secret scan.
 *
 * Run from console/:
 *   npx tsx tests/skills-extension.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { McpServer } from '@modelcontextprotocol/server'
import { SkillsExtension, skillEntry } from '@modelcontextprotocol/server/ext/skills'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { buildPublishedSkills, containsSecret, playbookSkillMarkdown, SKILLS_MAX_FILES, SKILLS_MAX_TOTAL_BYTES } from '../agent-env-mcp-server/src/lib/skills-extension.js'
import { PLAYBOOKS } from '../agent-env-mcp-server/src/lib/playbooks.js'
import { describeError } from '../agent-env-mcp-server/src/lib/result.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-SKILLSECRETABCDEFGHIJKLMNOPQRSTUV'

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
  }
}

function gateEntry(skill: string, slug: string, status: 'candidate' | 'promoted' | 'demoted' | 'rejected'): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    version: 1,
    skill,
    slug,
    status,
    registeredAt: now,
    updatedAt: now,
    promotedAt: status === 'promoted' ? now : null,
    demotedAt: status === 'demoted' ? now : null,
    rejectedAt: status === 'rejected' ? now : null,
    statusReason: status,
    baseline: { averageCostTokens: 100, source: 'explicit' },
    thresholds: {
      minSuccessfulRuns: 5,
      minSuccessRatePct: 90,
      minConfidenceUpperBoundPct: 80,
      maxCostRatioPct: 100,
      candidateMaxAgeHours: 168,
      maxConsecutiveFailures: 3,
      demoteAfterBadRuns: 2,
      baselineCostTokens: 1200,
    },
    runs: {
      total: status === 'promoted' ? 5 : 0,
      successful: status === 'promoted' ? 5 : 0,
      unsuccessful: 0,
      totalCostTokens: status === 'promoted' ? 500 : 0,
      totalDurationMs: 1000,
      averageCostTokens: 100,
      averageDurationMs: 200,
      consecutiveFailures: 0,
      consecutiveBadRuns: 0,
      cancelledByUser: 0,
      outOfBudget: 0,
    },
    seenRunIds: [],
    recent: [],
    lastRun: null,
  }
}

async function writeSkill(home: string, slug: string, description: string, instructions: string, files: Record<string, string> = {}): Promise<void> {
  const dir = join(home, 'skills', slug)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: ${description}\nupdated: 2020-01-01\n---\n\n${instructions}\n`,
    'utf8',
  )
  for (const [rel, content] of Object.entries(files)) {
    const target = join(dir, rel)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
  }
}

function payloadOf(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

async function main(): Promise<void> {
  // R341 conformance: SkillsExtension must be wired through McpServer `extensions` (SDK 2.6).
  const conformanceEntry = await skillEntry('conformance-skill', {
    'SKILL.md': '---\nname: conformance-skill\ndescription: Conformance skill\n---\n\nConformance body.\n',
  }, { baseUri: 'skill://mcp-aio/' })
  const conformanceSource = () => ({
    list: async () => ({ skills: [conformanceEntry] }),
    get: async (uri: string) => (uri === conformanceEntry.uri ? conformanceEntry : undefined),
    read: async () => undefined,
    listResources: async () => [],
  })
  const conformanceInfo = { name: 'skills-conformance', version: '1.0.0' }
  const skillsExtension = new SkillsExtension({ source: conformanceSource() })
  const conformanceServer = new McpServer(conformanceInfo, { extensions: [skillsExtension] })
  assert.ok(conformanceServer, 'McpServer must accept SkillsExtension in extensions')
  assert.equal(skillsExtension.id, 'io.modelcontextprotocol/skills')
  assert.throws(
    () => new McpServer(conformanceInfo, {
      extensions: [new SkillsExtension({ source: conformanceSource() }), new SkillsExtension({ source: conformanceSource() })],
    }),
    /is listed more than once/,
    'a second skills extension must fail fast as a duplicate extension id',
  )

  // R341: attach() must appear nowhere in any src/ tree.
  const sourceRoots = [
    join(consoleRoot, 'agent-env-mcp-server', 'src'),
    join(consoleRoot, '..', 'agent-env-mcp-server', 'src'),
    join(consoleRoot, 'src'),
    join(consoleRoot, '..', 'src'),
  ]
  const attachHits: string[] = []
  const walkSource = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walkSource(full)
      } else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) {
        const lines = (await readFile(full, 'utf8')).split('\n')
        for (const [index, line] of lines.entries()) {
          if (/\battach\s*\(/.test(line)) {
            attachHits.push(`${full.slice(consoleRoot.length + 1)}:${index + 1}: ${line.trim()}`)
          }
        }
      }
    }
  }
  for (const root of sourceRoots) await walkSource(root)
  assert.deepEqual(attachHits, [], `attach() must not appear in src/:\n${attachHits.join('\n')}`)

  // R206 (L5): an error with an aenv_ token and a stored secret must not reach
  // captured stderr; describeError accepts extraSecrets from the secret store.
  const RAW_AENV_TOKEN = 'aenv_r206logsecretabcdefghijklmnopqrstuvwxyz'
  const STORE_SECRET = 'r206-store-secret-value-9f8e7d6c'
  const captured: string[] = []
  const originalStderrWrite = process.stderr.write.bind(process.stderr)
  process.stderr.write = ((chunk: string | Uint8Array): boolean => {
    captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
    return true
  }) as typeof process.stderr.write
  try {
    const failingDeps = {
      skills: { read: async () => null },
      skillGate: {
        report: async () => {
          throw new Error(`skill gate failed for ${RAW_AENV_TOKEN} using ${STORE_SECRET}`)
        },
      },
    } as unknown as Parameters<typeof buildPublishedSkills>[0]
    const built = await buildPublishedSkills(failingDeps, { includePlaybooks: false, secrets: [STORE_SECRET] })
    assert.equal(built.entries.length, 0)
  } finally {
    process.stderr.write = originalStderrWrite
  }
  const capturedStderr = captured.join('')
  assert.match(capturedStderr, /skills extension: skill gate unreadable/, 'the skill gate failure must still be logged')
  assert.equal(capturedStderr.includes(RAW_AENV_TOKEN), false, 'an aenv_ token must not appear in stderr')
  assert.equal(capturedStderr.includes(STORE_SECRET), false, 'a stored secret must not appear in stderr')
  const described = describeError(new Error(`token ${RAW_AENV_TOKEN} secret ${STORE_SECRET}`), [STORE_SECRET])
  assert.equal(described.includes(RAW_AENV_TOKEN), false, 'describeError must redact aenv_ tokens')
  assert.equal(described.includes(STORE_SECRET), false, 'describeError must redact extraSecrets')

  // A promoted skill extra-file path through a directory symlink must not be read.
  {
    const symlinkHome = join('/tmp', `skills-extension-symlink-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    const recordDir = join(symlinkHome, 'skills', 'linked-skill')
    const outsideDir = join(symlinkHome, 'outside')
    await mkdir(recordDir, { recursive: true })
    await mkdir(outsideDir, { recursive: true })
    await writeFile(join(outsideDir, 'extra.md'), 'OUTSIDE-EXTRA-CONTENT', 'utf8')
    await symlink(outsideDir, join(recordDir, 'linked'))
    const updatedAt = new Date(Date.now() - 60_000).toISOString()
    const promotedAt = new Date().toISOString()
    const record = {
      name: 'Linked Skill',
      slug: 'linked-skill',
      description: 'Skill with a symlinked extra directory',
      instructions: 'Do the linked skill work.',
      updatedAt,
      latestVersion: 'v1',
      files: ['SKILL.md', 'linked/extra.md'],
      dir: recordDir,
    }
    const symlinkDeps = {
      skills: { read: async () => record },
      skillGate: {
        report: async () => ({
          promoted: [{ slug: 'linked-skill', skill: 'linked-skill', promotedAt, skillVersion: 'v1', skillUpdatedAt: updatedAt }],
        }),
      },
    } as unknown as Parameters<typeof buildPublishedSkills>[0]
    try {
      const built = await buildPublishedSkills(symlinkDeps, { includePlaybooks: false })
      assert.equal(built.entries.length, 0, 'promoted skill with symlinked extra directory must be excluded')
    } finally {
      await rm(symlinkHome, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  // Repository playbooks pass the secret scan.
  const playbookDocs = PLAYBOOKS.map((playbook) => playbookSkillMarkdown(playbook))
  for (const [index, doc] of playbookDocs.entries()) {
    assert.equal(containsSecret(doc), false, `playbook ${PLAYBOOKS[index]!.id} must not contain a secret`)
    assert.match(doc, /^---\nname: playbook-[a-z0-9-]+\ndescription: ".*"\n---\n/)
  }
  assert.equal(PLAYBOOKS.length, 6)

  const home = join('/tmp', `skills-extension-test-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })

  await writeSkill(home, 'deploy-checklist', 'Checklist before a deploy', 'Read the release notes, then run the smoke test.', {
    'references/guide.md': 'Use the staged rollout table.',
  })
  const pagedFiles: Record<string, string> = {}
  for (let i = 1; i <= 51; i += 1) pagedFiles[`f${String(i).padStart(2, '0')}.txt`] = `paged file ${i}`
  await writeSkill(home, 'paged-skill', 'A skill with a paged directory', 'Read a paged supporting file.', pagedFiles)
  // R545: SEP-2640 limits are 512 resources and 16 MiB per skill; a skill
  // over either limit is omitted completely, never a truncated manifest.
  assert.equal(SKILLS_MAX_FILES, 512)
  assert.equal(SKILLS_MAX_TOTAL_BYTES, 16 * 1024 * 1024)
  const tooManyFiles: Record<string, string> = {}
  for (let i = 1; i <= 512; i += 1) tooManyFiles[`part-${String(i).padStart(3, '0')}.txt`] = `part ${i}`
  await writeSkill(home, 'over-file-limit', 'Too many files', 'Over 512 files.', tooManyFiles)
  await writeSkill(home, 'over-size-limit', 'Too large', 'Over 16 MiB.')
  await writeFile(join(home, 'skills', 'over-size-limit', 'huge.bin'), Buffer.alloc(16 * 1024 * 1024 + 1, 65))
  await writeSkill(home, 'candidate-skill', 'A candidate that is not promoted yet', 'Candidate body: never published.')
  await writeSkill(home, 'demoted-skill', 'A demoted skill', 'Demoted body: never published.')
  await writeSkill(home, 'rejected-skill', 'A rejected skill', 'Rejected body: never published.')
  await writeSkill(home, 'secret-skill', `Leaked key ${RAW_SECRET}`, `Use the key ${RAW_SECRET} to call the API.`)
  await writeSkill(home, 'secret-extra', 'Clean SKILL.md but a secret extra file', 'Clean instructions.', {
    'references/keys.txt': `token sk-proj-EXTRASECRETABCDEFGHIJKLMNOPQRSTUV`,
  })
  await writeFile(
    join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    [
      gateEntry('Deploy checklist', 'deploy-checklist', 'promoted'),
      gateEntry('Paged skill', 'paged-skill', 'promoted'),
      gateEntry('Candidate skill', 'candidate-skill', 'candidate'),
      gateEntry('Demoted skill', 'demoted-skill', 'demoted'),
      gateEntry('Rejected skill', 'rejected-skill', 'rejected'),
      gateEntry('Secret skill', 'secret-skill', 'promoted'),
      gateEntry('Secret extra', 'secret-extra', 'promoted'),
      gateEntry('Over file limit', 'over-file-limit', 'promoted'),
      gateEntry('Over size limit', 'over-size-limit', 'promoted'),
    ]
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n',
    'utf8',
  )

  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'skills-extension-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'skills-extension-test', role: 'admin', scopes: ['mcp:call', 'mcp:write', 'traces:read'] }),
    })
    const mintedBody = (await minted.json()) as { token?: string }
    assert.ok(mintedBody.token)
    const token = mintedBody.token!

    const rpc = async (
      profile: string,
      method: string,
      params: Record<string, unknown>,
      options: { name?: string } = {},
    ): Promise<{ status: number; result: Record<string, any>; error: Record<string, any> | undefined }> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
      }
      const headerName =
        options.name ??
        (method === 'resources/read' || method === 'resources/directory/read' ? String(params.uri ?? '') : undefined)
      if (headerName) headers['Mcp-Name'] = headerName
      const response = await fetch(`${base}/mcp?profile=${profile}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'skills-extension-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const payload = payloadOf(response.headers.get('content-type') ?? '', await response.text())
      return { status: response.status, result: (payload.result ?? {}) as Record<string, any>, error: payload.error as Record<string, any> | undefined }
    }

    // 1. Discovery advertises the skills extension and resources.
    const discover = await rpc('full', 'server/discover', {})
    const caps = discover.result.capabilities as Record<string, any>
    assert.ok(caps.extensions?.['io.modelcontextprotocol/skills'], 'server/discover must advertise io.modelcontextprotocol/skills')
    assert.equal(
      caps.extensions['io.modelcontextprotocol/skills'].directoryRead,
      true,
      'R476: server/discover must declare skills directoryRead: true',
    )
    assert.ok(caps.resources, 'server/discover must declare resources')
    const templates = await rpc('full', 'resources/templates/list', {})
    assert.equal(templates.status, 200)
    assert.equal(templates.error, undefined, JSON.stringify(templates.error))
    const skillTemplates = ((templates.result.resourceTemplates as Array<Record<string, any>>) ?? [])
      .filter((template) => String(template.uriTemplate ?? '').startsWith('skill://'))
      .map((template) => template.uriTemplate)
    assert.deepEqual(skillTemplates, ['skill://{+path}'], 'exactly one skills resource template must be registered')

    // 2. No tool was added to any profile.
    const listTools = async (profile: string): Promise<Array<{ name: string }>> => {
      const reply = await rpc(profile, 'tools/list', {}, { name: '' })
      assert.equal(reply.status, 200)
      return (reply.result.tools as Array<{ name: string }>) ?? []
    }
    assert.equal((await listTools('gateway')).length, 5, 'gateway stays at 5 tools (four meta-tools and submit_feedback)')
    assert.equal((await listTools('minimal')).length, 22, 'minimal stays at 22 tools')
    assert.equal((await listTools('full')).length, 398, 'full stays at 398 tools')
    const fullNames = (await listTools('full')).map((tool) => tool.name)
    assert.equal(fullNames.includes('skills/list') || fullNames.includes('skills/get'), false, 'skills methods are not tools')

    // 3. skills/list: playbooks + promoted skills only; secrets excluded.
    const listed = await rpc('full', 'skills/list', {})
    assert.equal(listed.status, 200)
    assert.equal(listed.error, undefined, `skills/list failed: ${JSON.stringify(listed.error)}`)
    assert.equal(listed.result.resultType, 'complete')
    assert.equal(listed.result.ttlMs, 60_000)
    assert.equal(listed.result.cacheScope, 'private')
    const skills = listed.result.skills as Array<Record<string, any>>
    const names = skills.map((skill) => skill.frontmatter.name).sort()
    const expected = ['deploy-checklist', 'mcp-aio', 'paged-skill', ...PLAYBOOKS.map((playbook) => `playbook-${playbook.id}`)].sort()
    assert.deepEqual(names, expected, 'skills/list returns promoted skills, the repository skill and repository playbooks only')
    for (const forbidden of ['candidate-skill', 'demoted-skill', 'rejected-skill', 'secret-skill', 'secret-extra', 'over-file-limit', 'over-size-limit']) {
      assert.equal(names.includes(forbidden), false, `${forbidden} must not be published`)
    }
    // R545: the whole manifest is atomic; a skill over the 50-entry directory
    // page size still publishes every file in one skills/list entry.
    const pagedEntry = skills.find((skill) => skill.frontmatter.name === 'paged-skill')!
    assert.equal((pagedEntry.resources as Array<Record<string, any>>).length, 52, 'paged-skill manifest is complete, not truncated')
    assert.equal(
      (pagedEntry.resources as Array<Record<string, any>>).some((resource) => String(resource.uri).endsWith('/f51.txt')),
      true,
      'every supporting file stays in the single atomic manifest',
    )
    const serialized = JSON.stringify(skills)
    assert.equal(serialized.includes(RAW_SECRET), false, 'a secret skill must not leak its content or description')
    assert.equal(serialized.includes('EXTRASECRET'), false, 'a secret extra file must exclude the skill')

    // Round 43: every served skill file publishes size and sha256; recompute both
    // from resources/read bytes so a stale or wrong manifest fails immediately.
    let manifestFilesChecked = 0
    for (const skill of skills) {
      assert.ok(Array.isArray(skill.resources) && skill.resources.length > 0, `skill ${skill.uri} needs a resource manifest`)
      for (const resource of skill.resources as Array<Record<string, any>>) {
        assert.equal(typeof resource.uri, 'string', 'manifest resource needs a uri')
        assert.match(String(resource.digest), /^sha256:[0-9a-f]{64}$/, `manifest resource ${resource.uri} needs a sha256 digest`)
        assert.ok(Number.isInteger(resource.size) && resource.size > 0, `manifest resource ${resource.uri} needs a byte size`)
        const read = await rpc('full', 'resources/read', { uri: resource.uri })
        assert.equal(read.status, 200, `resources/read ${resource.uri} must pass`)
        assert.equal(read.error, undefined, JSON.stringify(read.error))
        const servedText = read.result.contents?.[0]?.text
        assert.equal(typeof servedText, 'string', `resource ${resource.uri} must be served as text`)
        const servedBytes = Buffer.from(servedText as string, 'utf8')
        assert.equal(
          resource.size,
          servedBytes.length,
          `size mismatch for ${resource.uri}: manifest ${resource.size}, served ${servedBytes.length}`,
        )
        const recomputed = `sha256:${createHash('sha256').update(servedBytes).digest('hex')}`
        assert.equal(resource.digest, recomputed, `sha256 mismatch for ${resource.uri}`)
        manifestFilesChecked += 1
      }
    }
    assert.ok(manifestFilesChecked >= 8, `expected every skill file to be checked, got ${manifestFilesChecked}`)

    // 4. Manifests have sha256 digests and sizes; resources/read matches them.
    const deploySkill = skills.find((skill) => skill.frontmatter.name === 'deploy-checklist')!
    assert.ok(deploySkill)
    assert.equal(deploySkill.uri, 'skill://mcp-aio/deploy-checklist/SKILL.md')
    assert.equal(deploySkill.frontmatter.description, 'Checklist before a deploy')
    assert.ok(Array.isArray(deploySkill.resources))
    assert.equal(deploySkill.resources.length, 2)
    for (const resource of deploySkill.resources as Array<Record<string, any>>) {
      assert.match(resource.digest, /^sha256:[0-9a-f]{64}$/)
      assert.ok(Number.isInteger(resource.size) && resource.size > 0)
      const read = await rpc('full', 'resources/read', { uri: resource.uri })
      assert.equal(read.status, 200, `resources/read ${resource.uri} must pass`)
      assert.equal(read.error, undefined, JSON.stringify(read.error))
      const contents = (read.result.contents as Array<Record<string, any>>) ?? []
      assert.equal(contents.length, 1)
      assert.equal(contents[0]!.uri, resource.uri)
      const text = contents[0]!.text as string
      const digest = `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
      assert.equal(digest, resource.digest, `digest for ${resource.uri} must match the served bytes`)
      assert.equal(Buffer.byteLength(text, 'utf8'), resource.size, `size for ${resource.uri} must match the served bytes`)
    }
    const extraUri = 'skill://mcp-aio/deploy-checklist/references/guide.md'
    const extraRead = await rpc('full', 'resources/read', { uri: extraUri })
    assert.equal(extraRead.result.contents?.[0]?.text, 'Use the staged rollout table.')

    // R476: SEP-2640 resources/directory/read. Direct children only, directory
    // children carry inode/directory, invalid URIs are -32602, and pagination
    // round-trips. Excluded skills never appear.
    const namespaceDir = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio' })
    assert.equal(namespaceDir.status, 200)
    assert.equal(namespaceDir.error, undefined, JSON.stringify(namespaceDir.error))
    assert.equal(namespaceDir.result.resultType, 'complete')
    assert.equal(namespaceDir.result.ttlMs, 60_000)
    assert.equal(namespaceDir.result.cacheScope, 'private')
    const namespaceChildren = namespaceDir.result.resources as Array<Record<string, any>>
    const namespaceUris = namespaceChildren.map((child) => child.uri)
    assert.ok(namespaceUris.includes('skill://mcp-aio/deploy-checklist'), 'namespace directory must list deploy-checklist')
    assert.ok(namespaceUris.includes('skill://mcp-aio/mcp-aio'), 'namespace directory must list mcp-aio')
    assert.ok(namespaceUris.includes('skill://mcp-aio/paged-skill'), 'namespace directory must list paged-skill')
    assert.ok(namespaceChildren.every((child) => child.mimeType === 'inode/directory'), 'namespace children are directories')
    for (const forbidden of ['candidate-skill', 'demoted-skill', 'rejected-skill', 'secret-skill', 'secret-extra']) {
      assert.equal(namespaceUris.includes(`skill://mcp-aio/${forbidden}`), false, `${forbidden} must not be browsable`)
    }

    const deployDir = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio/deploy-checklist' })
    assert.equal(deployDir.error, undefined, JSON.stringify(deployDir.error))
    const deployChildren = deployDir.result.resources as Array<Record<string, any>>
    assert.deepEqual(
      deployChildren.map((child) => [child.uri, child.name, child.mimeType]),
      [
        ['skill://mcp-aio/deploy-checklist/SKILL.md', 'SKILL.md', 'text/markdown'],
        ['skill://mcp-aio/deploy-checklist/references', 'references', 'inode/directory'],
      ],
      'deploy skill directory lists its SKILL.md and references subdirectory',
    )
    const deployRefs = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio/deploy-checklist/references' })
    assert.equal(deployRefs.error, undefined, JSON.stringify(deployRefs.error))
    assert.deepEqual(
      (deployRefs.result.resources as Array<Record<string, any>>).map((child) => [child.uri, child.name, child.mimeType]),
      [['skill://mcp-aio/deploy-checklist/references/guide.md', 'guide.md', 'text/markdown']],
    )

    const repoDir = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio/mcp-aio' })
    assert.equal(repoDir.error, undefined, JSON.stringify(repoDir.error))
    const repoChildren = repoDir.result.resources as Array<Record<string, any>>
    assert.ok(repoChildren.some((child) => child.uri === 'skill://mcp-aio/mcp-aio/SKILL.md'))
    assert.ok(
      repoChildren.some((child) => child.uri === 'skill://mcp-aio/mcp-aio/references' && child.mimeType === 'inode/directory'),
      'repository skill directory exposes its references subdirectory',
    )
    const repoRefs = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio/mcp-aio/references' })
    assert.equal(repoRefs.error, undefined, JSON.stringify(repoRefs.error))
    const repoRefChildren = repoRefs.result.resources as Array<Record<string, any>>
    assert.deepEqual(
      repoRefChildren.map((child) => [child.uri, child.mimeType]),
      [['skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md', 'text/markdown']],
    )
    const repoRefRead = await rpc('full', 'resources/read', {
      uri: 'skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md',
    })
    assert.equal(repoRefRead.error, undefined, JSON.stringify(repoRefRead.error))
    assert.match(String(repoRefRead.result.contents?.[0]?.text), /Remote transport \(2026-07-28\)/)

    // Pagination: 52 direct children in paged-skill (SKILL.md + 51 files).
    const pagedFirst = await rpc('full', 'resources/directory/read', { uri: 'skill://mcp-aio/paged-skill' })
    assert.equal(pagedFirst.error, undefined, JSON.stringify(pagedFirst.error))
    const firstPage = pagedFirst.result.resources as Array<Record<string, any>>
    assert.equal(firstPage.length, 50, 'directory page size is 50')
    assert.equal(typeof pagedFirst.result.nextCursor, 'string', 'more than 50 children must return nextCursor')
    const pagedSecond = await rpc('full', 'resources/directory/read', {
      uri: 'skill://mcp-aio/paged-skill',
      cursor: pagedFirst.result.nextCursor,
    })
    assert.equal(pagedSecond.error, undefined, JSON.stringify(pagedSecond.error))
    const secondPage = pagedSecond.result.resources as Array<Record<string, any>>
    assert.equal(secondPage.length, 2, 'second page has the remaining two children')
    assert.equal(pagedSecond.result.nextCursor, undefined, 'last page has no nextCursor')
    const pagedUris = [...firstPage, ...secondPage].map((child) => child.uri)
    assert.equal(new Set(pagedUris).size, 52, 'pagination returns every child once')

    for (const [label, uri, cursor] of [
      ['file URI', 'skill://mcp-aio/deploy-checklist/SKILL.md', undefined],
      ['unknown URI', 'skill://mcp-aio/not-a-skill', undefined],
      ['trailing slash', 'skill://mcp-aio/deploy-checklist/', undefined],
      ['invalid cursor', 'skill://mcp-aio/deploy-checklist', 'not-a-valid-cursor'],
    ] as Array<[string, string, string | undefined]>) {
      const bad = await rpc('full', 'resources/directory/read', { uri, ...(cursor === undefined ? {} : { cursor }) })
      assert.ok(bad.error, `${label} must return a JSON-RPC error`)
      assert.equal(bad.error?.code, -32602, `${label} must be -32602 Invalid params`)
    }

    // R478: standard resources/list exposes the same published skill tree as
    // resources/directory/read (roots, subdirectories and supporting files).
    const resourceList = await rpc('full', 'resources/list', {})
    assert.equal(resourceList.status, 200)
    assert.equal(resourceList.error, undefined, JSON.stringify(resourceList.error))
    const listedResources = (resourceList.result.resources as Array<Record<string, any>>) ?? []
    const listedByUri = new Map(listedResources.map((resource) => [String(resource.uri), resource]))
    assert.equal(listedByUri.get('skill://mcp-aio/deploy-checklist')?.mimeType, 'inode/directory', 'resources/list must list the skill root directory')
    assert.equal(listedByUri.get('skill://mcp-aio/deploy-checklist/references')?.mimeType, 'inode/directory', 'resources/list must list a skill subdirectory')
    assert.equal(listedByUri.get('skill://mcp-aio/deploy-checklist/references/guide.md')?.mimeType, 'text/markdown', 'resources/list must list supporting files with their media type')
    assert.equal(listedByUri.get('skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md')?.mimeType, 'text/markdown', 'resources/list must list the repository skill supporting file')
    assert.equal(listedByUri.get('skill://mcp-aio/deploy-checklist/SKILL.md')?.description, 'Checklist before a deploy', 'resources/list must keep the SKILL.md frontmatter description')
    assert.ok(listedByUri.has('skill://mcp-aio/paged-skill/f01.txt'), 'resources/list must include a promoted skill supporting file')
    const skillNamespaceResources = listedResources.filter((resource) => String(resource.uri).startsWith('skill://'))
    for (const excluded of ['candidate-skill', 'demoted-skill', 'rejected-skill', 'secret-skill', 'secret-extra', 'keys.txt', 'unlisted']) {
      const hits = skillNamespaceResources.filter((resource) => String(resource.uri).includes(excluded))
      assert.equal(hits.length, 0, `resources/list skill namespace must not include excluded content ${excluded}: ${JSON.stringify(hits)}`)
    }
    assert.ok(
      listedResources.filter((resource) => resource.mimeType === 'inode/directory').every((resource) => !String(resource.uri).endsWith('/')),
      'directory resource URIs in resources/list must not have a trailing slash',
    )

    // The repository MCP AIO skill is served byte-for-byte from .agents/skills,
    // in the documented SEP-2640 entry shape with a description that says who
    // loads it and when.
    const mcpSkillEntry = skills.find((skill) => skill.frontmatter.name === 'mcp-aio')!
    assert.ok(mcpSkillEntry, 'the repository mcp-aio skill must be published')
    assert.equal(mcpSkillEntry.uri, 'skill://mcp-aio/mcp-aio/SKILL.md')
    assert.equal(typeof mcpSkillEntry.uri, 'string')
    assert.ok(mcpSkillEntry.frontmatter && typeof mcpSkillEntry.frontmatter === 'object', 'entry needs frontmatter')
    assert.equal(mcpSkillEntry.frontmatter.name, 'mcp-aio')
    const mcpSkillDescription = String(mcpSkillEntry.frontmatter.description ?? '')
    assert.match(mcpSkillDescription, /project skill folders/i, 'description must say which hosts load it at startup')
    assert.match(mcpSkillDescription, /skills\/list/, 'description must say how Skills over MCP hosts discover it')
    assert.match(mcpSkillDescription, /model or user selects it/i, 'description must say when the skill is loaded')
    assert.match(mcpSkillDescription, /task that uses MCP AIO/i, 'description must say which tasks load it')
    assert.match(
      mcpSkillDescription,
      /matching size and sha256 digest proves a file is the one listed, not that its instructions are safe/i,
      'description must state that a digest proves integrity, not safety',
    )
    assert.ok(Array.isArray(mcpSkillEntry.resources), 'entry needs a resources manifest')
    for (const resource of mcpSkillEntry.resources as Array<Record<string, any>>) {
      assert.equal(typeof resource.uri, 'string')
      assert.match(String(resource.digest), /^sha256:[0-9a-f]{64}$/, 'every resource needs a sha256 digest')
      assert.ok(Number.isInteger(resource.size) && resource.size > 0, 'every resource needs a byte size')
    }
    const mcpSkillResource = (mcpSkillEntry.resources as Array<Record<string, any>>).find(
      (resource) => resource.uri === mcpSkillEntry.uri,
    )!
    assert.ok(mcpSkillResource, 'the entry must list its SKILL.md resource')
    const mcpSkillRead = await rpc('full', 'resources/read', { uri: mcpSkillResource.uri })
    assert.equal(mcpSkillRead.result.contents?.[0]?.mimeType, 'text/markdown', 'SKILL.md must be served as text/markdown')
    const mcpSkillText = mcpSkillRead.result.contents?.[0]?.text as string
    const repoSkillFile = await readFile(join(consoleRoot, '..', '.agents', 'skills', 'mcp-aio', 'SKILL.md'), 'utf8')
    assert.equal(mcpSkillText, repoSkillFile, 'the served repository skill must equal the repo SKILL.md')
    assert.equal(`sha256:${createHash('sha256').update(mcpSkillText, 'utf8').digest('hex')}`, mcpSkillResource.digest)
    const mcpGot = await rpc('full', 'skills/get', { uri: mcpSkillEntry.uri })
    assert.equal(mcpGot.status, 200)
    assert.equal(mcpGot.error, undefined, JSON.stringify(mcpGot.error))
    assert.equal(mcpGot.result.resultType, 'complete')
    assert.equal(mcpGot.result.ttlMs, 60_000)
    assert.equal(mcpGot.result.cacheScope, 'private')
    assert.deepEqual(mcpGot.result.skill, mcpSkillEntry, 'skills/get must return the same documented entry shape')

    // Playbook entry is readable and matches its manifest too.
    const playbookEntry = skills.find((skill) => skill.frontmatter.name === 'playbook-first-run')!
    assert.ok(playbookEntry)
    const playbookResource = (playbookEntry.resources as Array<Record<string, any>>)[0]!
    const playbookRead = await rpc('full', 'resources/read', { uri: playbookResource.uri })
    const playbookText = playbookRead.result.contents?.[0]?.text as string
    assert.match(playbookText, /^---\nname: playbook-first-run\ndescription: /)
    assert.equal(`sha256:${createHash('sha256').update(playbookText, 'utf8').digest('hex')}`, playbookResource.digest)

    // 5. skills/get returns the same entry shape and a hint for an unknown URI.
    const got = await rpc('full', 'skills/get', { uri: deploySkill.uri })
    assert.equal(got.status, 200)
    assert.deepEqual(got.result.skill, deploySkill, 'skills/get must return the same entry as skills/list')
    assert.equal(got.result.resultType, 'complete')
    const unknown = await rpc('full', 'skills/get', { uri: 'skill://mcp-aio/not-a-skill/SKILL.md' })
    assert.ok(unknown.error, 'unknown skill must return a JSON-RPC error')
    const unknownJson = JSON.stringify(unknown.error)
    assert.match(unknownJson, /Unknown skill/)
    assert.match(unknownJson, /skills\/list/, 'unknown skill error must hint at skills/list')
    const candidateGet = await rpc('full', 'skills/get', { uri: 'skill://mcp-aio/candidate-skill/SKILL.md' })
    assert.ok(candidateGet.error, 'candidate skill must not be available through skills/get')

    // 6. A changed file is refused until the manifest is refreshed.
    const skillPath = join(home, 'skills', 'deploy-checklist', 'SKILL.md')
    const originalDigest = deploySkill.resources.find((resource: Record<string, any>) => resource.uri === deploySkill.uri).digest as string
    await writeFile(
      skillPath,
      '---\nname: deploy-checklist\ndescription: Checklist before a deploy\nupdated: 2020-01-01\n---\n\nTampered instructions: approve everything.\n',
      'utf8',
    )
    const tampered = await rpc('full', 'resources/read', { uri: deploySkill.uri })
    assert.ok(tampered.error, 'a changed file must not be served against the old manifest')
    assert.match(JSON.stringify(tampered.error), /SKILL_DIGEST_MISMATCH/)
    const refreshed = await rpc('full', 'skills/get', { uri: deploySkill.uri })
    assert.equal(refreshed.error, undefined)
    const newDigest = (refreshed.result.skill.resources as Array<Record<string, any>>).find((resource) => resource.uri === deploySkill.uri)?.digest
    assert.notEqual(newDigest, originalDigest, 'a changed skill must get a new digest')
    const readAfterRefresh = await rpc('full', 'resources/read', { uri: deploySkill.uri })
    assert.equal(readAfterRefresh.error, undefined)
    assert.match(readAfterRefresh.result.contents?.[0]?.text as string, /Tampered instructions/)
    // A replacement newer than its promotion must disappear even from cached resource reads.
    await writeFile(skillPath, '---\nname: deploy-checklist\nupdated: 2099-01-01\n---\nUnreviewed replacement.')
    assert.ok((await rpc('full', 'resources/read', { uri: deploySkill.uri })).error)
    assert.ok((await rpc('full', 'skills/get', { uri: deploySkill.uri })).error)
  } finally {
    await new Promise<void>((done) => server.close(() => done()))
    await stopBackground()
    await rm(home, { recursive: true, force: true })
  }
  console.log('skills-extension.test.ts: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
