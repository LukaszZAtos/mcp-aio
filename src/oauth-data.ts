/*
  OAuth 2.1 login facts for the card in the #start section. Every value comes
  from console/docs/operator-runbook.md (OAuth section and CIMD table),
  console/docs/hosts/README.md, console/README.md and console/CHANGELOG.md
  (R108). The site renders these rows directly so the names and defaults cannot
  drift from the server documentation.
*/
export type OAuthEnvId =
  | 'dcrMaxClients'
  | 'cimdEnabled'
  | 'allowHttp'
  | 'allowPrivate'
  | 'timeout'
  | 'maxBytes'
  | 'cacheTtl'
  | 'cacheEntries'

export type OAuthEnvVar = {
  id: OAuthEnvId
  name: string
  default: string
}

export const OAUTH_FACTS = {
  dcrEndpoint: 'POST /oauth/register',
  discoveryPath: '/.well-known/oauth-authorization-server',
  discoveryFlag: 'client_id_metadata_document_supported',
  discoveryValue: true,
  minRedirectUris: 1,
  maxRedirectUris: 10,
  maxBytes: 5120,
  timeoutMs: 3000,
  cacheTtlMs: 300000,
  cacheMaxEntries: 100,
  docs: {
    runbook: 'console/docs/operator-runbook.md',
    hosts: 'console/docs/hosts/README.md',
    changelog: 'console/CHANGELOG.md',
  },
} as const

export const OAUTH_DCR_ENV: OAuthEnvVar = {
  id: 'dcrMaxClients',
  name: 'AGENT_ENV_OAUTH_MAX_CLIENTS',
  default: '50',
}

export const OAUTH_CIMD_ENV: OAuthEnvVar[] = [
  { id: 'cimdEnabled', name: 'AGENT_ENV_OAUTH_CIMD_ENABLED', default: '1' },
  { id: 'allowHttp', name: 'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP', default: '0' },
  { id: 'allowPrivate', name: 'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE', default: '0' },
  { id: 'timeout', name: 'AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS', default: '3000' },
  { id: 'maxBytes', name: 'AGENT_ENV_OAUTH_CIMD_MAX_BYTES', default: '5120' },
  { id: 'cacheTtl', name: 'AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS', default: '300000' },
  { id: 'cacheEntries', name: 'AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES', default: '100' },
]

export const OAUTH_ENV: OAuthEnvVar[] = [OAUTH_DCR_ENV, ...OAUTH_CIMD_ENV]
