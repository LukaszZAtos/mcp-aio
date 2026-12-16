/**
 * Guard against ESM/CJS export drift in the built package.
 *
 * Node 20 once failed at link time with
 *   SyntaxError: The requested module '../tools/git.js' does not provide
 *   an export named 'requireRepository'
 * while Node 22 and 24 passed the same file. This test checks the built
 * JavaScript before running the CLI: every file is pure ESM (no
 * module.exports, no exports.*, no require('...')), every named import
 * resolves to a real named export in its target, and the modules that run
 * support, upgrade, state and assist load their exports on the current Node.
 */
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distRoot = join(packageRoot, 'dist')

async function listJsFiles(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listJsFiles(path)))
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(path)
  }
  return out.sort()
}

function parseModule(source) {
  const exports = new Set()
  const namedImports = []
  const reexports = []
  const stars = []
  const addName = (raw) => {
    const name = raw.trim()
    if (!name || name.startsWith('type ')) return null
    return name
  }

  for (const match of source.matchAll(/export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g)) exports.add(match[1])
  for (const match of source.matchAll(/export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) exports.add(match[1])
  if (/export\s+default\b/.test(source)) exports.add('default')

  for (const match of source.matchAll(/export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g)) {
    const from = match[2]
    for (const part of match[1].split(',')) {
      const spec = addName(part)
      if (!spec) continue
      const [local, exported] = spec.split(/\s+as\s+/).map((value) => value.trim())
      const exportedName = exported || local
      if (from) {
        exports.add(exportedName)
        reexports.push({ file: from, imported: local, exported: exportedName })
      } else {
        exports.add(exportedName)
      }
    }
  }

  for (const match of source.matchAll(/export\s+\*\s+(?:as\s+([A-Za-z_$][\w$]*)\s+)?from\s*['"]([^'"]+)['"]/g)) {
    if (match[1]) exports.add(match[1])
    else stars.push(match[2])
  }

  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const from = match[2]
    if (!from.startsWith('.')) continue
    for (const part of match[1].split(',')) {
      const spec = addName(part)
      if (!spec) continue
      const imported = spec.split(/\s+as\s+/)[0].trim()
      namedImports.push({ file: from, imported })
    }
  }

  const hasDefaultImport = [...source.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,\s*\{[^}]*\}\s*)?from\s*['"]([^'"]+)['"]/g)].map((match) => match[2])
  for (const file of hasDefaultImport) {
    if (file.startsWith('.')) namedImports.push({ file, imported: 'default' })
  }
  const hasNamespaceImport = [...source.matchAll(/import\s+\*\s+as\s+[A-Za-z_$][\w$]*\s+from\s*['"]([^'"]+)['"]/g)].map((match) => match[1])
  for (const file of hasNamespaceImport) {
    if (file.startsWith('.')) namedImports.push({ file, imported: null })
  }
  const hasSideEffectImport = [...source.matchAll(/import\s*['"]([^'"]+)['"]/g)].map((match) => match[1])
  for (const file of hasSideEffectImport) {
    if (file.startsWith('.')) namedImports.push({ file, imported: null })
  }

  return { exports, namedImports, reexports, stars }
}

function resolveRelative(fromFile, specifier) {
  return resolve(dirname(fromFile), specifier)
}

test('the built package is pure ESM and every named import resolves to an export', async () => {
  const files = await listJsFiles(distRoot)
  assert.ok(files.length > 20, 'dist has built modules')
  const parsed = new Map()
  for (const file of files) parsed.set(file, parseModule(await readFile(file, 'utf8')))

  for (const file of files) {
    const source = await readFile(file, 'utf8')
    const short = relative(packageRoot, file)
    assert.equal(/\bmodule\.exports\b/.test(source), false, `${short} must not use module.exports`)
    assert.equal(/(?<![\w.$])exports\.[A-Za-z_$]/.test(source), false, `${short} must not use exports.*`)
    assert.equal(/\bcreateRequire\b/.test(source), false, `${short} must not create a CJS require`)
    assert.equal(/\brequire\s*\(\s*['"]/.test(source), false, `${short} must not call require() on a module`)
    assert.equal(/\b__dirname\b|\b__filename\b/.test(source), false, `${short} must not use CommonJS globals`)
  }

  const exportCache = new Map()
  function exportsOf(file, seen = new Set()) {
    if (exportCache.has(file)) return exportCache.get(file)
    if (seen.has(file)) return new Set()
    seen.add(file)
    const info = parsed.get(file)
    assert.ok(info, `import target exists: ${relative(packageRoot, file)}`)
    const names = new Set(info.exports)
    for (const star of info.stars) {
      for (const name of exportsOf(resolveRelative(file, star), seen)) {
        if (name !== 'default') names.add(name)
      }
    }
    exportCache.set(file, names)
    return names
  }

  for (const file of files) {
    const info = parsed.get(file)
    const short = relative(packageRoot, file)
    for (const reexport of info.reexports) {
      const target = resolveRelative(file, reexport.file)
      assert.ok(parsed.has(target), `${short} re-exports from a built file: ${reexport.file}`)
      assert.ok(
        exportsOf(target).has(reexport.imported),
        `${short} re-exports '${reexport.imported}' from ${reexport.file}, but it is not exported there`,
      )
    }
    for (const item of info.namedImports) {
      const target = resolveRelative(file, item.file)
      assert.ok(parsed.has(target), `${short} imports a built file: ${item.file}`)
      if (item.imported === null) continue
      assert.ok(
        exportsOf(target).has(item.imported),
        `${short} imports '${item.imported}' from ${item.file}, but that module does not export it`,
      )
    }
  }
})

test('git helpers are exported once as ESM and imported as a namespace', async () => {
  const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
  assert.equal(packageJson.type, 'module', 'package is ESM')
  const gitSource = await readFile(join(packageRoot, 'src/tools/git.ts'), 'utf8')
  assert.equal(/\bmodule\.exports\b|\bexports\./.test(gitSource), false, 'git helpers are ESM only')
  assert.match(gitSource, /export async function requireRepository\b/)
  assert.match(gitSource, /export async function resolveDir\b/)
  assert.match(gitSource, /export async function runGit\b/)
  assert.match(gitSource, /export function registerGitTools\b/)

  for (const importer of ['src/ai/assist-runner.ts', 'src/index.ts']) {
    const source = await readFile(join(packageRoot, importer), 'utf8')
    assert.equal(
      /import\s*\{[^}]*\}\s*from\s*['"]\.{1,2}\/tools\/git\.js['"]/.test(source),
      false,
      `${importer} must not use named imports from git.js`,
    )
    assert.match(source, /import \* as gitToolkit from ['"]\.{1,2}\/tools\/git\.js['"]/, `${importer} imports git.js as a namespace`)
  }

  const git = await import(pathToFileURL(join(distRoot, 'tools/git.js')).href)
  for (const name of ['runGit', 'resolveDir', 'requireRepository', 'registerGitTools']) {
    assert.equal(typeof git[name], 'function', `dist/tools/git.js exports ${name}`)
  }
  assert.deepEqual(Object.keys(git).sort(), ['registerGitTools', 'requireRepository', 'resolveDir', 'runGit'])

  const assist = await import(pathToFileURL(join(distRoot, 'ai/assist-runner.js')).href)
  for (const name of ['runSummarize', 'runReview', 'runCommitMessage', 'runExplainError', 'runChangelog', 'runAssistTool']) {
    assert.equal(typeof assist[name], 'function', `dist/ai/assist-runner.js exports ${name}`)
  }
})

test('support, upgrade and state modules load and expose their commands', async () => {
  const support = await import(pathToFileURL(join(distRoot, 'support.js')).href)
  assert.equal(typeof support.runSupportCommand, 'function')
  assert.equal(typeof support.scanSecrets, 'function')
  const upgrade = await import(pathToFileURL(join(distRoot, 'upgrade.js')).href)
  assert.equal(typeof upgrade.runUpgradeCommand, 'function')
  const state = await import(pathToFileURL(join(distRoot, 'store/state-archive.js')).href)
  for (const name of ['exportState', 'importState', 'verifyState', 'runStateCommand']) {
    assert.equal(typeof state[name], 'function', `dist/store/state-archive.js exports ${name}`)
  }
})

test('smoke.mjs inspects the tarball without rebuilding dist', async () => {
  const source = await readFile(join(packageRoot, 'scripts/smoke.mjs'), 'utf8')
  const packLine = source.split('\n').find((line) => line.includes("'npm', ['pack'") && line.includes('--dry-run'))
  assert.ok(packLine, 'smoke.mjs runs npm pack --dry-run')
  assert.match(packLine, /'--ignore-scripts'/, 'dry-run pack must not run prepack and rewrite dist during tests')
  assert.match(packLine, /'--json'/)
})
