/*
  R249: repository facts for the R245 OAuth conformance site block.
  Every value is copied from console/docs/oauth-conformance.md,
  console/docs/proof/r245-t33-oauth-conformance.md and
  console/tests/oauth-discovery.test.ts (runOAuthConformanceSuite), and checked
  by console/tests/site-oauth-conformance-data.test.ts. The 11/11 coverage
  counts the checklist rows that have at least one positive and at least one
  negative test; it is not a count of assertions.
*/
export const OAUTH_CONFORMANCE_FACTS = {
  round: 'R245',
  standard: 'MCP 2026-07-28',
  testSuite: 'runOAuthConformanceSuite',
  passLine:
    'PASS OAuth 2026-07-28 conformance: RFC 9207 iss matrix, RFC 8707 audience on all token paths, CIMD-first and DCR fallback',
  totalPoints: 11,
  groups: [
    { id: 'rfc9207', count: 4 },
    { id: 'rfc8707', count: 5 },
    { id: 'cimd', count: 2 },
  ],
  items: [
    { id: 'rfc9207Metadata', group: 'rfc9207' },
    { id: 'rfc9207Success', group: 'rfc9207' },
    { id: 'rfc9207Errors', group: 'rfc9207' },
    { id: 'rfc9207Hardening', group: 'rfc9207' },
    { id: 'rfc8707Authorize', group: 'rfc8707' },
    { id: 'rfc8707Code', group: 'rfc8707' },
    { id: 'rfc8707Refresh', group: 'rfc8707' },
    { id: 'rfc8707ClientCredentials', group: 'rfc8707' },
    { id: 'rfc8707IdJag', group: 'rfc8707' },
    { id: 'cimdFirst', group: 'cimd' },
    { id: 'dcrFallback', group: 'cimd' },
  ],
  coverage: { positive: 11, negative: 11 },
  rfc9207: {
    standard: 'RFC 9207',
    parameter: 'iss',
    metadataFlag: 'authorization_response_iss_parameter_supported: true',
    errorCodes: ['invalid_request', 'invalid_scope', 'invalid_target', 'unsupported_response_type', 'access_denied'],
    invalidRedirectStatus: 400,
  },
  rfc8707: {
    standard: 'RFC 8707',
    parameter: 'resource',
    defaultResource: '<base>/mcp',
    tokenPaths: ['authorization request', 'authorization_code', 'refresh_token', 'client_credentials', 'ID-JAG/EMA'],
    rejectError: 'invalid_target',
    idJagRejectError: 'invalid_request',
  },
  cimd: {
    flag: 'client_id_metadata_document_supported: true',
    disableEnv: 'AGENT_ENV_OAUTH_CIMD_ENABLED=0',
    dcrEndpoint: 'POST /oauth/register',
    dcrStandard: 'RFC 7591',
    invalidMetadataError: 'invalid_client',
    fallback: 'DCR',
  },
  bugFound: false,
  changed: {
    tests: true,
    docs: true,
    productionSourceFiles: 0,
    authDefaultsChanged: false,
  },
  docs: {
    conformance: 'console/docs/oauth-conformance.md',
    proof: 'console/docs/proof/r245-t33-oauth-conformance.md',
    test: 'console/tests/oauth-discovery.test.ts',
    runbook: 'console/docs/operator-runbook.md',
    transport: 'console/docs/transport-conformance.md',
    oauthSource: 'console/src/server/oauth.ts',
  },
} as const
