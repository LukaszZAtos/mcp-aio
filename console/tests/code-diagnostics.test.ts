import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  detectDiagnosticsTool,
  parseCargoJsonDiagnostics,
  parseGoVetDiagnostics,
  parsePyrightJsonDiagnostics,
  parseRuffJsonDiagnostics,
  parseTscDiagnostics,
  runCodeDiagnostics,
} from '../agent-env-mcp-server/src/lib/code-diagnostics.js'

async function main() {
  // 1. Parser tests for all 5 toolchains
  const tsc = parseTscDiagnostics(
    'src/app.ts(12,5): error TS2322: Type \'string\' is not assignable to type \'number\'.\n',
  )
  assert.equal(tsc.length, 1)
  assert.equal(tsc[0]?.code, 'TS2322')
  assert.equal(tsc[0]?.line, 12)
  assert.equal(tsc[0]?.column, 5)
  assert.equal(tsc[0]?.severity, 'error')

  const ruff = parseRuffJsonDiagnostics(
    JSON.stringify([{ filename: 'app.py', code: 'F401', message: 'unused import', location: { row: 3, column: 8 } }]),
  )
  assert.equal(ruff.length, 1)
  assert.equal(ruff[0]?.code, 'F401')

  const pyright = parsePyrightJsonDiagnostics(
    JSON.stringify({ generalDiagnostics: [{ file: 'main.py', severity: 'error', rule: 'reportArgumentType', message: 'bad arg', range: { start: { line: 4, character: 2 } } }] }),
  )
  assert.equal(pyright.length, 1)
  assert.equal(pyright[0]?.line, 5)
  assert.equal(pyright[0]?.column, 3)

  const go = parseGoVetDiagnostics('cmd/main.go:18:4: printf format %s has arg of wrong type int\n')
  assert.equal(go.length, 1)
  assert.equal(go[0]?.file, 'cmd/main.go')
  assert.equal(go[0]?.line, 18)

  const cargo = parseCargoJsonDiagnostics(
    JSON.stringify({
      reason: 'compiler-message',
      message: { level: 'error', message: 'cannot borrow as mutable', code: { code: 'E0596' }, spans: [{ file_name: 'src/lib.rs', line_start: 9, column_start: 5, is_primary: true }] },
    }),
  )
  assert.equal(cargo.length, 1)
  assert.equal(cargo[0]?.code, 'E0596')

  // 2. Auto-detection + mock runner + path traversal refusal
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-diag-'))
  try {
    await writeFile(join(dir, 'tsconfig.json'), '{}', 'utf8')
    assert.equal(detectDiagnosticsTool(dir), 'tsc')

    const cfg = { ...baseConfig, home: dir, workspaceDir: dir }
    const res = await runCodeDiagnostics(cfg, { path: '.' }, {
      execRunner: async () => ({
        stdout: 'src/index.ts(2,10): error TS1005: Expected semicolon.\n',
        stderr: '',
        exitCode: 2,
      }),
    })
    assert.equal(res.ok, false)
    assert.equal(res.tool, 'tsc')
    assert.equal(res.errorCount, 1)
    assert.equal(res.diagnostics[0]?.code, 'TS1005')

    await assert.rejects(() => runCodeDiagnostics(cfg, { path: '../outside' }))
    console.log('PASS code-diagnostics tests (tsc, ruff, pyright, go vet, cargo, traversal guard)')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
