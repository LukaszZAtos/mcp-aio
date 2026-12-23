/**
 * R473: one shared redactor on every tool/error/log output, and text reads
 * above 64 KiB that never cut a UTF-8 character or hide a cap.
 *
 * Run from console/:
 *   npx tsx tests/r473-secret-redaction.test.ts
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { McpServer } from '@modelcontextprotocol/server'

import { config as consoleConfig } from '../agent-env-mcp-server/src/config.js'
import { GitService } from '../agent-env-mcp-server/src/git/service.js'
import { registerGitTools } from '../agent-env-mcp-server/src/tools/git.js'
import { registerWorkspaceTools } from '../agent-env-mcp-server/src/tools/workspace.js'
import { capText } from '../agent-env-mcp-server/src/lib/result.js'
import {
  redactMessage,
  redactText,
  redactTextKeepingFreshToken,
  redactToolResultForTool,
} from '../agent-env-mcp-server/src/lib/redact.js'
import { formatSafeError } from '../agent-env-mcp-server/src/lib/safe-log.js'
import { runInDirectory } from '../agent-env-mcp-server/src/sandbox/runner.js'
import { ProcessManager } from '../agent-env-mcp-server/src/runtime/processes.js'
import { config as rootConfig } from '../../agent-env-mcp-server/src/config.js'
import { formatBytes as rootFormatBytes } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { redactText as rootRedactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import { registerWorkspaceTools as registerRootWorkspace } from '../../agent-env-mcp-server/src/tools/workspace.js'

const execFileAsync = promisify(execFile)

type Handler = (args: Record<string, unknown>) => Promise<any>

function captureServer(): { server: McpServer; handlers: Map<string, Handler> } {
  const handlers = new Map<string, Handler>()
  const server = {
    registerTool(name: string, _definition: unknown, handler: Handler) {
      handlers.set(name, handler)
    },
  } as unknown as McpServer
  return { server, handlers }
}

function textOf(result: any): string {
  return ((result?.content ?? []) as Array<{ type?: string; text?: string }>)
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
}

async function main(): Promise<void> {
  const root = join('/tmp', `r473-secret-read-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(root, 'workspace')
  const sandbox = join(root, 'sandbox')
  await mkdir(workspace, { recursive: true })
  await mkdir(sandbox, { recursive: true })

  const fakeUrlToken = 'r473-url-token-abcdef123456'
  const fakeStderrToken = 'ghp_r473stderrTOKEN0123456789ab'
  const fakeQueryToken = 'r473-query-token-abcdef123456'
  const fakeHeaderToken = 'r473-header-token-abcdef123456'
  const fakeEnvKey = 'r473-env-key-abcdef123456'
  const fakePat = 'github_pat_r473PAT0123456789abcdef'
  const fakeSlack = 'xoxb-473-000000000000-abcdefghijklmnop'
  const fakeAws = 'AKIAR473FIXTURE00001'
  const fakePassword = 'r473-password-value-123456'
  const previousKey = process.env.R473_SIGNING_KEY

  try {
    // 1. Shared redactor: URL userinfo keeps its shape, every listed form is removed.
    const text = [
      `https://user:${fakeUrlToken}@github.com/octo/demo.git`,
      `https://github.com/octo/demo.git?access_token=${fakeQueryToken}&ref=main`,
      `Authorization: Bearer ${fakeHeaderToken}`,
      `R473_SIGNING_KEY=${fakeEnvKey}`,
      `password=${fakePassword}`,
      fakePat,
      fakeSlack,
      fakeAws,
    ].join('\n')
    process.env.R473_SIGNING_KEY = fakeEnvKey
    const safe = redactText(text)
    assert.ok(safe.includes('https://user:***@github.com/octo/demo.git'), 'URL username stays readable and the token becomes ***')
    assert.ok(!safe.includes(fakeUrlToken))
    for (const token of [fakeQueryToken, fakeHeaderToken, fakeEnvKey, fakePassword, fakePat, fakeSlack, fakeAws]) {
      assert.equal(safe.includes(token), false, `shared redactor must remove ${token}`)
    }
    const safeRoot = rootRedactText(text)
    assert.ok(safeRoot.includes('https://user:***@github.com/octo/demo.git'), 'standalone keeps the readable URL shape')
    for (const token of [fakeUrlToken, fakeQueryToken, fakeHeaderToken, fakeEnvKey, fakePassword, fakePat, fakeSlack, fakeAws]) {
      assert.equal(safeRoot.includes(token), false, `standalone redactor must remove ${token}`)
    }
    assert.ok(!formatSafeError(new Error(text), { includeMessage: true }).includes(fakeHeaderToken), 'log line is redacted')
    assert.equal(JSON.stringify(redactMessage({ nested: { password: fakePassword, note: `token=${fakeEnvKey}` } })).includes(fakeEnvKey), false)
    assert.equal(JSON.stringify(redactToolResultForTool({ content: [{ type: 'text', text: fakePat }] }, 'git_status')).includes(fakePat), false)

    // A fresh token is the one value a token-delivery tool must still return.
    const fresh = 'aenv_R473FRESHTOKEN0123456789'
    const freshResult = redactToolResultForTool(
      { content: [{ type: 'text', text: JSON.stringify({ token: fresh, host: `https://user:${fakeUrlToken}@host/repo` }) }] },
      'token_create',
    )
    const freshText = textOf(freshResult)
    assert.ok(freshText.includes(fresh), 'fresh token field survives its own delivery call')
    assert.ok(!freshText.includes(fakeUrlToken), 'fresh delivery still redacts other secrets')
    assert.ok(redactTextKeepingFreshToken(`{"token":"${fresh}"}`).includes(fresh))

    // 2. A git tool with a token in the remote URL: real Git config, real git_status output.
    const gitDir = join(workspace, 'git-repo')
    await mkdir(gitDir, { recursive: true })
    await execFileAsync('git', ['init', '-b', 'main'], { cwd: gitDir })
    const baseConfig = await (await import('node:fs/promises')).readFile(join(gitDir, '.git', 'config'), 'utf8')
    await writeFile(
      join(gitDir, '.git', 'config'),
      [
        baseConfig.trimEnd(),
        '[remote "origin"]',
        `\turl = ext::https://user:${fakeUrlToken}@example.invalid/repo.git`,
        '',
      ].join('\n'),
      'utf8',
    )
    const gitTools = captureServer()
    const gitConfig = { ...consoleConfig, home: root, workspaceDir: gitDir, sandboxDir: sandbox }
    registerGitTools(gitTools.server, new GitService(gitConfig), { sessionId: 'r473', agent: 'r473' })
    const gitStatusHandler = gitTools.handlers.get('git_status')
    assert.ok(gitStatusHandler)
    const gitResult = await gitStatusHandler({})
    const gitText = textOf(gitResult)
    assert.equal(gitText.includes(fakeUrlToken), false, 'git_status must not return the remote token')
    assert.ok(gitText.includes('https://user:***@example.invalid/repo.git'), 'git_status keeps the readable remote URL shape')

    // 3. A failing command whose stderr carries a token: real child process output.
    const sandboxResult = await runInDirectory({
      backend: 'directory',
      command: `printf '%s\\n' 'fatal: Authorization: Bearer ${fakeStderrToken}' >&2; exit 1`,
      cwd: sandbox,
      rootDir: sandbox,
      limits: { timeoutMs: 10_000, maxMemoryMb: 256, maxCpuSeconds: 5, maxOutputBytes: 20_000 },
      secrets: {},
      secretNames: [],
      egress: { mode: 'closed', hosts: [] },
      dockerBinary: 'docker',
      dockerImage: 'node:22-alpine',
      shell: process.platform === 'win32' ? 'sh' : '/bin/sh',
    })
    const sandboxText = redactText(JSON.stringify({ stderr: sandboxResult.stderr, exitCode: sandboxResult.exitCode }))
    assert.equal(sandboxText.includes(fakeStderrToken), false, 'stderr token is redacted before reaching the caller')
    assert.ok(sandboxText.includes('[REDACTED]'))

    const procManager = new ProcessManager({ ...gitConfig, shell: process.platform === 'win32' ? 'bash' : '/bin/bash', allowUnsafeCommands: false })
    const proc = await procManager.start({
      command: `printf '%s\\n' 'Authorization: Bearer ${fakeStderrToken}' >&2; exit 1`,
      workdir: 'sandbox',
    })
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (procManager.get(proc.id)?.status !== 'running') break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const procLogs = procManager.logs(proc.id, 100)
    const procText = JSON.stringify(procLogs)
    assert.equal(procText.includes(fakeStderrToken), false, 'background process log and command summary are redacted')
    await procManager.stopAll()

    // 4. 64 KiB+ reads: full, middle offset and near the end, with multibyte characters crossing 65536 bytes.
    const lines: string[] = []
    let totalBytes = 0
    for (let index = 1; index <= 700; index += 1) {
      const line = `R473 line ${String(index).padStart(4, '0')}: ${index % 7 === 0 ? '😀 boundary character ' : ''}${'x'.repeat(140)}`
      lines.push(line)
      totalBytes += Buffer.byteLength(`${line}\n`, 'utf8')
    }
    const fileContent = `${lines.join('\n')}\n`
    const filePath = join(workspace, 'large-r473.txt')
    await writeFile(filePath, fileContent, 'utf8')
    assert.ok(Buffer.byteLength(fileContent, 'utf8') > 65_536, `fixture must exceed 64 KiB (got ${Buffer.byteLength(fileContent, 'utf8')})`)
    assert.ok(totalBytes > 65_536)

    const readApp = captureServer()
    const readConfig = { ...consoleConfig, home: root, workspaceDir: workspace, sandboxDir: sandbox }
    registerWorkspaceTools(readApp.server, { ...readConfig, maxOutputChars: 200_000 })
    const fsRead = readApp.handlers.get('fs_read')
    assert.ok(fsRead)

    const fullRead = await fsRead({ path: 'large-r473.txt' })
    const fullJson = JSON.parse(textOf(fullRead))
    assert.equal(fullJson.content, fileContent, 'full read returns the complete 64 KiB+ body in one pass')
    assert.ok(!fullRead.content[0].text.includes('\uFFFD'), 'no replacement character from a split UTF-8 sequence')

    const middleLine = 360
    const middleRead = await fsRead({ path: 'large-r473.txt', startLine: middleLine, endLine: middleLine + 4 })
    const middleJson = JSON.parse(textOf(middleRead))
    assert.equal(middleJson.content, lines.slice(middleLine - 1, middleLine + 4).join('\n'), 'middle offset read returns exactly those lines')

    const endLine = 695
    const endRead = await fsRead({ path: 'large-r473.txt', startLine: endLine, endLine: 700 })
    const endJson = JSON.parse(textOf(endRead))
    assert.equal(endJson.content, lines.slice(endLine - 1, 700).join('\n'), 'near-end offset read returns the exact tail')

    // A capped read states its cap and the real size, and never splits the character at the cut.
    const capInput = `${'a'.repeat(99)}😀${'b'.repeat(200)}`
    const capped = capText(capInput, 100)
    assert.equal(capped.truncated, true)
    assert.equal(/[\uD800-\uDFFF]/.test(capped.text.replace(/😀/g, '')), false, 'no lone surrogate at the cut')
    assert.ok(capped.text.includes(`cap 100 chars, total ${capInput.length} chars`))
    assert.match(capped.text, /truncated \d+ chars/)

    // Root standalone read path: full, offset mid and near end through its own fs_read handler.
    const rootApp = captureServer()
    registerRootWorkspace(rootApp.server, { ...rootConfig, home: root, workspaceDir: workspace, sandboxDir: sandbox, maxOutputChars: 200_000 })
    const rootFsRead = rootApp.handlers.get('fs_read')
    assert.ok(rootFsRead)
    const rootBytes = Buffer.byteLength(fileContent, 'utf8')
    const rootFull = await rootFsRead({ path: 'large-r473.txt', offset: 1, limit: 700 })
    const rootFullText = textOf(rootFull)
    assert.match(rootFullText, /\((?:700|701) lines, /, 'root fs_read reports the real line count')
    assert.ok(rootFullText.includes(rootFormatBytes(rootBytes)), 'root fs_read reports real bytes, not character count')
    assert.ok(rootFullText.includes('R473 line 0001:') && rootFullText.includes('R473 line 0700:'), 'root full read covers head and tail')
    const rootMid = await rootFsRead({ path: 'large-r473.txt', offset: 360, limit: 5 })
    const rootMidText = textOf(rootMid)
    assert.ok(rootMidText.includes('R473 line 0360:') && rootMidText.includes('R473 line 0364:'))
    assert.equal(rootMidText.includes('R473 line 0365:'), false)
    const rootEnd = await rootFsRead({ path: 'large-r473.txt', offset: 695, limit: 10 })
    const rootEndText = textOf(rootEnd)
    assert.ok(rootEndText.includes('R473 line 0695:') && rootEndText.includes('R473 line 0700:'))
    assert.ok(rootEndText.includes(rootFormatBytes(rootBytes)))

    console.log('PASS R473 secret redaction and 64 KiB reads: shared redactor, git remote, failing stderr, full/mid/end reads')
  } finally {
    if (previousKey === undefined) delete process.env.R473_SIGNING_KEY
    else process.env.R473_SIGNING_KEY = previousKey
    await rm(root, { recursive: true, force: true })
  }
}

await main()
