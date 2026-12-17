/*
  R129 transport and token-hardening facts for the #security card. Every
  status, code, variable and default comes from console/docs/operator-runbook.md
  (Host/Content-Type section and section 38), console/docs/hosts/README.md,
  console/README.md, console/src/server/oauth-dpop.ts, console/src/server/oauth.ts,
  console/server.ts and console/CHANGELOG.md (R122, R124). The site renders
  these rows directly so names and defaults cannot drift from the repository.
*/
export type TransportErrorId =
  | 'hostRequired'
  | 'hostNotAllowed'
  | 'unsupportedMediaType'
  | 'invalidDpopProof'
  | 'invalidToken'

export type TransportErrorRow = {
  id: TransportErrorId
  status: string
  code: string
}

export type DpopEnvId =
  | 'enabled'
  | 'required'
  | 'proofMaxAge'
  | 'clockSkew'
  | 'jtiTtl'
  | 'maxJwkBytes'

export type DpopEnvVar = {
  id: DpopEnvId
  name: string
  default: string
}

export const TRANSPORT_ERRORS: TransportErrorRow[] = [
  { id: 'hostRequired', status: '421', code: 'HOST_REQUIRED' },
  { id: 'hostNotAllowed', status: '421', code: 'HOST_NOT_ALLOWED' },
  { id: 'unsupportedMediaType', status: '415', code: 'UNSUPPORTED_MEDIA_TYPE' },
  { id: 'invalidDpopProof', status: '400 / 401', code: 'invalid_dpop_proof' },
  { id: 'invalidToken', status: '401', code: 'invalid_token' },
]

export const DPOP_ENV: DpopEnvVar[] = [
  { id: 'enabled', name: 'AGENT_ENV_OAUTH_DPOP_ENABLED', default: '0' },
  { id: 'required', name: 'AGENT_ENV_OAUTH_DPOP_REQUIRED', default: '0' },
  { id: 'proofMaxAge', name: 'AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS', default: '300' },
  { id: 'clockSkew', name: 'AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS', default: '30' },
  { id: 'jtiTtl', name: 'AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS', default: '300' },
  { id: 'maxJwkBytes', name: 'AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES', default: '4096' },
]

export const TRANSPORT_FACTS = {
  allowedHostsEnv: 'AGENT_ENV_HTTP_ALLOWED_HOSTS',
  hostStatus: 421,
  mediaTypeStatus: 415,
  dpopTokenErrorStatus: 400,
  dpopResourceErrorStatus: 401,
  dpopAlgorithms: ['ES256', 'RS256', 'PS256', 'EdDSA'],
  dpopHeader: 'DPoP',
  dpopChallenge: 'WWW-Authenticate: DPoP',
  dpopTokenType: 'DPoP',
  dpopProofType: 'dpop+jwt',
  dpopReplayCategory: 'dpopReplay',
  dpopReplayCap: 2000,
  dpopAuditEvent: 'oauth_dpop',
  jktHashLength: 16,
  docs: {
    runbook: 'console/docs/operator-runbook.md',
    hosts: 'console/docs/hosts/README.md',
    readme: 'console/README.md',
    changelog: 'console/CHANGELOG.md',
    dpopSource: 'console/src/server/oauth-dpop.ts',
    oauthSource: 'console/src/server/oauth.ts',
    serverSource: 'console/server.ts',
  },
} as const
