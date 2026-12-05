#!/usr/bin/env node
/**
 * Every tool definition in `tools/list` is context the model pays for before it
 * has read the task. This measures that manifest the way a host receives it:
 * one stdio server per configuration, `tools/list` over the protocol, and the
 * size of that JSON at the same 4-characters-per-token estimate the trace log
 * uses. The total says what an unfiltered session costs; the per-group rows say
 * what each group's absence would save, which is what `AGENT_ENV_TOOL_GROUPS`
 * spends.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const here = fileURLToPath(new URL('..', import.meta.url))
const serverEntry = join(here, 'dist', 'index.js')
const home = await mkdtemp(join(tmpdir(), 'agent-env-bench-manifest-'))
const tokens = (chars) => Math.ceil(chars / 4)

/** One server, one `tools/list`, then shut down. */
async function measure(groups) {
  const client = new Client({ name: 'bench-manifest', version: '1.0.0' })
  const env = { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: home }
  if (groups === null) delete env.AGENT_ENV_TOOL_GROUPS
  else env.AGENT_ENV_TOOL_GROUPS = groups
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    cwd: dirname(serverEntry),
    stderr: 'ignore',
    env,
  })
  try {
    await client.connect(transport)
    const { tools } = await client.listTools()
    const chars = JSON.stringify(tools).length
    return { tools: tools.length, chars, tokens: tokens(chars), names: tools.map((tool) => tool.name) }
  } finally {
    await client.close()
  }
}

try {
  const { TOOL_GROUPS } = await import(new URL('../dist/tools/env.js', import.meta.url).href)
  const all = await measure(null)
  console.log(`agent-env manifest, ${all.tools} tools`)
  console.log(`  chars      ${all.chars}`)
  console.log(`  tokens     ~${all.tokens} (chars / 4, the estimate the trace log uses)`)
  console.log('')
  console.log('  group          tools  tokens  saved when hidden')
  const rows = []
  for (const entry of TOOL_GROUPS) {
    const without = TOOL_GROUPS.filter((other) => other.group !== entry.group).map((other) => other.group).join(',')
    const measured = await measure(without)
    rows.push({ group: entry.group, tools: entry.tools.length, tokens: measured.tokens, saved: all.tokens - measured.tokens })
  }
  rows.sort((a, b) => b.saved - a.saved)
  for (const row of rows) {
    console.log(`  ${row.group.padEnd(14)} ${String(row.tools).padStart(5)} ${String(row.tokens).padStart(7)} ${String(row.saved).padStart(8)}`)
  }

  // The subset a coding session actually reaches for: notes, skills, files,
  // git, a shell, processes, the plan, traces, handovers and orientation.
  const core = ['memory', 'skills', 'files', 'git', 'sandbox', 'processes', 'traces', 'handovers', 'tasks', 'environment', 'web', 'secrets', 'http', 'assist']
  const subset = await measure(core.join(','))
  console.log('')
  console.log(`  ${core.join(',')}`)
  console.log(`  ${subset.tools} tools, ~${subset.tokens} tokens (${Math.round((subset.tokens / all.tokens) * 100)}% of the full manifest)`)
  const missing = core.filter((group) => !TOOL_GROUPS.some((entry) => entry.group === group))
  if (missing.length > 0) {
    console.log(`  note: ${missing.join(', ')} is not a group`)
    process.exitCode = 1
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
