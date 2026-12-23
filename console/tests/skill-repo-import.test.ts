import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { frontmatterValue, installFromCheckout, listRepoSkills, parseRepoTarget, RepoCheckout } from '../agent-env-mcp-server/src/sources/repo.js'
import { config } from '../agent-env-mcp-server/src/config.js'
import { searchAllSources } from '../agent-env-mcp-server/src/sources/catalog.js'
import { defaultSources, SourceStore } from '../agent-env-mcp-server/src/store/sources.js'
import { ResilienceService, resilienceSettingsFromConfig } from '../agent-env-mcp-server/src/lib/resilience.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'

// Address forms.
const gh = 'https://github.com/a/b'
assert.deepEqual(parseRepoTarget('a/b'), { url: `${gh}.git` })
assert.deepEqual(parseRepoTarget('a/b.js@my-skill'), { url: `${gh}.js.git`, skill: 'my-skill' })
assert.deepEqual(parseRepoTarget(gh), { url: gh })
assert.deepEqual(parseRepoTarget(`${gh}/tree/dev/skills/pdf`), { url: gh, ref: 'dev', path: 'skills/pdf' })
assert.deepEqual(parseRepoTarget(`${gh}/blob/main/skills/pdf/SKILL.md`), { url: gh, ref: 'main', path: 'skills/pdf' })
assert.deepEqual(parseRepoTarget('https://gitlab.com/g/sub/r/-/tree/v1/x'), { url: 'https://gitlab.com/g/sub/r', ref: 'v1', path: 'x' })
assert.deepEqual(parseRepoTarget('https://codeberg.org/a/b/src/branch/main/x'), { url: 'https://codeberg.org/a/b', ref: 'main', path: 'x' })
assert.deepEqual(parseRepoTarget('https://skills.sh/a/b/pdf'), { url: `${gh}.git`, skill: 'pdf' })
for (const bad of ['/etc', '../x', 'file:///etc', 'ext::sh -c id', 'git@github.com:a/b.git', 'http://github.com/a/b',
  'https://user:pw@github.com/a/b', '--upload-pack=x', `${gh}/tree/main/..%2f..%2fx`]) {
  assert.throws(() => parseRepoTarget(bad), Error, bad)
}
for (const repo of ['https://127.0.0.1/a/b', 'https://localhost/a/b', 'https://169.254.169.254/a/b']) {
  await assert.rejects(listRepoSkills({ repo }, config), /SSRF_BLOCKED/)
}

assert.equal(frontmatterValue('name: x\ndescription: >-\n  two\n  lines: here\nlicense: MIT', 'description'), 'two lines: here')
assert.equal(frontmatterValue('description: "say \\"hi\\""', 'description'), 'say "hi"')

// Repository with nested, mirrored, ambiguous and hostile entries.
const root = await mkdtemp(join(tmpdir(), 'skill-repo-test-'))
const repo = join(root, 'repo')
try {
  const put = async (path: string, data: string | Buffer) => {
    await mkdir(dirname(join(repo, path)), { recursive: true })
    await writeFile(join(repo, path), data)
  }
  const md = (name: string, body = 'Do it') => `---\nname: ${name}\ndescription: Use for ${name}\n---\n\n${body}\n`
  await put('plugins/office/skills/pdf/SKILL.md', md('pdf'))
  await put('plugins/office/skills/pdf/scripts/deep/run.py', 'print(1)\n')
  await put('plugins/office/skills/pdf/logo.png', Buffer.from([0x89, 0, 1, 2]))
  await put('plugins/office/skills/pdf/.env', 'X=1')
  await put('.claude/skills/pdf/SKILL.md', md('pdf', 'Older copy'))
  await put('skills/lint/SKILL.md', md('lint'))
  await put('mirror/lint/SKILL.md', md('lint'))
  await put('skills/odd/SKILL.md', md('../../escape'))
  await put('README.md', 'not a skill')
  await symlink('/etc/passwd', join(repo, 'skills/lint/passwd'))
  await symlink('/etc/passwd', join(repo, 'mirror/lint/passwd'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd: repo, stdio: 'pipe' })
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-q', '-m', 'x')

  const checkout = await RepoCheckout.fromDir(repo)
  const found = await checkout.find()
  assert.deepEqual(found.map((s) => s.path).sort(), ['.claude/skills/pdf', 'mirror/lint', 'plugins/office/skills/pdf', 'skills/odd'],
    'nested skills are found and an identical mirror is listed once')
  assert.equal(found.find((s) => s.path === 'skills/odd')?.name, 'odd', 'an unsafe declared name falls back to the folder')

  const skills = new SkillStore(join(root, 'store'))
  const install = (options: object, target: object = {}) =>
    installFromCheckout(checkout, { url: gh, ...target }, gh, { skills, ...options })
  await assert.rejects(install({}), /Pass name, path or all/)
  await assert.rejects(install({ name: 'nope' }), /not found.*Available/)
  await assert.rejects(install({ name: 'pdf' }), /matches 2 skills\. Pass path/)

  const one = await install({ name: 'pdf' }, { path: 'plugins' })
  assert.equal(one.installed[0]?.files, 2)
  assert.deepEqual(one.installed[0]?.skippedFiles.map((f) => f.path).sort(), ['.env'])
  const pdf = (await skills.read('pdf'))!
  assert.equal(pdf.description, 'Use for pdf')
  assert.equal(pdf.instructions.trim(), 'Do it', 'upstream frontmatter is not duplicated')
  assert.equal(await readFile(join(pdf.dir, 'scripts/deep/run.py'), 'utf8'), 'print(1)\n')
  assert.match(pdf.sourceUrl!, new RegExp(checkout.commit))

  assert.deepEqual(await readFile(join(pdf.dir, 'logo.png')), Buffer.from([0x89, 0, 1, 2]), 'binary bytes are exact')
  const again = await install({ name: 'pdf' }, { path: 'plugins' })
  assert.equal(again.installed.length, 0)
  assert.equal(again.unchanged[0]?.slug, 'pdf', 'a repeated import changes nothing')
  await writeFile(join(pdf.dir, 'scripts/deep/run.py'), 'edited\n')
  await assert.rejects(install({ name: 'pdf' }, { path: 'plugins' }), /different content.*edited.*overwrite/)
  assert.equal(await readFile(join(pdf.dir, 'scripts/deep/run.py'), 'utf8'), 'edited\n', 'a local edit is kept')
  const all = await install({ all: true })
  assert.deepEqual(all.installed.map((s) => s.name).sort(), ['lint', 'odd'])
  assert.equal(all.skipped.length, 2, 'the installed name and the ambiguous one are reported')
  const lint = all.installed.find((s) => s.name === 'lint')!
  assert.deepEqual(lint.skippedFiles, [{ path: 'passwd', reason: 'symlink or submodule' }])
  assert.deepEqual((await skills.read('lint'))!.files, ['SKILL.md'])
  const replaced = (await install({ name: 'pdf', overwrite: true }, { path: '.claude' })).installed[0]!
  assert.equal(replaced.version, 'v2')
  assert.deepEqual(replaced.extraFiles, ['logo.png', 'scripts/deep/run.py'])

  // One search covers every source, and a broken source is reported.
  const cfg = { ...config, skillsShApi: 'https://skills.sh/api' }
  const sources = new SourceStore(join(root, 'sources.json'), join(root, 'cache'), defaultSources(cfg))
  await sources.init()
  const realFetch = globalThis.fetch
  globalThis.fetch = async (input) => String(input).startsWith('https://skills.sh/')
    ? Response.json({ skills: [{ source: 'a/b', skillId: 'pdf-tools' }, { source: 'c/d', skillId: 'pdf' }] })
    : new Response('', { status: 503 })
  try {
    const { hits, failed } = await searchAllSources(sources, cfg, 'pdf')
    assert.deepEqual(hits.map((hit) => hit.install), [{ repo: 'c/d@pdf' }, { repo: 'a/b@pdf-tools' }])
    assert.deepEqual(failed.map((item) => item.sourceId), ['anthropic-skills'])
  } finally {
    globalThis.fetch = realFetch
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
const policy = new ResilienceService(resilienceSettingsFromConfig({ ...config, toolTimeoutMs: 15_000, toolTimeoutOverrides: {} }), join(root, 'unused.json'))
assert.equal(policy.dispatchTimeout({ tool: 'skill_import' }), 180_000, 'dispatch does not cut a long import')
assert.equal(policy.dispatchTimeout({ tool: 'memory_get' }), 15_000)
const operator = resilienceSettingsFromConfig({ ...config, toolTimeoutOverrides: { skill_import: 5_000 } })
assert.equal(operator.timeoutOverrides.skill_import, 5_000, 'an operator override wins')
console.log('skill-repo-import: ok')
