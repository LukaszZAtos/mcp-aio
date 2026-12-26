/**
 * Root site R249 OAuth conformance data suite: the R245 card must show only
 * facts from the repository checklist, proof and test suite, note that no
 * production bug was found, and carry full six-language copy. Run from
 * console/:
 *   npx tsx tests/site-oauth-conformance-data.test.ts
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { OAUTH_CONFORMANCE_FACTS } from '../../src/oauth-conformance-data.ts'
import { PLAN } from '../scripts/test-plan.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (path: string) => readFile(join(root, path), 'utf8')

const POLISH_ONLY = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/
const POLISH_GUARDS = [
  'Zgodność OAuth',
  'Lista kontrolna',
  'Brak błędu w serwerze',
  'Pozytywne',
  'Negatywne',
  'CIMD najpierw',
]

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return ['array', value.length, value.length ? shape(value[0]) : null]
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, shape(item)]),
    )
  }
  return typeof value
}

async function main(): Promise<void> {
  const [conformance, proof, testSource, runbook, transport, oauthSource, section, chart, lazyEn] =
    await Promise.all([
      read('console/docs/oauth-conformance.md'),
      read('console/docs/proof/r245-t33-oauth-conformance.md'),
      read('console/tests/oauth-discovery.test.ts'),
      read('console/docs/operator-runbook.md'),
      read('console/docs/transport-conformance.md'),
      read('console/src/server/oauth.ts'),
      read('src/sections/Control.tsx'),
      read('src/components/charts/OAuthConformanceChart.tsx'),
      read('src/i18n/copy/lazy-en.ts'),
    ])

  // Every documented path exists and has readable content.
  for (const [name, path] of Object.entries(OAUTH_CONFORMANCE_FACTS.docs)) {
    assert.ok((await read(path)).length > 0, `docs.${name} exists: ${path}`)
  }

  // Checklist table: 11 rows, every row Pass, with positive and negative evidence.
  const rows = conformance
    .split('\n')
    .filter((line) => /^\|\s*\d+\s*\|/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
  assert.equal(rows.length, OAUTH_CONFORMANCE_FACTS.totalPoints, 'checklist has 11 rows')
  assert.deepEqual(rows.map((row) => Number(row[0])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  for (const row of rows) {
    assert.equal(row.length, 6, `row ${row[0]} has six columns`)
    assert.equal(row[2], '**Pass**', `row ${row[0]} is Pass`)
    assert.ok((row[3] ?? '').length > 20, `row ${row[0]} has positive test evidence`)
    assert.ok((row[4] ?? '').length > 20, `row ${row[0]} has negative test evidence`)
  }
  assert.equal(OAUTH_CONFORMANCE_FACTS.round, 'R245')
  assert.equal(OAUTH_CONFORMANCE_FACTS.standard, 'MCP 2026-07-28')
  assert.equal(OAUTH_CONFORMANCE_FACTS.testSuite, 'runOAuthConformanceSuite')
  assert.ok(conformance.includes(OAUTH_CONFORMANCE_FACTS.testSuite), 'checklist names the conformance suite')
  assert.ok(proof.includes(OAUTH_CONFORMANCE_FACTS.testSuite), 'proof names the conformance suite')
  assert.ok(testSource.includes(`async function ${OAUTH_CONFORMANCE_FACTS.testSuite}`), 'test defines the conformance suite')
  assert.ok(testSource.includes(OAUTH_CONFORMANCE_FACTS.passLine), 'test prints the PASS line')
  assert.ok(proof.includes(OAUTH_CONFORMANCE_FACTS.passLine), 'proof records the PASS line')

  // Area split 4 / 5 / 2 matches rows 1-4, 5-9 and 10-11.
  assert.deepEqual(
    OAUTH_CONFORMANCE_FACTS.groups.map((group) => [group.id, group.count]),
    [['rfc9207', 4], ['rfc8707', 5], ['cimd', 2]],
  )
  assert.equal(OAUTH_CONFORMANCE_FACTS.groups.reduce((sum, group) => sum + group.count, 0), 11)
  assert.equal(OAUTH_CONFORMANCE_FACTS.items.length, 11)
  assert.deepEqual(OAUTH_CONFORMANCE_FACTS.items.filter((item) => item.group === 'rfc9207').map((item) => item.id), [
    'rfc9207Metadata', 'rfc9207Success', 'rfc9207Errors', 'rfc9207Hardening',
  ])
  assert.deepEqual(OAUTH_CONFORMANCE_FACTS.items.filter((item) => item.group === 'rfc8707').map((item) => item.id), [
    'rfc8707Authorize', 'rfc8707Code', 'rfc8707Refresh', 'rfc8707ClientCredentials', 'rfc8707IdJag',
  ])
  assert.deepEqual(OAUTH_CONFORMANCE_FACTS.items.filter((item) => item.group === 'cimd').map((item) => item.id), [
    'cimdFirst', 'dcrFallback',
  ])
  assert.equal(OAUTH_CONFORMANCE_FACTS.coverage.positive, OAUTH_CONFORMANCE_FACTS.totalPoints)
  assert.equal(OAUTH_CONFORMANCE_FACTS.coverage.negative, OAUTH_CONFORMANCE_FACTS.totalPoints)
  assert.ok(conformance.includes('Every row has at least one positive and one negative test'), 'checklist states the positive/negative rule')

  // RFC 9207 facts.
  const iss = OAUTH_CONFORMANCE_FACTS.rfc9207
  assert.equal(iss.standard, 'RFC 9207')
  assert.equal(iss.parameter, 'iss')
  assert.equal(iss.metadataFlag, 'authorization_response_iss_parameter_supported: true')
  assert.equal(iss.invalidRedirectStatus, 400)
  assert.deepEqual([...iss.errorCodes], [
    'invalid_request', 'invalid_scope', 'invalid_target', 'unsupported_response_type', 'access_denied',
  ])
  assert.ok(conformance.includes(iss.metadataFlag), 'checklist states the metadata flag')
  assert.ok(conformance.includes('exactly one `iss` equal to the issuer'), 'checklist states one iss')
  for (const code of iss.errorCodes) assert.ok(conformance.includes(code), `checklist names error ${code}`)
  assert.ok(conformance.includes('no `Location` header and no `iss`'), 'checklist states 400 without Location or iss')
  assert.ok(testSource.includes('issMeta.authorization_response_iss_parameter_supported, true'), 'test checks the metadata flag')
  assert.ok(testSource.includes("'access_denied'"), 'test covers access_denied')
  for (const code of iss.errorCodes) assert.ok(testSource.includes(code), `test covers error ${code}`)
  assert.ok(testSource.includes('issuer_mismatch') && testSource.includes('missing_iss') && testSource.includes('multiple_iss'), 'validator rejects wrong, missing and duplicate iss')
  assert.ok(testSource.includes('badRedirect.status, 400') && testSource.includes('badState.status, 400'), 'test checks 400 without redirect')
  assert.ok(oauthSource.includes('authorization_response_iss_parameter_supported'), 'server advertises the iss parameter')

  // RFC 8707 facts.
  const res = OAUTH_CONFORMANCE_FACTS.rfc8707
  assert.equal(res.standard, 'RFC 8707')
  assert.equal(res.parameter, 'resource')
  assert.equal(res.defaultResource, '<base>/mcp')
  assert.equal(res.rejectError, 'invalid_target')
  assert.equal(res.idJagRejectError, 'invalid_request')
  assert.deepEqual([...res.tokenPaths], [
    'authorization request', 'authorization_code', 'refresh_token', 'client_credentials', 'ID-JAG/EMA',
  ])
  for (const marker of ['RFC 8707 authorization request', 'RFC 8707 authorization_code exchange', 'RFC 8707 refresh_token', 'RFC 8707 client_credentials', 'RFC 8707 ID-JAG/EMA']) {
    assert.ok(conformance.includes(marker), `checklist has ${marker}`)
  }
  assert.ok(conformance.includes('defaults to `<base>/mcp`') && conformance.includes('`400 invalid_target`'), 'checklist documents default resource and invalid_target')
  assert.ok(conformance.includes('`400 invalid_request`'), 'checklist documents ID-JAG invalid_request')
  assert.ok(testSource.includes('grant_type: \'authorization_code\'') && testSource.includes('grant_type: \'refresh_token\'') && testSource.includes('grant_type: \'client_credentials\''), 'test covers all token grants')
  assert.ok(testSource.includes('ID-JAG'), 'test covers ID-JAG')
  assert.ok(testSource.includes("json.error, 'invalid_target'"), 'test asserts invalid_target')
  assert.ok(testSource.includes("json.error, 'invalid_request'"), 'test asserts invalid_request')

  // CIMD-first and DCR fallback facts.
  const cimd = OAUTH_CONFORMANCE_FACTS.cimd
  assert.equal(cimd.flag, 'client_id_metadata_document_supported: true')
  assert.equal(cimd.disableEnv, 'AGENT_ENV_OAUTH_CIMD_ENABLED=0')
  assert.equal(cimd.dcrEndpoint, 'POST /oauth/register')
  assert.equal(cimd.dcrStandard, 'RFC 7591')
  assert.equal(cimd.invalidMetadataError, 'invalid_client')
  assert.equal(cimd.fallback, 'DCR')
  assert.ok(conformance.includes(cimd.flag), 'checklist states CIMD metadata flag')
  assert.ok(conformance.includes(cimd.disableEnv), 'checklist names CIMD kill switch')
  assert.ok(conformance.includes('**CIMD is the first choice.**'), 'checklist puts CIMD first')
  assert.ok(conformance.includes('**DCR remains a compatibility fallback.**'), 'checklist keeps DCR as fallback')
  assert.ok(conformance.includes('`POST /oauth/register`'), 'checklist names DCR endpoint')
  assert.ok(conformance.includes('deprecates Dynamic Client Registration (RFC 7591)'), 'checklist notes DCR deprecation')
  assert.ok(conformance.includes('No automatic fallback from a failed CIMD lookup'), 'checklist denies silent DCR fallback')
  assert.ok(testSource.includes('client_id_metadata_document_supported, true'), 'test checks CIMD advertising')
  assert.ok(testSource.includes("AGENT_ENV_OAUTH_CIMD_ENABLED = '0'"), 'test toggles the CIMD kill switch')
  assert.ok(testSource.includes("registration_endpoint, `${base}/oauth/register`") && testSource.includes('DCR stays available when CIMD is off'), 'test keeps DCR advertised')
  assert.ok(testSource.includes("error, 'invalid_client'"), 'test asserts invalid_client for bad CIMD metadata')
  assert.ok(testSource.includes('is not written to oauth-clients.json') || testSource.includes('not stored as a DCR client'), 'test checks CIMD is not stored as DCR')
  assert.ok(oauthSource.includes('client_id_metadata_document_supported: cimdEnabled()'), 'server advertises CIMD flag')

  // No production bug found; only tests and docs changed; no auth default changed.
  assert.equal(OAUTH_CONFORMANCE_FACTS.bugFound, false)
  assert.equal(OAUTH_CONFORMANCE_FACTS.changed.tests, true)
  assert.equal(OAUTH_CONFORMANCE_FACTS.changed.docs, true)
  assert.equal(OAUTH_CONFORMANCE_FACTS.changed.productionSourceFiles, 0)
  assert.equal(OAUTH_CONFORMANCE_FACTS.changed.authDefaultsChanged, false)
  assert.ok(conformance.includes('The tests found **no\nproduction bug** in the server; only tests and documentation changed.'), 'checklist says no production bug')
  assert.ok(conformance.includes('No default authorization behaviour changed in this round'), 'checklist says defaults did not change')
  assert.ok(proof.includes('**No production bug found.**'), 'proof says no production bug found')
  assert.ok(proof.includes('No production source file changed.'), 'proof says no production source changed')
  assert.ok(conformance.includes('`console/docs/proof/r245-t33-oauth-conformance.md`'), 'checklist links the proof')
  assert.ok(proof.includes('console/docs/oauth-conformance.md'), 'proof links the checklist')
  assert.ok(transport.includes('oauth-conformance.md'), 'transport conformance links the OAuth checklist')
  assert.ok(runbook.includes('R245') && runbook.includes('CIMD'), 'runbook has the R245 OAuth conformance subsection')

  // Section and chart wiring.
  for (const marker of [
    'data-oauth-conformance',
    'id="oauth-conformance"',
    'OAuthConformanceChart',
    'OAUTH_CONFORMANCE_FACTS',
    'OAUTH_CONFORMANCE_FACTS.items',
    'OAUTH_CONFORMANCE_FACTS.groups',
    'OAUTH_CONFORMANCE_FACTS.coverage',
    'OAUTH_CONFORMANCE_FACTS.docs.conformance',
    'OAUTH_CONFORMANCE_FACTS.docs.proof',
    'OAUTH_CONFORMANCE_FACTS.docs.test',
  ]) {
    assert.ok(section.includes(marker), `Control.tsx includes ${marker}`)
  }
  for (const marker of [
    'useDraw',
    'var(--color-',
    'data-oauth-conformance-chart',
    'data-oauth-area=',
    'data-oauth-area-count=',
    'data-oauth-positive=',
    'data-oauth-negative=',
    'role="img"',
  ]) {
    assert.ok(chart.includes(marker), `chart includes ${marker}`)
  }
  // The run list is `console/scripts/test-plan.mjs` since the 83-command chain
  // became a plan; `npm test` runs the whole plan, so membership in the plan is
  // membership in `npm test`.
  assert.ok(
    PLAN.includes('tsx tests/site-oauth-conformance-data.test.ts'),
    'the console suite plan runs the site OAuth conformance test',
  )
  assert.ok(lazyEn.includes('oauthConformance:'), 'EN security copy has the oauthConformance block')

  // Six-language copy: same shape, technical terms, honest no-bug note, no Polish fallback.
  const loadCopy = async (code: string) => {
    const mod = await import(`../../src/i18n/copy/lazy-${code}.ts`)
    return (mod as Record<string, any>)[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`].security.oauthConformance
  }
  const copies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) copies[code] = await loadCopy(code)
  const englishShape = shape(copies.en)
  for (const code of ['pl', 'de', 'es', 'fr', 'uk']) {
    assert.deepEqual(shape(copies[code]), englishShape, `${code} OAuth conformance copy has the same shape as EN`)
  }
  const itemIds = OAUTH_CONFORMANCE_FACTS.items.map((item) => item.id).sort()
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = copies[code]
    assert.deepEqual(Object.keys(copy.items).sort(), itemIds, `${code} names all 11 checklist points`)
    for (const id of itemIds) assert.ok(copy.items[id].length > 30, `${code} describes checklist point ${id}`)
    const serialized = JSON.stringify(copy)
    for (const term of [
      'R245',
      'MCP 2026-07-28',
      'OAuth 2.1',
      '11/11',
      'RFC 9207',
      'RFC 8707',
      'RFC 7591',
      'iss',
      'resource',
      'authorization_response_iss_parameter_supported: true',
      'client_id_metadata_document_supported: true',
      'AGENT_ENV_OAUTH_CIMD_ENABLED=0',
      'POST /oauth/register',
      'invalid_target',
      'invalid_request',
      'invalid_client',
      'access_denied',
      'CIMD',
      'DCR',
      'oauth-clients.json',
      'runOAuthConformanceSuite',
      '0',
      '400',
      'invalid_scope',
      'unsupported_response_type',
    ]) {
      assert.ok(serialized.includes(term), `${code} OAuth conformance copy keeps technical term ${term}`)
    }
    assert.ok(copy.chartNote.includes('11/11'), `${code} chart note shows 11/11 coverage`)
    assert.ok(copy.noBugNote.length > 60, `${code} explains the no-bug finding`)
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(serialized), false, `${code} OAuth conformance copy has no Polish-only diacritics`)
      for (const guard of POLISH_GUARDS) assert.equal(serialized.includes(guard), false, `${code} OAuth conformance copy has no Polish fallback: ${guard}`)
    }
  }

  console.log(
    'site OAuth conformance data tests passed: R245 11/11 checklist points (4 RFC 9207, 5 RFC 8707, 2 CIMD/DCR), 11/11 positive and 11/11 negative row coverage, no production bug found, only tests and docs changed, no auth default changed; 6 language copies complete',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
