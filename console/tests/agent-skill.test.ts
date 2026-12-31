/**
 * Agent skill suite.
 *
 * Checks the repository Agent Skill that every AI agent loads on launch:
 * - `.agents/skills/mcp-aio/SKILL.md` and the `.claude/skills` mirror exist and are identical;
 * - the SKILL.md frontmatter is valid (name, single-line description <= 1024 chars) and the file stays under 500 lines;
 * - every tool identifier in the skill is a real registered tool;
 * - every profile id and count in the skill matches `MCP_CLIENT_PROFILES` and every group matches `TOOL_GROUPS`;
 * - every shell command, npm script, host id, path and resource URI in the skill is real (no invented commands);
 * - the skill has no secret-like text;
 * - the server publishes the exact repository bytes as `skill://mcp-aio/mcp-aio/SKILL.md`.
 *
 * Run from console/:
 *   npx tsx tests/agent-skill.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MCP_CLIENT_PROFILES, TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'
import { PLAYBOOKS } from '../agent-env-mcp-server/src/lib/playbooks.js'
import { REPO_SKILL_NAME, REPO_SKILL_RELATIVE_PATH, readRepoSkillMarkdown } from '../agent-env-mcp-server/src/lib/repo-skill.js'
import { buildPublishedSkills, containsSecret, createSkillsSource } from '../agent-env-mcp-server/src/lib/skills-extension.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const agentSkillPath = join(repoRoot, REPO_SKILL_RELATIVE_PATH)
const claudeSkillPath = join(repoRoot, '.claude', 'skills', 'mcp-aio', 'SKILL.md')

// Protocol / retry labels that are not tool names (documented in the repo docs).
const PROTOCOL_IDENTIFIERS = new Set([
  'input_required',
  'never_retry',
  'next_step',
  'safe_idempotent',
  'safe_read_only',
])

// Build outputs mentioned in the skill; each must have a real source entrypoint.
const BUILD_OUTPUTS = new Map<string, string>([
  ['console/dist-server/stdio.mjs', 'console/agent-env-mcp-server/src/index.ts'],
  ['agent-env-mcp-server/dist/index.js', 'agent-env-mcp-server/src/index.ts'],
])

// Discovery / OAuth endpoints mentioned in the skill and a doc/source that proves each one.
const ENDPOINT_SOURCES = new Map<string, string[]>([
  ['/.well-known/oauth-protected-resource', ['console/docs/hosts/README.md', 'console/docs/self-setup.md']],
  ['/.well-known/mcp-setup.json', ['console/docs/self-setup.md', 'console/docs/hosts/README.md']],
  ['/server-card', ['console/docs/self-setup.md', 'README.md']],
  ['/.well-known/ai-catalog.json', ['console/docs/self-setup.md', 'README.md']],
  ['/api/events/ticket', ['console/docs/failure-recovery.md']],
])

function profileToolCount(profile: (typeof MCP_CLIENT_PROFILES)[number]): number {
  const groupTools = new Map(TOOL_GROUPS.map((group) => [group.group as string, group.tools as string[]]))
  const selected = new Set<string>()
  for (const group of (profile.groups as string[] | undefined) ?? []) {
    for (const tool of groupTools.get(group) ?? []) selected.add(tool)
  }
  for (const tool of ((profile as { extraTools?: string[] }).extraTools ?? [])) selected.add(tool)
  for (const tool of ((profile as { excludeTools?: string[] }).excludeTools ?? [])) selected.delete(tool)
  return selected.size
}

function setupHosts(): Set<string> {
  const source = readFileSync(join(repoRoot, 'agent-env-mcp-server', 'src', 'setup-installer.ts'), 'utf8')
  const match = /export const SETUP_HOSTS = \[([\s\S]*?)\] as const/.exec(source)
  assert.ok(match, 'SETUP_HOSTS must be declared in setup-installer.ts')
  return new Set([...match[1]!.matchAll(/'([^']+)'/g)].map((item) => item[1]!))
}

function assertPathExists(pathFromRepoRoot: string): void {
  const full = join(repoRoot, pathFromRepoRoot)
  if (existsSync(full)) return
  const source = BUILD_OUTPUTS.get(pathFromRepoRoot)
  assert.ok(source, `path in skill must exist: ${pathFromRepoRoot}`)
  assert.ok(existsSync(join(repoRoot, source!)), `build output ${pathFromRepoRoot} needs real source ${source}`)
}

export async function runAgentSkillTest(): Promise<void> {
  // 1. Files exist, are identical and stay concise.
  assert.ok(existsSync(agentSkillPath), 'canonical skill must exist at .agents/skills/mcp-aio/SKILL.md')
  assert.ok(existsSync(claudeSkillPath), 'Claude Code mirror must exist at .claude/skills/mcp-aio/SKILL.md')
  const skillText = readFileSync(agentSkillPath, 'utf8')
  const claudeText = readFileSync(claudeSkillPath, 'utf8')
  assert.equal(claudeText, skillText, '.claude/skills/mcp-aio/SKILL.md must mirror .agents/skills/mcp-aio/SKILL.md')
  assert.equal(readRepoSkillMarkdown(), skillText, 'repo-skill loader must read the canonical file')
  const lineCount = skillText.split(/\r?\n/).length
  assert.ok(lineCount > 40 && lineCount <= 500, `skill must stay concise (<= 500 lines), got ${lineCount}`)
  assert.equal(containsSecret(skillText), false, 'skill must not contain secret-like text')

  // 2. Frontmatter: name + single-line description, standard Agent Skills rules.
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(skillText)
  assert.ok(frontmatter, 'SKILL.md must start with YAML frontmatter')
  const allowedKeys = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'])
  const values = new Map<string, string>()
  for (const line of frontmatter[1]!.split(/\r?\n/)) {
    if (!line.trim()) continue
    const match = /^([a-z][a-z0-9-]*):\s*(.+)$/.exec(line)
    assert.ok(match, `frontmatter line must be "key: value": ${line}`)
    assert.ok(allowedKeys.has(match[1]!), `unexpected frontmatter key: ${match[1]}`)
    values.set(match[1]!, match[2]!.trim())
  }
  const name = values.get('name')
  assert.equal(name, REPO_SKILL_NAME)
  assert.match(name!, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'skill name must be lowercase letters, digits and single hyphens')
  assert.ok(name!.length >= 1 && name!.length <= 64, 'skill name length must be 1-64')
  const rawDescription = values.get('description')
  assert.ok(rawDescription, 'skill needs a description')
  assert.ok(!rawDescription!.includes('\\n'), 'description must stay on one line')
  const description = rawDescription!.startsWith('"') ? JSON.parse(rawDescription!) as string : rawDescription!
  assert.ok(typeof description === 'string' && description.length >= 20 && description.length <= 1024, 'description must be 20-1024 chars')
  assert.match(description, /project skill folders/i, 'description must say which hosts load the skill at startup')
  assert.match(description, /skills\/list/, 'description must say how Skills over MCP hosts discover it')
  assert.match(description, /model or user selects it/i, 'description must say when the skill is loaded')
  assert.match(description, /task that uses MCP AIO/i, 'description must say which tasks load the skill')
  assert.match(description, /matching size and sha256 digest proves a file is the one listed, not that its instructions are safe/i, 'description must state that a digest does not make instructions safe')
  assert.ok(skillText.split('\n').length < 500, 'skill must stay under ~500 lines')
  const body = skillText.slice(frontmatter[0].length)

  // 3. Tool names, group names and profiles all come from the real registry.
  const tools = new Set(TOOL_GROUPS.flatMap((group) => group.tools as string[]))
  const groups = new Set(TOOL_GROUPS.map((group) => group.group as string))
  const profileIds = new Set(MCP_CLIENT_PROFILES.map((profile) => profile.id as string))
  assert.equal(tools.size, 399, 'unexpected registry tool count; update the skill numbers if the registry changed')
  assert.equal(groups.size, 53, 'unexpected registry group count; update the skill numbers if the registry changed')
  assert.equal(profileIds.size, 7, 'unexpected profile count')
  const identifiers = new Set([...skillText.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)].map((match) => match[0]))
  for (const identifier of identifiers) {
    assert.ok(
      tools.has(identifier) || groups.has(identifier) || PROTOCOL_IDENTIFIERS.has(identifier),
      `skill mentions unknown tool/group identifier: ${identifier}`,
    )
  }
  for (const profile of MCP_CLIENT_PROFILES) {
    assert.ok(body.includes(`\`${profile.id}\``), `skill must mention profile ${profile.id}`)
    assert.match(body, new RegExp(`\\| \`${profile.id}\` \\| ${profileToolCount(profile)} \\|`), `skill profile table must list ${profile.id} with ${profileToolCount(profile)} tools`)
  }
  for (const playbook of PLAYBOOKS) {
    assert.ok(body.includes(`| \`${playbook.id}\` |`), `skill must list playbook ${playbook.id}`)
  }
  for (const group of ['environment', 'discovery', 'memory', 'skills', 'gateway', 'artifacts']) {
    assert.ok(groups.has(group) && body.includes(`\`${group}\``), `skill must mention real group ${group}`)
  }

  // 4. Resource URIs: only real stable resources, playbooks and published skills.
  const uris = new Set([...skillText.matchAll(/(?:agentenv|skill):\/\/[^\s`),]+/g)].map((match) => match[0]))
  assert.ok(uris.size > 0, 'skill must reference docs resources')
  const playbookIds = new Set(PLAYBOOKS.map((playbook) => playbook.id))
  const staticAgentEnvUris = new Set([
    'agentenv://setup',
    'agentenv://manual',
    'agentenv://playbooks',
    'agentenv://resume',
    'agentenv://artifacts/<id>/content',
  ])
  for (const uri of uris) {
    if (uri.startsWith('agentenv://playbooks/')) {
      const id = uri.slice('agentenv://playbooks/'.length)
      assert.ok(id === '<id>' || playbookIds.has(id), `unknown playbook resource: ${uri}`)
    } else if (uri.startsWith('agentenv://')) {
      assert.ok(staticAgentEnvUris.has(uri), `unknown agentenv resource: ${uri}`)
    } else {
      assert.ok(
        uri === 'skill://mcp-aio/mcp-aio/SKILL.md' ||
          uri === 'skill://mcp-aio/playbook-<id>/SKILL.md' ||
          uri === 'skill://mcp-aio/...',
        `unknown skill URI: ${uri}`,
      )
    }
  }
  assert.ok(uris.has('skill://mcp-aio/mcp-aio/SKILL.md'), 'skill must name its published URI')

  // 5. Paths mentioned in the skill exist (build outputs must map to a real source file).
  const paths = new Set(
    [...skillText.matchAll(/(?:^|[^\w/])((?:console|agent-env-mcp-server)\/[\w./-]+|\.agents\/skills\/[\w./-]+|\.claude\/skills\/[\w./-]+|\.mcp\.json)/g)].map((match) => match[1]!),
  )
  assert.ok(paths.size >= 15, 'skill should link to the main docs and entrypoints')
  for (const path of paths) assertPathExists(path)

  // 6. Endpoints and URLs are real (each endpoint is documented in the repo).
  for (const [endpoint, sources] of ENDPOINT_SOURCES) {
    assert.ok(skillText.includes(endpoint), `skill should mention endpoint ${endpoint}`)
    assert.ok(
      sources.some((source) => readFileSync(join(repoRoot, source), 'utf8').includes(endpoint)),
      `endpoint ${endpoint} must be documented in ${sources.join(' or ')}`,
    )
  }
  const urls = new Set([...skillText.matchAll(/https:\/\/[^\s`)><]+/g)].map((match) => match[0]))
  assert.deepEqual([...urls].sort(), [
    'https://your-server.example/.well-known/mcp-setup.json',
    'https://your-server.example/mcp?profile=gateway',
  ], 'skill must only use the verified MCP AIO URLs')

  // 7. Every shell command uses real directories, npm scripts, build outputs and host ids.
  const hosts = setupHosts()
  const blocks = [...skillText.matchAll(/```sh\r?\n([\s\S]*?)```/g)].map((match) => match[1]!.trim())
  assert.ok(blocks.length >= 4, 'skill should show build, start, setup and doctor commands')
  let sawBuild = false
  let sawStdio = false
  let sawSetup = false
  for (const block of blocks) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      let dir = repoRoot
      for (const segment of line.split('&&').map((part) => part.trim())) {
        const parts = segment.split(/\s+/)
        const head = parts[0]
        if (head === 'cd') {
          assert.equal(parts.length, 2, `cd needs one directory: ${segment}`)
          dir = resolve(dir, parts[1]!)
          assert.ok(existsSync(dir) && statSync(dir).isDirectory(), `cd target must exist: ${parts[1]}`)
        } else if (head === 'npm') {
          const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }
          if (parts[1] === 'ci') {
            assert.equal(parts.length, 2, `unexpected npm ci arguments: ${segment}`)
          } else {
            assert.equal(parts[1], 'run', `only npm ci and npm run <script> are allowed: ${segment}`)
            assert.equal(parts.length, 3, `npm run needs exactly one script: ${segment}`)
            assert.ok(pkg.scripts?.[parts[2]!], `npm script must exist in ${relative(repoRoot, dir) || '.'}/package.json: ${parts[2]}`)
            if (parts[2] === 'build:server') sawBuild = true
          }
        } else if (head === 'node') {
          assert.ok(parts[1], `node command needs a script path: ${segment}`)
          const scriptAbs = resolve(dir, parts[1]!)
          const scriptRel = relative(repoRoot, scriptAbs).replace(/\\/g, '/')
          assert.ok(scriptRel === 'console/dist-server/stdio.mjs' || scriptRel === 'agent-env-mcp-server/dist/index.js', `unexpected node script: ${scriptRel}`)
          assertPathExists(scriptRel)
          const rest = parts.slice(2)
          if (scriptRel === 'console/dist-server/stdio.mjs') {
            assert.deepEqual(rest, ['--profile', 'gateway'], 'stdio command must use the gateway profile')
            assert.ok(profileIds.has('gateway'))
            sawStdio = true
          } else {
            assert.ok(rest[0] === 'setup' || rest[0] === 'doctor', `unsupported CLI command: ${rest[0]}`)
            const hostIndex = rest.indexOf('--host')
            assert.ok(hostIndex >= 0 && rest[hostIndex + 1], 'CLI command must pass --host <id>')
            assert.ok(hosts.has(rest[hostIndex + 1]!), `unknown setup host id: ${rest[hostIndex + 1]}`)
            if (rest[0] === 'setup') {
              assert.ok(rest.includes('--apply'), 'setup example must show --apply (dry-run is default)')
              sawSetup = true
            }
          }
        } else {
          assert.fail(`unexpected shell command in skill: ${segment}`)
        }
      }
    }
  }
  assert.ok(sawBuild, 'skill must show how to build the server')
  assert.ok(sawStdio, 'skill must show how to start local stdio')
  assert.ok(sawSetup, 'skill must show host setup')

  // 8. The server publishes the exact repository skill bytes under skill://mcp-aio/mcp-aio/SKILL.md.
  const deps = {
    skills: { read: async () => null },
    skillGate: { report: async () => ({ promoted: [] }) },
  } as unknown as Parameters<typeof buildPublishedSkills>[0]
  const built = await buildPublishedSkills(deps)
  const entry = built.entries.find((item) => item.frontmatter.name === REPO_SKILL_NAME)
  assert.ok(entry, 'skills/list must include the repository mcp-aio skill')
  assert.equal(entry!.uri, 'skill://mcp-aio/mcp-aio/SKILL.md')
  assert.equal(entry!.frontmatter.description, description)
  const resource = ((entry!.resources as Array<Record<string, any>>) ?? []).find((item) => item.uri === entry!.uri)
  assert.ok(resource, 'published skill must expose its SKILL.md resource')
  const expectedDigest = `sha256:${createHash('sha256').update(skillText, 'utf8').digest('hex')}`
  assert.equal(resource!.digest, expectedDigest)
  assert.equal(resource!.size, Buffer.byteLength(skillText, 'utf8'))
  const source = createSkillsSource(deps) as any
  const listed = await source.list({})
  assert.ok(listed.skills.some((item: any) => item.uri === entry!.uri), 'skills/list must serve mcp-aio')
  const read = await source.read(entry!.uri)
  assert.ok(read && 'text' in read, 'resources/read must return the repository skill as text')
  assert.equal((read as { text: string }).text, skillText, 'served skill bytes must equal the repository SKILL.md')
  const otherResource = await source.read('skill://mcp-aio/mcp-aio/README.md')
  assert.equal(otherResource, undefined, 'an unknown repository skill file is not served')
  const refUri = 'skill://mcp-aio/mcp-aio/references/protocol-quick-reference.md'
  const refResource = ((entry!.resources as Array<Record<string, any>>) ?? []).find((item) => item.uri === refUri)
  assert.ok(refResource, 'the repository skill manifest must list every supporting file')
  const refRead = await source.read(refUri)
  assert.ok(refRead && 'text' in refRead, 'supporting repository skill files must be readable')
  assert.match((refRead as { text: string }).text, /Protocol quick reference/)
  const refDigest = `sha256:${createHash('sha256').update((refRead as { text: string }).text, 'utf8').digest('hex')}`
  assert.equal(refResource!.digest, refDigest, 'supporting file digest must match served bytes')
  const rootListing = await source.readDirectory!('skill://mcp-aio/mcp-aio', {})
  assert.ok(
    rootListing?.resources.some((item: any) => item.uri === 'skill://mcp-aio/mcp-aio/references' && item.mimeType === 'inode/directory'),
    'repository skill directory lists its references directory',
  )
  const refListing = await source.readDirectory!('skill://mcp-aio/mcp-aio/references', {})
  assert.deepEqual(
    refListing?.resources.map((item: any) => [item.uri, item.mimeType]),
    [[refUri, 'text/markdown']],
    'repository skill references directory lists the supporting file',
  )

  console.log(`agent-skill: PASS (${lineCount} lines, ${tools.size} tools, ${groups.size} groups, ${profileIds.size} profiles, ${paths.size} paths, ${blocks.length} commands)`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAgentSkillTest().catch((error) => {
    console.error('agent-skill: FAIL', error)
    process.exit(1)
  })
}
