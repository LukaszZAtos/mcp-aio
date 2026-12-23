/**
 * R6 agent playbooks suite.
 *
 * Guards the macro prompts an agent receives at start:
 * - at least six playbooks with the required ids, each with a goal, 3-8 ordered
 *   steps, a definition of done, pitfalls, a tip and tool alternatives;
 * - every tool name mentioned anywhere in a playbook exists in the current
 *   server surface (TOOL_GROUPS) and every step tool resolves there;
 * - the start instructions carry only the short title list and stay small
 *   (token estimate before and after is printed and bounded);
 * - the full body is reachable on demand: MANUAL has the section, the manual
 *   does not embed full step bodies, and a real MCP client reads the index and
 *   one playbook through `agentenv://playbooks` and `agentenv://playbooks/<id>`.
 *
 * Run from console/:
 *   npx tsx tests/playbooks.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { PLAYBOOKS, PLAYBOOK_IDS, PLAYBOOK_TITLES_LINE, playbookMarkdown } from '../agent-env-mcp-server/src/lib/playbooks.js'
import { MANUAL, MANUAL_SUMMARY } from '../agent-env-mcp-server/src/manual.js'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'
import { runAgentSkillTest } from './agent-skill.test.js'

const REQUIRED_IDS = ['first-run', 'fix-test', 'research-rag', 'deploy', 'triage-pr-issue', 'security-owasp']

/** The start instructions before R6 added the title list. Used to report the growth. */
const BASELINE_INSTRUCTIONS = [
  'You are connected to MCP-AIO, an all-in-one persistent agent environment.',
  'Call env_overview or knowledge_context first to orient yourself across workspace files, memory notes, skills, tasks, RAG collections, workflows, and inference providers.',
  'Use fs_list / fs_grep before reading large files, prefer fs_edit for targeted edits, keep secrets in SecretStore ({{secret:name}}), and respect Policy Gate approvals for high-risk mutations.',
  'On the gateway profile, call tool_search first (it accepts Polish or English), then tool_dispatch with the exact name and arguments; use detail="full" for schemas and code_mode_exec for multi-step chains.',
].join(' ')

const MAX_TITLE_LIST_TOKENS = 80
const MAX_INSTRUCTIONS_TOKENS = 400
const MAX_GROWTH_TOKENS = 90

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function testConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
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

async function main(): Promise<void> {
  // 1. Coverage and shape.
  assert.ok(PLAYBOOKS.length >= 6, `expected at least 6 playbooks, got ${PLAYBOOKS.length}`)
  for (const id of REQUIRED_IDS) {
    assert.ok(PLAYBOOK_IDS.includes(id), `required playbook "${id}" is missing`)
  }
  assert.equal(new Set(PLAYBOOK_IDS).size, PLAYBOOK_IDS.length, 'playbook ids must be unique')

  for (const playbook of PLAYBOOKS) {
    assert.ok(playbook.title.trim().length > 0, `${playbook.id}: title is empty`)
    assert.ok(playbook.goal.trim().length > 0, `${playbook.id}: goal is empty`)
    assert.ok(playbook.whenToUse.trim().length > 0, `${playbook.id}: whenToUse is empty`)
    assert.ok(
      playbook.steps.length >= 3 && playbook.steps.length <= 8,
      `${playbook.id}: expected 3-8 steps, got ${playbook.steps.length}`,
    )
    for (const [index, step] of playbook.steps.entries()) {
      assert.ok(step.title.trim().length > 0, `${playbook.id} step ${index + 1}: title is empty`)
      assert.ok(step.detail.trim().length >= 20, `${playbook.id} step ${index + 1}: detail is too short`)
      assert.ok(step.tools.length > 0, `${playbook.id} step ${index + 1}: names no tool`)
    }
    assert.ok(playbook.done.trim().length >= 20, `${playbook.id}: definition of done is missing or too short`)
    assert.ok(playbook.pitfalls.length > 0, `${playbook.id}: names no pitfall`)
    assert.ok(playbook.tip.trim().length >= 20, `${playbook.id}: tip is missing or too short`)
    assert.ok(playbook.useInstead.length > 0, `${playbook.id}: names no tool alternative`)
    for (const alternative of playbook.useInstead) {
      assert.ok(alternative.use.trim().length > 0, `${playbook.id}: alternative has no replacement tool`)
      assert.ok(alternative.insteadOf.trim().length > 0, `${playbook.id}: alternative has no replaced habit`)
      assert.ok(alternative.reason.trim().length > 0, `${playbook.id}: alternative has no reason`)
      assert.notEqual(alternative.use, alternative.insteadOf, `${playbook.id}: alternative replaces a tool with itself`)
    }
    const markdown = playbookMarkdown(playbook)
    assert.ok(markdown.includes('## Goal'), `${playbook.id}: markdown body has no goal section`)
    assert.ok(markdown.includes('## Steps'), `${playbook.id}: markdown body has no steps section`)
    assert.ok(markdown.includes('## Definition of done'), `${playbook.id}: markdown body has no done section`)
    assert.ok(markdown.includes('## Common pitfalls'), `${playbook.id}: markdown body has no pitfalls section`)
    assert.ok(markdown.includes('## Use instead of'), `${playbook.id}: markdown body has no alternatives section`)
  }

  // 2. Every tool name resolves to the current server surface.
  const surface = new Set(TOOL_GROUPS.flatMap((group) => group.tools))
  assert.ok(surface.size >= 364, `expected the current surface, found ${surface.size} tool names`)
  const missingStepTools: string[] = []
  for (const playbook of PLAYBOOKS) {
    for (const step of playbook.steps) {
      for (const tool of step.tools) {
        if (!surface.has(tool)) missingStepTools.push(`${playbook.id}: ${tool}`)
      }
    }
  }
  assert.deepEqual(missingStepTools, [], `step tools missing from TOOL_GROUPS: ${missingStepTools.join(', ')}`)

  // Any snake_case identifier the text mentions has to be a real tool name.
  const mentioned = new Set<string>()
  const serialized = JSON.stringify(PLAYBOOKS)
  for (const match of serialized.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)) {
    mentioned.add(match[0])
  }
  const unknownMentions = [...mentioned].filter((name) => !surface.has(name)).sort()
  assert.deepEqual(
    unknownMentions,
    [],
    `playbooks mention identifiers that are not tools in TOOL_GROUPS: ${unknownMentions.join(', ')}`,
  )

  // 3. Progressive disclosure and instruction size.
  const beforeTokens = estimateTokens(BASELINE_INSTRUCTIONS)
  const afterTokens = estimateTokens(MANUAL_SUMMARY)
  const titleListTokens = estimateTokens(PLAYBOOK_TITLES_LINE)
  process.stdout.write(
    `playbooks: ${PLAYBOOKS.length} playbooks, ${mentioned.size} distinct tool names all resolve\n` +
      `instructions: ${beforeTokens} tokens before, ${afterTokens} tokens after (title list: ${titleListTokens} tokens)\n`,
  )
  assert.ok(
    titleListTokens <= MAX_TITLE_LIST_TOKENS,
    `playbook title list is ${titleListTokens} tokens, above the ${MAX_TITLE_LIST_TOKENS} token budget`,
  )
  assert.ok(
    afterTokens <= MAX_INSTRUCTIONS_TOKENS,
    `start instructions are ${afterTokens} tokens, above the ${MAX_INSTRUCTIONS_TOKENS} token budget`,
  )
  assert.ok(
    afterTokens - beforeTokens <= MAX_GROWTH_TOKENS,
    `start instructions grew by ${afterTokens - beforeTokens} tokens, above the ${MAX_GROWTH_TOKENS} token budget`,
  )
  for (const playbook of PLAYBOOKS) {
    assert.ok(MANUAL_SUMMARY.includes(playbook.id), `start instructions do not list playbook ${playbook.id}`)
    assert.ok(MANUAL_SUMMARY.includes(playbook.title), `start instructions do not list title ${playbook.title}`)
    assert.ok(MANUAL.includes(playbook.id), `manual does not mention playbook ${playbook.id}`)
  }
  assert.ok(MANUAL_SUMMARY.startsWith('First connection:'), 'start instructions must open with the first-connection recipe')
  for (const required of [
    'profile gateway',
    'OAuth 2.1',
    'DCR/CIMD',
    '/.well-known/oauth-protected-resource',
    'Authorization: Bearer <token>',
    'tool_search',
    'submit_feedback',
  ]) {
    assert.ok(MANUAL_SUMMARY.includes(required), `start instructions miss first-connection fact: ${required}`)
  }
  assert.ok(MANUAL_SUMMARY.includes('agentenv://playbooks'), 'start instructions do not name the playbook resource')
  assert.ok(
    !MANUAL_SUMMARY.includes('## Definition of done') && !MANUAL_SUMMARY.includes('## Steps'),
    'start instructions embed full playbook bodies instead of the title list',
  )
  assert.ok(
    !MANUAL.includes('## Definition of done') && !MANUAL.includes('## Use instead of'),
    'the manual resource embeds full playbook bodies instead of pointing at agentenv://playbooks',
  )

  // 4. A real MCP client gets the short list in instructions and reads the full
  // playbook on demand through resources.
  const home = join('/tmp', `playbooks-test-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')

  const stores = await createUnifiedStores(testConfig(home))
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'playbooks-test',
    agent: 'playbooks-tester',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'playbooks-test-client', version: '1.0.0' })
  await client.connect(clientTransport)
  try {
    const instructions = client.getInstructions() ?? ''
    assert.ok(instructions.length > 0, 'client received no start instructions')
    for (const playbook of PLAYBOOKS) {
      assert.ok(instructions.includes(playbook.id), `client instructions miss playbook ${playbook.id}`)
    }
    assert.ok(instructions.includes('agentenv://playbooks'), 'client instructions do not name agentenv://playbooks')
    assert.ok(instructions.startsWith('First connection:'), 'client instructions must open with the first-connection recipe')
    assert.ok(instructions.includes('OAuth 2.1') && instructions.includes('tool_search'), 'client instructions miss auth or tool_search')

    const listed = await client.listResources()
    const uris = listed.resources.map((resource) => resource.uri)
    assert.ok(uris.includes('agentenv://playbooks'), 'resource agentenv://playbooks is not listed')
    assert.ok(
      uris.includes('agentenv://playbooks/fix-test'),
      'resource agentenv://playbooks/fix-test is not listed in the template list',
    )

    const indexRead = await client.readResource({ uri: 'agentenv://playbooks' })
    const indexText = String((indexRead.contents[0] as { text?: string } | undefined)?.text ?? '')
    const index = JSON.parse(indexText) as { count: number; playbooks: Array<{ id: string; title: string }> }
    assert.equal(index.count, PLAYBOOKS.length)
    assert.deepEqual(
      index.playbooks.map((item) => item.id).sort(),
      [...PLAYBOOK_IDS].sort(),
    )

    const readSkill = async (name: string) => {
      const result = await client.callTool({ name: 'skill_read', arguments: { name } })
      assert.ok(!result.isError, name)
      return (result.structuredContent as { skill: { instructions: string; sourceUrl: string } }).skill
    }
    const savedBefore = await stores.skills.list()
    for (const playbook of PLAYBOOKS) {
      const bodyRead = await client.readResource({ uri: `agentenv://playbooks/${playbook.id}` })
      const body = String((bodyRead.contents[0] as { text?: string } | undefined)?.text ?? '')
      assert.ok(body.includes(`# Playbook: ${playbook.title}`), `${playbook.id}: resource body has no title`)
      const name = `playbook-${playbook.id}`
      const uri = `skill://mcp-aio/${name}/SKILL.md`
      const builtin = await readSkill(name)
      assert.equal(builtin.sourceUrl, uri)
      assert.equal(builtin.instructions, body)
      assert.deepEqual(await readSkill(uri), builtin)
      assert.ok(body.includes(playbook.goal), `${playbook.id}: resource body has no goal`)
      for (const step of playbook.steps) {
        for (const tool of step.tools) {
          assert.ok(body.includes(`\`${tool}\``), `${playbook.id}: resource body misses tool ${tool}`)
        }
      }
      assert.ok(body.includes(playbook.done), `${playbook.id}: resource body has no definition of done`)
    }
    assert.deepEqual(await stores.skills.list(), savedBefore, 'reading a bundled skill stores nothing')
    const name = 'playbook-first-run'
    const created = await client.callTool({
      name: 'skill_create', arguments: { name, description: 'Custom', instructions: 'Local guide' },
    })
    assert.ok(!created.isError, JSON.stringify(created.content))
    assert.equal((await readSkill(name)).instructions.trim(), 'Local guide', 'a saved skill wins over the short name')
    assert.match((await readSkill('skill://mcp-aio/playbook-first-run/SKILL.md')).instructions, /# Playbook:/)
    for (const args of [
      { name: 'playbook-no-such-guide' },
      { name: 'skill://mcp-aio/../../etc/passwd' },
      { name: 'skill://mcp-aio/playbook-first-run/SKILL.md', file: 'package.json' },
    ]) {
      assert.equal((await client.callTool({ name: 'skill_read', arguments: args })).isError, true, JSON.stringify(args))
    }
  } finally {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    await stores.usageLearning.close()
    await stores.traces.waitForPending()
    await rm(home, { recursive: true, force: true })
  }

  // The repository Agent Skill is part of the start guidance contract.
  await runAgentSkillTest()

  process.stdout.write('PLAYBOOKS SUITE PASSED\n')
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
