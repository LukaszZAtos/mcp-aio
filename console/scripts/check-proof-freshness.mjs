/*
  R573: proof freshness guard. The newest proof in console/docs/proof/ must
  belong to the newest functional commit: it must be at or after that commit,
  contain that commit's short hash, and (when the commit subject names a round
  such as feat(R573)) its file name must start with R<round>-.
  Run from the repository root or anywhere:
    node console/scripts/check-proof-freshness.mjs [--root <dir>]
*/
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const rootIndex = args.indexOf('--root')
const root = resolve(rootIndex >= 0 ? args[rootIndex + 1] ?? '.' : join(dirname(fileURLToPath(import.meta.url)), '..', '..'))
const CODE_PATHS = [
  'console/src',
  'console/server.ts',
  'console/server-core.ts',
  'console/agent-env-mcp-server',
  'console/scripts',
  'console/Dockerfile',
  'console/package.json',
  'integrations',
  'package.json',
  'scripts',
  'src',
  '.github/workflows',
  'agent-env-mcp-server',
  'Dockerfile',
]
const PROOF_DIR = 'console/docs/proof'

function git(pathArgs, encoding = 'utf8') {
  return execFileSync('git', ['-C', root, ...pathArgs], { encoding, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function fail(message) {
  console.error(`FAIL proof freshness: ${message}`)
  process.exit(1)
}

const codeLog = git(['log', '-1', '--format=%H%x09%ct%x09%s', '--', ...CODE_PATHS])
if (!codeLog) fail('no functional commit found in history')
const [codeHash, codeTimeText, ...subjectParts] = codeLog.split('\t')
const codeSubject = subjectParts.join('\t')
const codeTime = Number(codeTimeText)

const proofDir = join(root, PROOF_DIR)
if (!existsSync(proofDir)) fail(`${PROOF_DIR} does not exist`)
const proofFiles = readdirSync(proofDir)
  .filter((name) => /^R\d+-.*\.md$/i.test(name))
  .map((name) => ({ name, round: Number(/^R(\d+)-/i.exec(name)?.[1] ?? 0) }))
  .sort((a, b) => b.round - a.round || b.name.localeCompare(a.name))
if (proofFiles.length === 0) fail(`no R*-proof.md file in ${PROOF_DIR}`)
let newestProof = proofFiles[0]

const roundMatch = /\(R(\d+)\)/i.exec(codeSubject)
if (roundMatch) {
  const expectedPrefix = `R${roundMatch[1]}-`.toLowerCase()
  const matching = proofFiles.find((proof) => proof.name.toLowerCase().startsWith(expectedPrefix))
  if (!matching) {
    fail(`newest proof is ${proofFiles[0].name}, but newest functional commit ${codeHash.slice(0, 8)} names round R${roundMatch[1]}`)
  }
  newestProof = matching
}

const proofLog = git(['log', '-1', '--format=%H%x09%ct', '--', `${PROOF_DIR}/${newestProof.name}`])
if (!proofLog) fail(`proof ${newestProof.name} is not committed`)
const [proofHash, proofTimeText] = proofLog.split('\t')
const proofTime = Number(proofTimeText)
let ancestor = true
try {
  execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', codeHash, proofHash], { stdio: 'ignore' })
} catch {
  ancestor = false
}
if (proofHash !== codeHash && (!ancestor || proofTime < codeTime)) {
  fail(
    `proof ${newestProof.name} (${proofHash.slice(0, 8)}, ${new Date(proofTime * 1000).toISOString()}) ` +
      `is older than functional commit ${codeHash.slice(0, 8)} (${new Date(codeTime * 1000).toISOString()})`,
  )
}
const proofText = readFileSync(join(proofDir, newestProof.name), 'utf8').toLowerCase()
if (proofHash !== codeHash && !proofText.includes(codeHash.slice(0, 7).toLowerCase())) {
  fail(`proof ${newestProof.name} does not mention functional commit ${codeHash.slice(0, 8)}`)
}
// R574: a proof must also record the CI result and the production deploy
// result, not only the code hash. CI: a line with "ci" and a success word.
// Deploy: a line with "deploy"/"deployment" and a success word.
const proofLines = proofText.split('\n')
const hasCiResult = proofLines.some(
  (line) => /\bci\b/.test(line) && /\b(?:success|succeeded|successful|passed|passing|green)\b/.test(line),
)
if (!hasCiResult) fail(`proof ${newestProof.name} has no successful CI result line (CI + success)`)
const hasDeployResult = proofLines.some(
  (line) => /\bdeploy(?:ment)?\b/.test(line) && /\b(?:success|succeeded|successful)\b/.test(line),
)
if (!hasDeployResult) fail(`proof ${newestProof.name} has no successful deploy result line (deploy + success/succeeded)`)
console.log(
  `PASS proof freshness: ${newestProof.name} (${proofHash.slice(0, 8)}) covers newest functional commit ${codeHash.slice(0, 8)} (${codeSubject.slice(0, 60)})`,
)
