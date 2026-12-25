import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildGitVaultAuthEnv,
  fetchPrivateRepoSkillText,
  resolveVaultRepoAuthHeaders,
  scrubSecretsFromText,
  validateRepoUrlNoEmbeddedCredentials,
} from '../agent-env-mcp-server/src/lib/private-repo-auth.js'
import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { previewRepoSkills } from '../agent-env-mcp-server/src/sources/repo.js'
import { fetchGuarded, type RawPinnedResponse, type SsrfOptions } from '../agent-env-mcp-server/src/lib/ssrf.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'

const tempDir = await mkdtemp(join(tmpdir(), 'private-repo-auth-'))
try {
  // 1. URL credential & SSRF guards (zero echo of secrets!).
  const embeddedPat = 'ghp_FAKE_EMBEDDED_SECRET_123456'
  const r1 = await validateRepoUrlNoEmbeddedCredentials(`https://${embeddedPat}@github.com/org/repo`)
  assert.equal(r1.ok, false)
  if (!r1.ok) {
    assert.equal(r1.code, 'url_embedded_credentials')
    assert.equal(JSON.stringify(r1).includes(embeddedPat), false)
  }

  const r2 = await validateRepoUrlNoEmbeddedCredentials('https://alice:superpass@gitlab.com/org/repo')
  assert.equal(r2.ok, false)
  if (!r2.ok) {
    assert.equal(r2.code, 'url_embedded_credentials')
    assert.equal(JSON.stringify(r2).includes('superpass'), false)
  }

  const qSecret = 'query_secret_value_999'
  const r3 = await validateRepoUrlNoEmbeddedCredentials(
    `https://raw.githubusercontent.com/org/repo/main/SKILL.md?token=${qSecret}`,
  )
  assert.equal(r3.ok, false)
  if (!r3.ok) {
    assert.equal(r3.code, 'url_embedded_credentials')
    assert.equal(JSON.stringify(r3).includes(qSecret), false)
  }

  for (const key of ['access-token', 'X-Amz-Security-Token', 'signature', 'auth_token', 'ClientSecret', 'github_token', 'x-access-token', 'sessionToken', 'dbPassword', 'myApiKey']) {
    const value = `secret_${key}_12345`
    const r = await validateRepoUrlNoEmbeddedCredentials(
      `https://raw.githubusercontent.com/org/repo/main/SKILL.md?${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    assert.equal(r.ok, false, `sensitive query key ${key} must be rejected`)
    if (!r.ok) {
      assert.equal(r.code, 'url_embedded_credentials')
      assert.equal(JSON.stringify(r).includes(value), false)
    }
  }
  const safeQuery = await validateRepoUrlNoEmbeddedCredentials('https://github.com/org/repo?ref=main&path=SKILL.md')
  assert.equal(safeQuery.ok, true)

  const r4 = await validateRepoUrlNoEmbeddedCredentials('http://github.com/org/repo')
  assert.equal(r4.ok, false)
  if (!r4.ok) assert.equal(r4.code, 'insecure_scheme')

  const r5 = await validateRepoUrlNoEmbeddedCredentials('https://169.254.169.254/latest/meta-data')
  assert.equal(r5.ok, false)
  if (!r5.ok) assert.equal(r5.code, 'ssrf_blocked')

  // 2. Vault-only auth header resolution & secret scrubbing.
  const secrets = new SecretStore(join(tempDir, 'secrets.json'), 'test-master-secret')
  await secrets.init()

  const missing = await resolveVaultRepoAuthHeaders({
    url: 'https://raw.githubusercontent.com/org/private/main/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    secrets,
  })
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.code, 'vault_secret_missing')

  const vaultToken = 'ghp_VAULT_ONLY_TOKEN_ABCDEF12345'
  await secrets.set({ name: 'PRIVATE_REPO_TOKEN', value: vaultToken })

  const bearerAuth = await resolveVaultRepoAuthHeaders({
    url: 'https://raw.githubusercontent.com/org/private/main/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    authScheme: 'bearer',
    secrets,
  })
  assert.equal(bearerAuth.ok, true)
  if (bearerAuth.ok) {
    assert.equal(bearerAuth.headers.Authorization, `Bearer ${vaultToken}`)
    assert.equal(bearerAuth.cleanUrl.includes(vaultToken), false)
  }

  const gitlabAuth = await resolveVaultRepoAuthHeaders({
    url: 'https://gitlab.com/org/private/-/raw/main/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    authScheme: 'private-token',
    secrets,
  })
  assert.equal(gitlabAuth.ok, true)
  if (gitlabAuth.ok) {
    assert.equal(gitlabAuth.headers['PRIVATE-TOKEN'], vaultToken)
  }

  const basicAuth = await resolveVaultRepoAuthHeaders({
    url: 'https://github.com/org/private',
    secretName: 'PRIVATE_REPO_TOKEN',
    authScheme: 'basic-x-access-token',
    secrets,
  })
  assert.equal(basicAuth.ok, true)
  const expectedBasic = Buffer.from(`x-access-token:${vaultToken}`, 'utf8').toString('base64')
  if (basicAuth.ok) {
    assert.equal(basicAuth.headers.Authorization, `Basic ${expectedBasic}`)
  }

  // 3. Mock fetcher verifies header-only injection and scrubbing of reflected secrets on error.
  let seenUrl = ''
  let seenAuthHeader = ''
  const mockOkFetcher: typeof fetchGuarded = async (url, init) => {
    seenUrl = url
    seenAuthHeader = (init?.headers as Record<string, string>)?.Authorization ?? ''
    const body = Buffer.from('# Private Skill\nVerified content.\n', 'utf8')
    return {
      finalUrl: url,
      headers: {},
      body,
      response: new Response(body, { status: 200 }),
    }
  }

  const fetched = await fetchPrivateRepoSkillText({
    url: 'https://raw.githubusercontent.com/org/private/main/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    secrets,
    fetcher: mockOkFetcher,
  })
  assert.equal(fetched.ok, true)
  assert.equal(seenUrl.includes(vaultToken), false)
  assert.equal(seenAuthHeader, `Bearer ${vaultToken}`)
  if (fetched.ok) {
    assert.equal(fetched.authUsed, true)
    assert.equal(JSON.stringify(fetched).includes(vaultToken), false)
  }

  const mockLeakErrFetcher: typeof fetchGuarded = (async () => {
    throw new Error(`upstream rejected ${vaultToken} and basic ${expectedBasic}`)
  }) as typeof fetchGuarded

  const failed = await fetchPrivateRepoSkillText({
    url: 'https://raw.githubusercontent.com/org/private/main/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    secrets,
    fetcher: mockLeakErrFetcher,
  })
  assert.equal(failed.ok, false)
  if (!failed.ok) {
    assert.equal(failed.error.includes(vaultToken), false)
    assert.equal(failed.error.includes(expectedBasic), false)
    assert.ok(failed.error.includes('[REDACTED_VAULT_SECRET]'))
  }

  assert.equal(
    scrubSecretsFromText(`raw=${vaultToken} b64=${expectedBasic}`, [vaultToken]).includes(vaultToken),
    false,
  )

  // 4. A redirect to another origin must not receive the vault token.
  const hopAuth: Array<string | null> = []
  const redirectTransport: NonNullable<SsrfOptions['transport']> = async (url, _address, init): Promise<RawPinnedResponse> => {
    hopAuth.push(init.headers?.Authorization ?? null)
    if (url.hostname === '93.184.216.34') {
      return {
        status: 302,
        statusText: 'Found',
        headers: { location: 'https://raw.githubusercontent.com/other/repo' },
        body: Buffer.alloc(0),
      }
    }
    return {
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'text/plain' },
      body: Buffer.from('# Redirected Skill\nSafe content.\n'),
    }
  }
  const redirectFetch: typeof fetchGuarded = (url, init) =>
    fetchGuarded(url, init, {
      transport: redirectTransport,
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    })
  const redirected = await fetchPrivateRepoSkillText({
    url: 'https://93.184.216.34/org/private/SKILL.md',
    secretName: 'PRIVATE_REPO_TOKEN',
    secrets,
    fetcher: redirectFetch,
  })
  assert.equal(redirected.ok, true)
  assert.equal(hopAuth[0], `Bearer ${vaultToken}`)
  assert.equal(hopAuth[1], null, 'cross-origin redirect must drop the Authorization header')

  // 5. Git vault auth env builder: origin-scoped GIT_CONFIG_* env, strict input validation.
  const gitEnv = buildGitVaultAuthEnv({
    repoOrigin: 'https://github.com/org/private',
    headerName: 'Authorization',
    headerValue: `Bearer ${vaultToken}`,
  })
  assert.equal(gitEnv.GIT_CONFIG_COUNT, '1')
  assert.equal(gitEnv.GIT_CONFIG_KEY_0, 'http.https://github.com/.extraHeader')
  assert.equal(gitEnv.GIT_CONFIG_VALUE_0, `Authorization: Bearer ${vaultToken}`)

  assert.throws(
    () => buildGitVaultAuthEnv({ repoOrigin: 'http://github.com', headerName: 'Authorization', headerValue: 'Bearer x' }),
    /https:\/\//,
  )
  assert.throws(
    () => buildGitVaultAuthEnv({ repoOrigin: 'https://user:pass@github.com', headerName: 'Authorization', headerValue: 'Bearer x' }),
    /Embedded credentials/,
  )
  assert.throws(
    () => buildGitVaultAuthEnv({ repoOrigin: 'https://github.com', headerName: 'Authorization', headerValue: 'Bearer x\r\nInjected: y' }),
    /control characters/,
  )

  // 6. previewRepoSkills rejects missing vault secret cleanly without leaking any secret value.
  const skills = new SkillStore(join(tempDir, 'skills'))
  await skills.init()
  await assert.rejects(
    () =>
      previewRepoSkills(
        { repo: 'https://github.com/org/private-skill-repo', secretName: 'MISSING_VAULT_KEY' },
        baseConfig,
        skills,
        secrets,
      ),
    (error: unknown) => {
      const msg = error instanceof Error ? error.message : String(error)
      assert.match(msg, /MISSING_VAULT_KEY/)
      assert.equal(msg.includes(vaultToken), false)
      return true
    },
  )

  console.log('PASS private-repo-auth tests (URL creds/query/scheme/SSRF block, vault-only Bearer/PRIVATE-TOKEN/Basic, git auth env, error scrubbing)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
