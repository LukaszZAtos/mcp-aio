import { blake3 } from '@noble/hashes/blake3.js'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

import type { Config } from '../config.js'
import { resolveInsideReal } from '../lib/fsx.js'
import { abortableSignal, OperationCancelled, requestCancelled, throwIfCancelled } from '../lib/request.js'
import type { SecretStore } from '../store/secrets.js'
import type { PagesRecord, PagesStore } from '../store/pages.js'

/**
 * Cloudflare Pages, by its own HTTP API. No wrangler and no Node build step:
 * the Direct Upload flow is a handful of requests, and this class makes them
 * the way wrangler does. The pieces are checked against wrangler's source
 * (`packages/wrangler/src/api/pages/deploy.ts`, `pages/upload.ts`,
 * `pages/validate.ts`, `workers-utils/src/asset-hash.ts`) and the public
 * OpenAPI schema for `POST /pages/projects/{project_name}/deployments`.
 *
 * The asset key is the part that is easy to get wrong and impossible to
 * notice: Cloudflare keys a file by BLAKE3 of (base64 of its bytes + its
 * extension without the dot), hex, first 32 characters — not by a hash of the
 * bytes. A wrong key uploads fine and every asset 404s afterwards, so
 * `assetHash` is exported and covered by the official test vector.
 */

/** Cloudflare's per-file ceiling (MAX_ASSET_SIZE in wrangler). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024
/** A local ceiling, so a deploy cannot read the machine out of memory. */
export const MAX_TOTAL_BYTES = 100 * 1024 * 1024
/** Cloudflare's default file-count ceiling when the upload token claims none. */
export const MAX_REMOTE_FILES = 20_000
/** wrangler truncates a commit message to 384 UTF-8 bytes. */
const MAX_COMMIT_MESSAGE_BYTES = 384
/** Raw bytes per asset-upload request; the JSON that carries them is ~4/3 of this. */
const MAX_UPLOAD_BATCH_BYTES = 20 * 1024 * 1024
const MAX_UPLOAD_BATCH_FILES = 200

/** Files Cloudflare treats as deployment configuration, sent as their own form fields. */
const CONFIG_FILES = new Set(['_headers', '_redirects'])
/** Sent only alongside a Pages Function bundle, which this tool does not build. */
const ROUTES_FILE = '_routes.json'
/** Uploaded separately by wrangler's advanced mode; this tool does not build one. */
const FUNCTIONS_FILE = '_worker.js'
/** Directories that never belong in a static upload (wrangler's ignore list). */
const IGNORED_NAME = '.DS_Store'

/**
 * The subset of the `mime` package wrangler uses that a static site needs.
 * `application/octet-stream` is wrangler's own fallback.
 */
const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  cjs: 'text/javascript',
  json: 'application/json',
  map: 'application/json',
  webmanifest: 'application/manifest+json',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  zip: 'application/zip',
}

export function contentTypeFor(path: string): string {
  const extension = extname(path).slice(1).toLowerCase()
  return CONTENT_TYPES[extension] ?? 'application/octet-stream'
}

export interface CloudflareErrorBody {
  success?: boolean
  errors?: { code?: number; message?: string }[]
  messages?: string[]
  result?: unknown
}

export class CloudflareError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'CloudflareError'
  }
}

export function blake3Hex(input: string | Uint8Array): string {
  return Buffer.from(blake3(typeof input === 'string' ? new TextEncoder().encode(input) : input)).toString('hex')
}

/** wrangler's `hashFile`: BLAKE3(base64(contents) + extension).hex().slice(0, 32). */
export function assetHash(contents: Buffer, filePath: string): string {
  const extension = extname(filePath).slice(1)
  return blake3Hex(`${contents.toString('base64')}${extension}`).slice(0, 32)
}

/** wrangler truncates a commit message to 384 bytes without splitting a character. */
export function truncateCommitMessage(message: string): string {
  const bytes = Buffer.from(message, 'utf8')
  if (bytes.length <= MAX_COMMIT_MESSAGE_BYTES) return message
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, MAX_COMMIT_MESSAGE_BYTES)).replace(/\uFFFD$/, '')
}

export function normalizeDomain(raw: string): string {
  const name = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]!
    .replace(/\.$/, '')
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name)) {
    throw new Error(`"${raw}" is not a hostname. Pass the bare domain, e.g. "www.example.com" — no scheme, port or path.`)
  }
  return name
}

export function normalizeProject(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 58)
    .replace(/-+$/, '')
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    throw new Error(`"${raw}" cannot be a Pages project name. Use lowercase letters, digits and dashes, starting with a letter or digit (up to 58 characters).`)
  }
  return slug
}

export interface PagesFileEntry {
  /** Path relative to the upload folder, POSIX separators. */
  path: string
  contents: Buffer
  hash: string
  size: number
  contentType: string
}

export interface CollectedFiles {
  files: PagesFileEntry[]
  /** `_headers` and `_redirects` at the folder root, by name. */
  config: Map<string, Buffer>
  skipped: string[]
  bytes: number
}

export interface DeployPagesInput {
  directory: string
  project?: string
  branch?: string
  commitMessage?: string
  waitMs?: number
}

export interface DeployPagesResult {
  project: string
  url: string
  deploymentUrl: string
  deploymentId: string
  alias: string | null
  environment: string
  branch: string
  projectCreated: boolean
  files: number
  uploaded: number
  cached: number
  bytes: number
  skipped: string[]
  stage: string
  stageStatus: string
  warning: string | null
}

export interface PagesProjectView {
  project: string
  url: string
  createdAt: string | null
  latestDeployment: {
    id: string | null
    url: string | null
    environment: string | null
    stage: string | null
    status: string | null
    createdAt: string | null
  } | null
  deployedFrom: { directory: string; updatedAt: string } | null
}

export interface PagesListResult {
  count: number
  projects: PagesProjectView[]
}

export interface PagesDeploymentView {
  id: string
  shortId: string | null
  url: string | null
  environment: string | null
  createdAt: string | null
  stage: string | null
  status: string | null
  commitMessage: string | null
  isSkipped: boolean
}

export interface PagesDeploymentsResult {
  project: string
  count: number
  deployments: PagesDeploymentView[]
}

export interface PagesDomainView {
  id: string | null
  name: string
  status: string | null
  createdAt: string | null
  certificateAuthority: string | null
  /** Set when the domain is a zone on this Cloudflare account, so DNS is handled for it. */
  zoneTag: string | null
  validation: {
    status: string | null
    method: string | null
    txtName: string | null
    txtValue: string | null
    errorMessage: string | null
  } | null
  verification: { status: string | null; errorMessage: string | null } | null
}

export interface PagesDomainsResult {
  project: string
  count: number
  domains: PagesDomainView[]
}

export interface AddPagesDomainResult {
  project: string
  added: true
  domain: PagesDomainView
  /** What still has to exist in DNS, when Cloudflare does not manage the zone itself. */
  dnsSetup: { type: 'CNAME'; name: string; target: string } | null
  warning: string | null
}

export interface RollbackPagesInput {
  project: string
  deploymentId?: string
  waitMs?: number
}

export interface RollbackPagesResult {
  project: string
  url: string
  deploymentUrl: string
  deploymentId: string
  rolledBackTo: string
  environment: string
  stage: string
  stageStatus: string
  warning: string | null
}

interface DomainResponse {
  id?: string
  domain_id?: string
  name?: string
  status?: string
  created_on?: string
  certificate_authority?: string
  zone_tag?: string
  validation_data?: { status?: string; method?: string; txt_name?: string; txt_value?: string; error_message?: string }
  verification_data?: { status?: string; error_message?: string }
}

interface DeploymentResponse {
  id?: string
  short_id?: string
  url?: string
  environment?: string
  aliases?: string[]
  created_on?: string
  is_skipped?: boolean
  deployment_trigger?: { metadata?: { commit_message?: string } }
  latest_stage?: { name?: string; status?: string }
  project_name?: string
  production_branch?: string
}

/** Recursively reads the folder, never following symlinks and skipping build leftovers. */
export async function collectFiles(directory: string, maxFiles: number): Promise<CollectedFiles> {
  const files: PagesFileEntry[] = []
  const config = new Map<string, Buffer>()
  const skipped: string[] = []
  let bytes = 0

  async function visit(dir: string, prefix: string, depth: number): Promise<void> {
    if (depth > 20) throw new Error(`The folder is nested more than 20 levels deep at ${prefix}; flatten it before deploying.`)
    const entries = await readdir(dir, { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        skipped.push(rel)
        continue
      }
      if (entry.isDirectory()) {
        const ignoredHere = entry.name === 'node_modules' || entry.name === '.git' || (!prefix && (entry.name === '.wrangler' || entry.name === 'functions'))
        if (ignoredHere) {
          skipped.push(`${rel}/`)
          continue
        }
        await visit(full, rel, depth + 1)
        continue
      }
      if (!entry.isFile()) {
        skipped.push(rel)
        continue
      }
      if (entry.name === IGNORED_NAME) {
        skipped.push(rel)
        continue
      }
      if (!prefix && entry.name === FUNCTIONS_FILE) {
        throw new Error(
          `${rel} is a Pages Function. This tool uploads static files only and does not bundle a worker; remove it, or deploy that project with \`npx wrangler pages deploy\`.`,
        )
      }
      if (!prefix && entry.name === ROUTES_FILE) {
        // wrangler sends _routes.json only together with a Functions bundle;
        // without one it is a routing rule with nothing to route, so it is
        // ignored rather than uploaded as an asset.
        skipped.push(`${ROUTES_FILE} (only used with a Pages Function bundle)`)
        continue
      }
      if (!prefix && CONFIG_FILES.has(entry.name)) {
        config.set(entry.name, await readFile(full))
        continue
      }
      const info = await stat(full)
      if (info.size > MAX_FILE_BYTES) {
        throw new Error(`${rel} is ${info.size} bytes; Cloudflare Pages accepts at most ${MAX_FILE_BYTES} bytes per file.`)
      }
      bytes += info.size
      if (bytes > MAX_TOTAL_BYTES) {
        throw new Error(`The folder is larger than ${MAX_TOTAL_BYTES} bytes. Split it, or remove build output that is not part of the site.`)
      }
      if (files.length >= maxFiles) {
        throw new Error(`The folder holds more than ${maxFiles} files. Raise AGENT_ENV_PAGES_MAX_FILES (Cloudflare accepts ${MAX_REMOTE_FILES}) or deploy less.`)
      }
      const contents = await readFile(full)
      files.push({ path: rel, contents, hash: assetHash(contents, rel), size: info.size, contentType: contentTypeFor(rel) })
    }
  }

  await visit(directory, '', 0)
  return { files, config, skipped, bytes }
}

export class CloudflarePages {
  constructor(
    private readonly config: Config,
    private readonly store: PagesStore,
    private readonly secrets: SecretStore,
  ) {}

  init(): Promise<void> {
    return this.store.init()
  }

  /**
   * The token is read from the environment first and from the encrypted store
   * second, so a host can configure it either way. Neither value is returned:
   * only whether one was found, and the names to use when it was not.
   */
  private async credentials(): Promise<{ token: string; accountId: string }> {
    const token = this.config.cloudflareToken || (await this.secrets.get('cloudflare-api-token')) || ''
    const accountId = this.config.cloudflareAccountId || (await this.secrets.get('cloudflare-account-id')) || ''
    if (!token) {
      throw new Error(
        'No Cloudflare API token. Set AGENT_ENV_CLOUDFLARE_TOKEN, or store one with secret_set {name: "cloudflare-api-token"}. The token needs the "Cloudflare Pages: Edit" permission for the account.',
      )
    }
    if (!accountId) {
      throw new Error(
        'No Cloudflare account id. Set AGENT_ENV_CLOUDFLARE_ACCOUNT_ID, or store it with secret_set {name: "cloudflare-account-id"} — it is the hex id in the dashboard URL, dash.cloudflare.com/<account-id>.',
      )
    }
    this.accountForMessages = accountId
    return { token, accountId }
  }

  /** The account id is an identifier, not a secret, but it is masked in errors. */
  private accountForMessages = ''

  private async request(
    path: string,
    options: { token: string; method?: string; body?: FormData | string; headers?: Record<string, string> },
  ): Promise<unknown> {
    const url = `${this.config.cloudflareApi}${path}`
    const method = options.method ?? 'GET'
    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers: { authorization: `Bearer ${options.token}`, ...(options.headers ?? {}) },
        ...(options.body !== undefined ? { body: options.body } : {}),
        redirect: 'follow',
        signal: abortableSignal(this.config.pagesTimeoutMs),
      })
    } catch (error) {
      if (requestCancelled()) {
        throw new OperationCancelled(
          'The Pages deployment was cancelled. Files already uploaded stay in the project cache and a deployment may have been created remotely; check pages_deployments before publishing again.',
        )
      }
      const name = (error as Error).name
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new Error(`Cloudflare did not answer ${method} ${path} within ${this.config.pagesTimeoutMs} ms.`)
      }
      throw new Error(`Could not reach ${new URL(url).host}: ${(error as Error).message}`)
    }
    const text = await response.text()
    let parsed: CloudflareErrorBody | null = null
    try {
      parsed = JSON.parse(text) as CloudflareErrorBody
    } catch {
      parsed = null
    }
    if (!response.ok || parsed?.success === false) {
      const detail = (parsed?.errors ?? [])
        .map((issue) => `${issue.code ? `${issue.code}: ` : ''}${issue.message ?? ''}`.trim())
        .filter(Boolean)
        .join('; ')
      const fallback = text.replace(/\s+/g, ' ').slice(0, 200) || 'no body'
      const shown = this.accountForMessages ? path.split(this.accountForMessages).join('{account}') : path
      throw new CloudflareError(response.status, `Cloudflare answered ${response.status} for ${method} ${shown}: ${detail || fallback}`)
    }
    return parsed?.result ?? null
  }

  private projectPath(accountId: string, project: string): string {
    return `/accounts/${accountId}/pages/projects/${project}`
  }

  private async ensureProject(
    token: string,
    accountId: string,
    project: string,
    productionBranch: string,
  ): Promise<{ created: boolean; subdomain: string | null; productionBranch: string }> {
    try {
      const existing = (await this.request(this.projectPath(accountId, project), { token })) as
        | { subdomain?: string; source?: unknown; production_branch?: string }
        | null
      if (existing && existing.source) {
        throw new Error(
          `The Pages project "${project}" is connected to a Git repository, and Cloudflare does not accept Direct Upload deployments for those. Deploy with the Git integration in the dashboard, or pick another project name.`,
        )
      }
      return {
        created: false,
        subdomain: typeof existing?.subdomain === 'string' ? existing.subdomain : null,
        productionBranch: typeof existing?.production_branch === 'string' && existing.production_branch ? existing.production_branch : productionBranch,
      }
    } catch (error) {
      if (!(error instanceof CloudflareError) || error.status !== 404) throw error
    }
    const created = (await this.request(`/accounts/${accountId}/pages/projects`, {
      token,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: project, production_branch: productionBranch }),
    })) as { subdomain?: string; production_branch?: string } | null
    return {
      created: true,
      subdomain: typeof created?.subdomain === 'string' ? created.subdomain : null,
      productionBranch: typeof created?.production_branch === 'string' && created.production_branch ? created.production_branch : productionBranch,
    }
  }

  /**
   * Cloudflare caches assets by key, so it is asked which keys it already has.
   * A cache check that cannot be read is not a reason to fail: uploading every
   * file is always correct, only slower, and that is what happens then.
   */
  private async missingHashes(jwt: string, hashes: string[]): Promise<Set<string>> {
    try {
      const missing = (await this.request('/pages/assets/check-missing', {
        token: jwt,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hashes }),
      })) as unknown
      if (Array.isArray(missing)) return new Set(missing.filter((hash): hash is string => typeof hash === 'string'))
    } catch {
      // Fall through: an unreadable cache check means upload everything.
    }
    return new Set(hashes)
  }

  /** POST /pages/assets/upload: a JSON array, base64 values, a content type per key. */
  private async uploadAssets(jwt: string, files: PagesFileEntry[]): Promise<number> {
    const unique = new Map<string, PagesFileEntry>()
    for (const file of files) if (!unique.has(file.hash)) unique.set(file.hash, file)
    const missing = await this.missingHashes(jwt, [...unique.keys()])
    const queue = [...unique.values()].filter((file) => missing.has(file.hash))
    let uploaded = 0
    let index = 0
    while (index < queue.length) {
      throwIfCancelled(
        'The upload was cancelled between batches. Files already uploaded stay in the project cache, but no deployment was created for this call; check pages_deployments before publishing again.',
      )
      const batch: PagesFileEntry[] = []
      let batchBytes = 0
      while (index < queue.length && batch.length < MAX_UPLOAD_BATCH_FILES) {
        const file = queue[index]!
        if (batch.length > 0 && batchBytes + file.size > MAX_UPLOAD_BATCH_BYTES) break
        batch.push(file)
        batchBytes += file.size
        index += 1
      }
      const payload = batch.map((file) => ({
        key: file.hash,
        value: file.contents.toString('base64'),
        metadata: { contentType: file.contentType },
        base64: true,
      }))
      await this.request('/pages/assets/upload', {
        token: jwt,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      uploaded += batch.length
    }
    return uploaded
  }

  async deploy(input: DeployPagesInput): Promise<DeployPagesResult> {
    const { token, accountId } = await this.credentials()
    const directory = await resolveInsideReal(this.config.workspaceDir, input.directory)
    const info = await stat(directory).catch(() => null)
    if (!info || !info.isDirectory()) {
      throw new Error(`No folder at "${input.directory}" in the workspace (${this.config.workspaceDir}). Build the site first, then point directory at the folder that holds index.html.`)
    }
    const project = normalizeProject(input.project ?? basename(directory))
    const branch = input.branch?.trim() || 'main'
    const collected = await collectFiles(directory, this.config.pagesMaxFiles)
    if (collected.files.length === 0) {
      throw new Error(`"${input.directory}" holds no files to upload. pages_deploy publishes a built static site: an index.html in the folder it is pointed at.`)
    }
    if (!collected.files.some((file) => file.path === 'index.html')) {
      // Not fatal — a site may serve /docs/ only — but the root answering 404 is
      // the first thing a reader will ask about, so it is said up front.
      collected.skipped.push('(no index.html at the folder root)')
    }

    const history = await this.store.get(project)
    throwIfCancelled('The deployment was cancelled before it started; nothing was uploaded and no project was changed by this call.')
    const ensured = await this.ensureProject(token, accountId, project, branch)
    throwIfCancelled('The deployment was cancelled right after the project lookup; no files of this call were uploaded.')


    // Cloudflare returns the short-lived upload JWT from a GET, not a POST.
    const uploadToken = (await this.request(`${this.projectPath(accountId, project)}/upload-token`, { token })) as { jwt?: string } | null
    if (!uploadToken?.jwt) {
      throw new Error('Cloudflare returned no upload token for the project, so nothing was uploaded. Check that the API token has the "Cloudflare Pages: Edit" permission.')
    }
    const uploaded = await this.uploadAssets(uploadToken.jwt, collected.files)
    throwIfCancelled(
      'The upload was cancelled before the deployment was created. Assets already sent stay in the project cache; no deployment of this call exists, so the live site is unchanged.',
    )
    // wrangler sends every path's hash, duplicates included, so a key already
    // known to the cache is confirmed either way.
    await this.request('/pages/assets/upsert-hashes', {
      token: uploadToken.jwt,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hashes: collected.files.map((file) => file.hash) }),
    })

    const manifest: Record<string, string> = {}
    for (const file of collected.files) manifest[`/${file.path}`] = file.hash
    const form = new FormData()
    form.append('manifest', JSON.stringify(manifest))
    form.append('branch', branch)
    if (input.commitMessage) form.append('commit_message', truncateCommitMessage(input.commitMessage))
    for (const [name, contents] of collected.config) form.append(name, new Blob([contents], { type: 'text/plain' }), name)

    const deployment = (await this.request(`${this.projectPath(accountId, project)}/deployments`, {
      token,
      method: 'POST',
      body: form,
    })) as DeploymentResponse | null
    const deploymentId = String(deployment?.id ?? '')
    if (!deploymentId) throw new Error('Cloudflare accepted the upload but returned no deployment id, so the result cannot be reported. Retry pages_deploy.')

    const waitMs = input.waitMs ?? 15_000
    let current: DeploymentResponse | null = deployment
    const deadline = Date.now() + waitMs
    while (waitMs > 0 && Date.now() < deadline) {
      const status = String(current?.latest_stage?.status ?? '')
      if (status === 'success' || status === 'failure') break
      throwIfCancelled(
        `The deployment exists remotely (${deploymentId}) but this call was cancelled while waiting for its stage. Check pages_deployments before publishing again; Cloudflare continues the upload on its side.`,
      )
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      try {
        current = (await this.request(`${this.projectPath(accountId, project)}/deployments/${deploymentId}`, { token })) as DeploymentResponse
      } catch (error) {
        if (error instanceof OperationCancelled) throw error
        break
      }
    }

    const stage = String(current?.latest_stage?.name ?? 'deploy')
    const stageStatus = String(current?.latest_stage?.status ?? 'unknown')
    const alias = (current?.aliases ?? []).find((entry) => typeof entry === 'string' && entry.endsWith('.pages.dev')) ?? null
    const url = `https://${ensured.subdomain ?? `${project}.pages.dev`}`
    const deploymentUrl = typeof current?.url === 'string' && current.url ? current.url : url
    const now = new Date().toISOString()
    const record: PagesRecord = {
      project,
      directory,
      url,
      deploymentId,
      deploymentUrl,
      environment: branch === ensured.productionBranch ? 'production' : 'preview',
      branch,
      files: collected.files.length,
      bytes: collected.bytes,
      createdAt: history?.createdAt ?? now,
      updatedAt: now,
    }
    await this.store.saveRecord(record)

    // Paths that share bytes are one content; only contents Cloudflare already
    // had count as cached, not the duplicate paths that were never sent twice.
    const cached = new Set(collected.files.map((file) => file.hash)).size - uploaded
    const succeeded = stageStatus === 'success'
    return {
      project,
      url,
      deploymentUrl,
      deploymentId,
      alias,
      environment: record.environment,
      branch,
      projectCreated: ensured.created,
      files: collected.files.length,
      uploaded,
      cached,
      bytes: collected.bytes,
      skipped: collected.skipped,
      stage,
      stageStatus,
      warning: succeeded
        ? null
        : `Cloudflare reports ${stage}: ${stageStatus}. The URL above may answer already; if it 404s, run pages_deploy again and read the stage and status it returns.`,
    }
  }

  async list(): Promise<PagesListResult> {
    const { token, accountId } = await this.credentials()
    // Cloudflare caps a projects page at 10 entries, so the list is paged.
    const result: { name?: string; subdomain?: string; created_on?: string; latest_deployment?: Record<string, unknown> }[] = []
    for (let page = 1; page <= 100; page += 1) {
      const batch = (await this.request(`/accounts/${accountId}/pages/projects?page=${page}&per_page=10`, { token })) as unknown
      if (!Array.isArray(batch) || batch.length === 0) break
      result.push(...(batch as typeof result))
      if (batch.length < 10) break
    }
    const records = new Map((await this.store.list()).map((record) => [record.project, record]))
    const projects: PagesProjectView[] = result
      .filter((project) => typeof project?.name === 'string')
      .map((project) => {
        const local = records.get(project.name!)
        const latest = project.latest_deployment ?? null
        const latestStage = (latest?.latest_stage ?? null) as { name?: string; status?: string } | null
        return {
          project: project.name!,
          url: `https://${typeof project.subdomain === 'string' && project.subdomain ? project.subdomain : `${project.name}.pages.dev`}`,
          createdAt: typeof project.created_on === 'string' ? project.created_on : null,
          latestDeployment: latest
            ? {
                id: typeof latest.id === 'string' ? latest.id : null,
                url: typeof latest.url === 'string' ? latest.url : null,
                environment: typeof latest.environment === 'string' ? latest.environment : null,
                stage: typeof latestStage?.name === 'string' ? latestStage.name : null,
                status: typeof latestStage?.status === 'string' ? latestStage.status : null,
                createdAt: typeof latest.created_on === 'string' ? latest.created_on : null,
              }
            : null,
          deployedFrom: local ? { directory: local.directory, updatedAt: local.updatedAt } : null,
        }
      })
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    return { count: projects.length, projects }
  }

  /**
   * `GET …/deployments` (OpenAPI `pages-deployment-get-deployments`): newest
   * first. Cloudflare pages this endpoint without a documented maximum, so the
   * same 10 that the project list allows is asked for: enough for a history
   * view and for picking the previous deployment.
   */
  private async deploymentList(
    token: string,
    accountId: string,
    project: string,
    environment?: 'production' | 'preview',
  ): Promise<(DeploymentResponse & { id: string })[]> {
    const query = new URLSearchParams({ page: '1', per_page: '10' })
    if (environment) query.set('env', environment)
    const rows = (await this.request(`${this.projectPath(accountId, project)}/deployments?${query.toString()}`, { token })) as unknown
    if (!Array.isArray(rows)) return []
    return (rows as DeploymentResponse[])
      .filter((row): row is DeploymentResponse & { id: string } => typeof row?.id === 'string')
      .sort((a, b) => String(b.created_on ?? '').localeCompare(String(a.created_on ?? '')))
  }

  async deployments(project: string): Promise<PagesDeploymentsResult> {
    const { token, accountId } = await this.credentials()
    const name = normalizeProject(project)
    const rows = await this.deploymentList(token, accountId, name)
    return {
      project: name,
      count: rows.length,
      deployments: rows.map((row) => {
        const stage = row.latest_stage ?? null
        const metadata = row.deployment_trigger?.metadata ?? null
        return {
          id: row.id,
          shortId: typeof row.short_id === 'string' ? row.short_id : null,
          url: typeof row.url === 'string' ? row.url : null,
          environment: typeof row.environment === 'string' ? row.environment : null,
          createdAt: typeof row.created_on === 'string' ? row.created_on : null,
          stage: typeof stage?.name === 'string' ? stage.name : null,
          status: typeof stage?.status === 'string' ? stage.status : null,
          commitMessage: typeof metadata?.commit_message === 'string' && metadata.commit_message ? metadata.commit_message.slice(0, 200) : null,
          isSkipped: row.is_skipped === true,
        }
      }),
    }
  }

  /**
   * `POST …/deployments/{deployment_id}/rollback` (OpenAPI
   * `pages-deployment-rollback-deployment`): production moves back to an
   * earlier successful deployment. Without an id the newest successful
   * production deployment other than the current one is chosen; Cloudflare
   * still validates the target, so an unknown id comes back as its own 404.
   */
  async rollback(input: RollbackPagesInput): Promise<RollbackPagesResult> {
    const { token, accountId } = await this.credentials()
    const project = normalizeProject(input.project)
    const projectInfo = (await this.request(this.projectPath(accountId, project), { token })) as { subdomain?: string } | null
    const url = `https://${typeof projectInfo?.subdomain === 'string' && projectInfo.subdomain ? projectInfo.subdomain : `${project}.pages.dev`}`

    let target = input.deploymentId?.trim() || ''
    if (!target) {
      const history = await this.deploymentList(token, accountId, project, 'production')
      const previous = history.slice(1).find((row) => row.latest_stage?.status === 'success' && row.is_skipped !== true)
      if (!previous) {
        throw new Error(
          `No earlier successful production deployment of "${project}" to roll back to. Publish one with pages_deploy, or pass deployment_id of a deployment that pages_deployments lists.`,
        )
      }
      target = previous.id
    }

    const response = (await this.request(`${this.projectPath(accountId, project)}/deployments/${encodeURIComponent(target)}/rollback`, {
      token,
      method: 'POST',
    })) as DeploymentResponse | null
    const deploymentId = typeof response?.id === 'string' && response.id ? response.id : target

    const waitMs = input.waitMs ?? 15_000
    let current: DeploymentResponse | null = response
    const deadline = Date.now() + waitMs
    while (waitMs > 0 && Date.now() < deadline) {
      const status = String(current?.latest_stage?.status ?? '')
      if (status === 'success' || status === 'failure') break
      throwIfCancelled(
        `The deployment exists remotely (${deploymentId}) but this call was cancelled while waiting for its stage. Check pages_deployments before publishing again; Cloudflare continues the upload on its side.`,
      )
      await new Promise((resolve) => setTimeout(resolve, 1_000))
      try {
        current = (await this.request(`${this.projectPath(accountId, project)}/deployments/${deploymentId}`, { token })) as DeploymentResponse
      } catch (error) {
        if (error instanceof OperationCancelled) throw error
        break
      }
    }

    const stage = String(current?.latest_stage?.name ?? 'deploy')
    const stageStatus = String(current?.latest_stage?.status ?? 'unknown')
    const deploymentUrl = typeof current?.url === 'string' && current.url ? current.url : url
    const record = await this.store.get(project)
    if (record) {
      await this.store.saveRecord({
        ...record,
        deploymentId,
        deploymentUrl,
        environment: 'production',
        updatedAt: new Date().toISOString(),
      })
    }
    return {
      project,
      url,
      deploymentUrl,
      deploymentId,
      rolledBackTo: target,
      environment: 'production',
      stage,
      stageStatus,
      warning:
        stageStatus === 'success'
          ? null
          : `Cloudflare reports ${stage}: ${stageStatus}. ${url} may still serve the newer deployment; read pages_deployments for the live state.`,
    }
  }

  private domainView(domain: DomainResponse): PagesDomainView | null {
    const name = typeof domain.name === 'string' ? domain.name : ''
    if (!name) return null
    const validation = domain.validation_data ?? null
    const verification = domain.verification_data ?? null
    return {
      id: typeof domain.id === 'string' ? domain.id : (typeof domain.domain_id === 'string' ? domain.domain_id : null),
      name,
      status: typeof domain.status === 'string' ? domain.status : null,
      createdAt: typeof domain.created_on === 'string' ? domain.created_on : null,
      certificateAuthority: typeof domain.certificate_authority === 'string' ? domain.certificate_authority : null,
      zoneTag: typeof domain.zone_tag === 'string' ? domain.zone_tag : null,
      validation: validation
        ? {
            status: typeof validation.status === 'string' ? validation.status : null,
            method: typeof validation.method === 'string' ? validation.method : null,
            txtName: typeof validation.txt_name === 'string' ? validation.txt_name : null,
            txtValue: typeof validation.txt_value === 'string' ? validation.txt_value : null,
            errorMessage: typeof validation.error_message === 'string' ? validation.error_message : null,
          }
        : null,
      verification: verification
        ? {
            status: typeof verification.status === 'string' ? verification.status : null,
            errorMessage: typeof verification.error_message === 'string' ? verification.error_message : null,
          }
        : null,
    }
  }

  /** `GET …/domains`: `pages-domains-get-domains`, paged at the 25 Cloudflare allows. */
  async domains(project: string): Promise<PagesDomainsResult> {
    const { token, accountId } = await this.credentials()
    const name = normalizeProject(project)
    const domains: PagesDomainView[] = []
    for (let page = 1; page <= 10; page += 1) {
      const batch = (await this.request(`${this.projectPath(accountId, name)}/domains?page=${page}&per_page=25`, { token })) as unknown
      if (!Array.isArray(batch) || batch.length === 0) break
      for (const entry of batch as DomainResponse[]) {
        const view = this.domainView(entry)
        if (view) domains.push(view)
      }
      if (batch.length < 25) break
    }
    return { project: name, count: domains.length, domains }
  }

  /** `POST …/domains` with `{name}`: `pages-domains-add-domain`. */
  async addDomain(project: string, domain: string): Promise<AddPagesDomainResult> {
    const { token, accountId } = await this.credentials()
    const name = normalizeProject(project)
    const hostname = normalizeDomain(domain)
    const created = (await this.request(`${this.projectPath(accountId, name)}/domains`, {
      token,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: hostname }),
    })) as DomainResponse | null
    const view = created ? this.domainView(created) : null
    if (!view) throw new Error('Cloudflare accepted the domain but returned no record for it, so the result cannot be reported. Retry pages_domain_add.')
    // A zone on this account is wired up by Cloudflare; any other hostname needs
    // a CNAME before the certificate can be issued, so say exactly what to add.
    const dnsSetup = view.zoneTag ? null : { type: 'CNAME' as const, name: hostname, target: `${name}.pages.dev` }
    return {
      project: name,
      added: true,
      domain: view,
      dnsSetup,
      warning:
        view.status === 'active'
          ? null
          : `Cloudflare reports ${view.status ?? 'an unknown status'} for ${hostname}. ${
              dnsSetup ? `Point ${dnsSetup.type} ${dnsSetup.name} at ${dnsSetup.target}, then read pages_domains until it is active.` : 'Read pages_domains until it is active.'
            }`,
    }
  }

  /** `DELETE …/domains/{domain_name}`: `pages-domains-delete-domain`, result null. */
  async removeDomain(project: string, domain: string, confirm: boolean): Promise<{ removed: true; project: string; domain: string; alreadyGone: boolean }> {
    if (!confirm) throw new Error('Pass confirm: true to remove the custom domain; the hostname stops serving this project.')
    const { token, accountId } = await this.credentials()
    const name = normalizeProject(project)
    const hostname = normalizeDomain(domain)
    let alreadyGone = false
    try {
      await this.request(`${this.projectPath(accountId, name)}/domains/${encodeURIComponent(hostname)}`, { token, method: 'DELETE' })
    } catch (error) {
      if (error instanceof CloudflareError && error.status === 404) alreadyGone = true
      else throw error
    }
    return { removed: true, project: name, domain: hostname, alreadyGone }
  }

  async remove(project: string, confirm: boolean): Promise<{ removed: true; project: string; alreadyGone: boolean }> {
    if (!confirm) throw new Error('Pass confirm: true to delete the Pages project.')
    const { token, accountId } = await this.credentials()
    const name = normalizeProject(project)
    let alreadyGone = false
    try {
      await this.request(this.projectPath(accountId, name), { token, method: 'DELETE' })
    } catch (error) {
      if (error instanceof CloudflareError && error.status === 404) alreadyGone = true
      else throw error
    }
    await this.store.remove(name)
    return { removed: true, project: name, alreadyGone }
  }
}
