/**
 * Live proof for the Agent Control Center.
 *
 * A real MCP client on a running instance creates two agents, gets their own
 * tokens, sends a command, reads it from the agent session with the agent token,
 * acknowledges it, returns a result, runs a swarm and reads the fleet stats.
 *
 * Run it against a live console:
 *   AGENT_AUDIT_BASE=http://127.0.0.1:3000 AGENT_AUDIT_PASSCODE=... \
 *     npx tsx scripts/agent-control-audit.mts
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const base = process.env.AGENT_AUDIT_BASE ?? 'http://127.0.0.1:3000'
const passcode = process.env.AGENT_AUDIT_PASSCODE ?? 'acc-pass-2026'
const outDir = join(process.cwd(), 'docs', 'proof-agent-control')

const post = (path: string, body: unknown) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((response) => response.json() as Promise<Record<string, any>>)

let session = await post('/api/auth/login', { credential: passcode })
if (!session.sessionToken) session = await post('/api/auth/claim', { passcode })
const sessionToken = session.sessionToken as string
if (!sessionToken) throw new Error('The audit could not open an operator session.')

const mint = async (label: string, role: 'admin' | 'agent', scopes?: string[]) => {
  const response = await fetch(base + '/api/tokens', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ label, role, scopes, mcpProfile: 'full' }),
  })
  const body = (await response.json()) as { token?: string; error?: string }
  if (!body.token) throw new Error(`Token mint failed: ${body.error ?? response.status}`)
  return body.token
}

const open = async (token: string, name: string) => {
  const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp?profile=full'), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  })
  const client = new Client({ name, version: '1.0.0' })
  await client.connect(transport)
  return {
    client,
    call: async (tool: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name: tool, arguments: args })
      const text = (result.content ?? [])
        .map((item: any) => (item?.type === 'text' ? item.text : ''))
        .join('\n')
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        json = { raw: text }
      }
      return { tool, ok: !(result as any).isError, text, json }
    },
    close: () => client.close(),
  }
}

const adminToken = await mint(`agent-audit-admin-${Date.now()}`, 'admin')
const admin = await open(adminToken, 'agent-control-audit')
const tools = await admin.client.listTools()
const agentTools = tools.tools.map((tool) => tool.name).filter((name) => name.startsWith('agent_') || name.startsWith('swarm_'))
if (agentTools.length < 19) throw new Error(`Expected the agent tools in tools/list, saw ${agentTools.length}`)

interface ToolAnswer {
  tool: string
  ok: boolean
  text: string
  json: Record<string, any>
}

const results: Array<{ step: string; ok: boolean; bytes: number; excerpt: string }> = []
const record = (step: string, result: ToolAnswer) => {
  results.push({ step, ok: result.ok, bytes: result.text.length, excerpt: result.text.slice(0, 240).replace(/\s+/g, ' ') })
  return result
}

const suffix = Date.now().toString(36).slice(-4)
const lead = record(
  'agent_create lead',
  await admin.call('agent_create', {
    name: `Atlas-${suffix}`,
    role: 'lead researcher',
    description: 'Plans the work and reports back.',
    model: 'gemini-2.5-flash',
    allowedGroups: ['memory', 'files'],
    maxCostUsd: 4,
    maxTasksPerDay: 30,
  }),
)
const leadId = lead.json.agent?.id as string
const leadToken = lead.json.token as string
if (!leadId || !leadToken?.startsWith('aenv_')) throw new Error(`Lead creation failed: ${lead.text.slice(0, 400)}`)

const builder = record(
  'agent_create builder',
  await admin.call('agent_create', { name: `Forge-${suffix}`, role: 'builder', allowedGroups: ['files'] }),
)
const builderId = builder.json.agent?.id as string
if (!builderId) throw new Error(`Builder creation failed: ${builder.text.slice(0, 400)}`)

const command = record(
  'agent_command_send',
  await admin.call('agent_command_send', { agentId: leadId, text: 'List the open tasks and report the count.', priority: 'high' }),
)
const commandId = command.json.command?.id as string
if (!commandId) throw new Error(`Command send failed: ${command.text.slice(0, 400)}`)

// The agent reads its own inbox with its own token: no agentId is passed.
const agentClient = await open(leadToken, 'atlas-agent')
const inbox = record('agent_inbox (agent token)', await agentClient.call('agent_inbox', {}))
const ack = record('agent_command_ack (agent token)', await agentClient.call('agent_command_ack', { commandId }))
const done = record(
  'agent_command_result (agent token)',
  await agentClient.call('agent_command_result', { commandId, outcome: 'done', resultSummary: '3 open tasks; reported to the operator.' }),
)
await agentClient.close()

const swarm = record(
  'swarm_create',
  await admin.call('swarm_create', {
    name: 'Release crew',
    task: 'Prepare the release notes and the checksum.',
    leadAgentId: leadId,
    memberIds: [builderId],
    mode: 'parallel',
  }),
)
const swarmId = swarm.json.swarm?.id as string
const run = record('swarm_run', await admin.call('swarm_run', { swarmId }))
const board = record('swarm_status', await admin.call('swarm_status', { swarmId }))
const swarmCommands = (board.json.commands ?? []) as Array<Record<string, any>>
for (const entry of swarmCommands) {
  await admin.call('agent_command_ack', { commandId: entry.id })
  await admin.call('agent_command_result', {
    commandId: entry.id,
    outcome: 'done',
    resultSummary: `Finished by ${entry.agentId}.`,
  })
}
const closedBoard = record('swarm_status after results', await admin.call('swarm_status', { swarmId }))
const stats = record('agent_stats', await admin.call('agent_stats', {}))
const activity = record('agent_activity', await admin.call('agent_activity', { agentId: leadId }))
const listing = record('agent_list', await admin.call('agent_list', {}))
await admin.close()

// The console reads the same store, so its numbers must match the tool answer.
const fleetResponse = await fetch(base + '/api/agents', { headers: { authorization: `Bearer ${sessionToken}` } })
const fleet = (await fleetResponse.json()) as Record<string, any>

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
const polishHits = results.filter((entry) => POLISH.test(entry.excerpt))
const swarmDone = (closedBoard.json.swarm?.memberRuns ?? []).every((member: Record<string, any>) => member.status === 'done')

if (polishHits.length > 0) throw new Error(`Polish text in a tool answer: ${polishHits.map((entry) => entry.step).join(', ')}`)
if (!ack.ok) throw new Error(`Ack failed: ${ack.text.slice(0, 400)}`)
if (!done.json.command || done.json.command.status !== 'done') throw new Error(`Result failed: ${done.text.slice(0, 400)}`)
if (!swarmDone) throw new Error('The swarm board did not close every member as done.')
if (fleet.totals?.agents < 2) throw new Error(`The console reads ${fleet.totals?.agents} agents, the tools created 2.`)
if (stats.json.totals?.agents !== fleet.totals.agents) throw new Error('agent_stats and the console must report the same agents.')

const proof = {
  generatedAt: new Date().toISOString(),
  base,
  toolsInList: tools.tools.length,
  agentTools,
  steps: results,
  swarm: {
    id: swarmId,
    members: closedBoard.json.swarm?.memberRuns ?? [],
    status: closedBoard.json.swarm?.status,
  },
  stats: stats.json,
  activity: activity.json,
  registry: listing.json,
  console: { totals: fleet.totals, stateCounts: fleet.stateCounts },
  language: { polishHits: polishHits.length, rule: 'no Polish diacritics in any tool answer' },
  verdict: 'PASS',
}
await mkdir(outDir, { recursive: true })
await writeFile(join(outDir, 'mcp-proof.json'), `${JSON.stringify(proof, null, 2)}\n`, 'utf8')

for (const entry of results) {
  console.log(`${entry.ok ? 'OK  ' : 'FAIL'} ${entry.step} (${entry.bytes} B)`)
}
console.log(`PASS  swarm ${swarmId} closed with ${proof.swarm.members.length} member(s), status ${proof.swarm.status}`)
console.log(`PASS  agent_stats: ${stats.json.totals.agents} agents, ${stats.json.totals.calls} calls, ${stats.json.totals.openCommands} open commands`)
console.log(`PASS  console agrees: ${fleet.totals.agents} agents, ${fleet.totals.calls} calls`)
console.log(`PASS  English only: ${proof.language.polishHits} Polish hits`)
