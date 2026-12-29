import { execFile } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import type { Config } from '../../agent-env-mcp-server/src/config.js'
import type { GitService } from '../../agent-env-mcp-server/src/git/service.js'

const execFileAsync = promisify(execFile)

/** Where the Git panel keeps its demo repository, inside the agent home. */
export const DEMO_GIT_DIRNAME = 'demo-repo'

const SEED_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
  HOME: process.env.HOME ?? '/tmp',
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'MCP-AIO Demo',
  GIT_AUTHOR_EMAIL: 'demo@mcp-aio.local',
  GIT_COMMITTER_NAME: 'MCP-AIO Demo',
  GIT_COMMITTER_EMAIL: 'demo@mcp-aio.local',
  GIT_AUTHOR_DATE: '2026-01-15T09:00:00+00:00',
  GIT_COMMITTER_DATE: '2026-01-15T09:00:00+00:00',
}

const SEED_FILES: Record<string, string> = {
  'README.md': [
    '# Pipeline demo',
    '',
    'A small repository the console Git panel works on.',
    'The content is fixed, so the panel shows the same commit, status and diff',
    'on every start and on every machine.',
    '',
  ].join('\n'),
  'src/pipeline.ts': [
    'export type Step = { id: string; retries: number }',
    '',
    'export function retryBudget(steps: Step[]): number {',
    '  return steps.reduce((total, step) => total + step.retries, 0)',
    '}',
    '',
  ].join('\n'),
  'docs/architecture.md': [
    '# Architecture',
    '',
    'The pipeline runs three stages: intake, scoring and delivery.',
    'Each stage reports its own timing to the trace store.',
    '',
  ].join('\n'),
  'tests/pipeline.test.ts': [
    "import assert from 'node:assert/strict'",
    "import { test } from 'node:test'",
    '',
    "import { retryBudget } from '../src/pipeline.js'",
    '',
    "test('retry budget adds every step', () => {",
    "  assert.equal(retryBudget([{ id: 'a', retries: 2 }, { id: 'b', retries: 1 }]), 3)",
    '})',
    '',
  ].join('\n'),
}

/** The working-tree change the demo repository starts with. */
const SEED_CHANGE = [
  '# Architecture',
  '',
  'The pipeline runs three stages: intake, scoring and delivery.',
  'Each stage reports its own timing to the trace store.',
  '',
  '## Failure handling',
  '',
  'A failed stage is retried from its retry budget before the run is marked failed.',
  '',
].join('\n')

const SEED_UNTRACKED = [
  'export function healthCheck(ready: boolean): string {',
  "  return ready ? 'ok' : 'degraded'",
  '}',
  '',
].join('\n')

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd, env: SEED_ENV, timeout: 30_000, windowsHide: true })
}

/**
 * Build the deterministic demo repository the Git view renders.
 *
 * The view must never mirror the product checkout: a raw `git diff` of a working
 * tree shows whatever the developer has edited, differs between machines and CI,
 * and can carry any language. This repository holds fixed English files, one
 * fixed commit, one fixed unstaged change and one fixed untracked file.
 */
export async function createDemoGitService(config: Config): Promise<GitService> {
  const dir = join(config.home, DEMO_GIT_DIRNAME)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  for (const [rel, content] of Object.entries(SEED_FILES)) {
    const abs = join(dir, rel)
    await mkdir(dirname(abs), { recursive: true })
    await writeFile(abs, content, 'utf8')
  }
  await git(dir, ['init', '-b', 'main'])
  await git(dir, ['add', '--all'])
  await git(dir, ['commit', '-m', 'feat: seed the pipeline demo repository'])
  await writeFile(join(dir, 'docs/architecture.md'), SEED_CHANGE, 'utf8')
  await writeFile(join(dir, 'src/health-check.ts'), SEED_UNTRACKED, 'utf8')
  const { GitService } = await import('../../agent-env-mcp-server/src/git/service.js')
  return new GitService({ ...config, workspaceDir: dir })
}
