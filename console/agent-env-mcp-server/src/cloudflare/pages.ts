import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import { blake3 } from '@noble/hashes/blake3.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import type { Config } from '../config.js'
import { pathExists, readTextFile, resolveInsideReal, toPosix } from '../lib/fsx.js'
import { redactText } from '../lib/redact.js'
import type { CloudflarePagesStore, PagesLocalDeploymentRecord } from '../store/cloudflare.js'
import type { SecretStore } from '../store/secrets.js'

const execFileAsync = promisify(execFile)

export type CredentialSource = 'env' | 'secret_store' | 'missing'

export interface CloudflareStatusView {
  configured: boolean
  tokenConfigured: boolean
  accountConfigured: boolean
  tokenSource: CredentialSource
  accountSource: CredentialSource
  verified: boolean
  verificationError: string | null
  projectsCount: number | null
  localDeploymentsCount: number
}

export interface CloudflareProjectSummary {
  id: string
  name: string
  subdomain: string | null
  productionUrl: string | null
  productionBranch: string
  domains: string[]
  createdOn: string | null
  latestDeploymentUrl: string | null
  latestDeploymentStatus: string | null
  latestDeploymentCreatedAt: string | null
}

export interface CloudflareDeploymentSummary {
  id: string
  shortId: string
  projectName: string
  environment: 'production' | 'preview'
  url: string | null
  aliases: string[]
  branch: string | null
  commitMessage: string | null
  status: string
  createdOn: string | null
  modifiedOn: string | null
  localRecordId: string | null
  buildRan: boolean
}

export interface CloudflareDeploymentLogsView {
  projectName: string
  deploymentId: string
  total: number
  lines: Array<{ ts: string; line: string }>
  localBuildLogs: string | null
  localRecord: PagesLocalDeploymentRecord | null
}

export interface DeployPagesInput {
  projectName: string
  sourcePath?: string
  sourceScope?: 'workspace' | 'sandbox'
  outputDir?: string
  build?: boolean
  buildScript?: string
  branch?: string
  author: string
}

export interface DeployPagesResult {
  projectName: string
  projectCreated: boolean
  environment: 'production' | 'preview'
  branch: string
  url: string | null
  productionUrl: string | null
  deployment: CloudflareDeploymentSummary | null
  localRecord: PagesLocalDeploymentRecord
  filesUploaded: number
  totalFiles: number
  totalBytes: number
}

interface ResolvedCredentials {
  token: string
  accountId: string
  tokenSource: CredentialSource
  accountSource: CredentialSource
}

interface ScannedAsset {
  manifestPath: string
  key: string
  base64: string
  contentType: string
  bytes: number
}

const PROJECT_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/
const BUILD_SCRIPT_PATTERN = /^[a-zA-Z0-9:_-]{1,64}$/
const DEPLOYMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{4,80}$/
const MAX_ASSET_FILES = 20_000
const MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024
const UPLOAD_BATCH_MAX_BYTES = 16 * 1024 * 1024
const UPLOAD_BATCH_MAX_FILES = 250

const IGNORED_NAMES = new Set(['.git', 'node_modules', '.agent-env', '.DS_Store', 'Thumbs.db'])

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.pdf': 'application/pdf',
}

export function normalizePagesProjectName(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!PROJECT_NAME_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid Cloudflare Pages project name: "${raw}". Use lowercase letters, digits and dashes (1-58 characters).`,
    )
  }
  return normalized
}

export function sanitizeExternalHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'https:') return null
    if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
      return parsed.origin
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function computeCloudflareAssetHash(base64Content: string, filePath: string): string {
  const ext = extname(filePath).replace(/^\./, '')
  const digest = blake3(utf8ToBytes(`${base64Content}${ext}`))
  return bytesToHex(digest).slice(0, 32)
}

function scrubSecretText(text: string, secretsToScrub: string[]): string {
  let out = redactText(text)
  for (const s of secretsToScrub) {
    if (s && s.length >= 6 && out.includes(s)) {
      out = out.split(s).join('«redacted:cloudflare»')
    }
  }
  return out
}

function isSensitiveFileName(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower === '.env' || lower.startsWith('.env.')) return true
  if (lower.endsWith('.pem') || lower.endsWith('.key') || lower === 'id_rsa' || lower === 'id_ed25519') return true
  return false
}

function contentTypeFor(filePath: string): string {
  const ext = extname(filePath).toLowerCase()
  return CONTENT_TYPES[ext] ?? 'application/octet-stream'
}

function formatPagesDevUrl(subdomainOrName: string | null | undefined): string | null {
  if (!subdomainOrName) return null
  const clean = subdomainOrName.trim().toLowerCase()
  if (!clean) return null
  const url = clean.endsWith('.pages.dev') ? `https://${clean}` : `https://${clean}.pages.dev`
  return sanitizeExternalHttpsUrl(url)
}

interface CfEnvelope<T> {
  success?: boolean
  errors?: Array<{ code?: number; message?: string }>
  messages?: Array<{ code?: number; message?: string }>
  result?: T
}

interface RawCfProject {
  id?: string
  name?: string
  subdomain?: string
  production_branch?: string
  domains?: unknown[]
  created_on?: string
  latest_deployment?: RawCfDeployment | null
}

interface RawCfDeployment {
  id?: string
  short_id?: string
  environment?: string
  url?: string
  aliases?: unknown[]
  deployment_trigger?: {
    metadata?: {
      branch?: string
      commit_message?: string
    }
  }
  latest_stage?: {
    name?: string
    status?: string
  }
  created_on?: string
  modified_on?: string
}

class CloudflareHttpError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly cfCode?: number,
  ) {
    super(message)
  }
}

export class CloudflarePagesService {
  constructor(
    private readonly config: Config,
    private readonly secrets: SecretStore,
    private readonly store: CloudflarePagesStore,
  ) {}

  private get apiBase(): string {
    return this.config.cloudflareApiBase.replace(/\/+$/, '')
  }

  async resolveCredentials(): Promise<ResolvedCredentials> {
    const envToken = this.config.cloudflareApiToken.trim()
    const envAccount = this.config.cloudflareAccountId.trim()

    const storeToken = envToken ? '' : ((await this.secrets.get('cloudflare-api-token')) ?? '').trim()
    const storeAccount = envAccount ? '' : ((await this.secrets.get('cloudflare-account-id')) ?? '').trim()

    const token = envToken || storeToken
    const accountId = envAccount || storeAccount

    return {
      token,
      accountId,
      tokenSource: envToken ? 'env' : storeToken ? 'secret_store' : 'missing',
      accountSource: envAccount ? 'env' : storeAccount ? 'secret_store' : 'missing',
    }
  }

  private async requireCredentials(): Promise<ResolvedCredentials> {
    const creds = await this.resolveCredentials()
    if (!creds.token || !creds.accountId) {
      throw new Error(
        'Cloudflare Pages credentials are incomplete. Save the "cloudflare-api-token" and "cloudflare-account-id" secrets in the Access and Secrets tab or set the CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID variables.',
      )
    }
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(creds.accountId)) {
      throw new Error('Invalid Cloudflare Account ID format.')
    }
    return creds
  }

  private async cfRequest<T>(
    path: string,
    options: {
      method?: string
      bearerToken: string
      body?: BodyInit | null
      headers?: Record<string, string>
      scrubValues?: string[]
    },
  ): Promise<T> {
    const url = `${this.apiBase}${path.startsWith('/') ? path : `/${path}`}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.max(10_000, this.config.cloudflareTimeoutMs))

    try {
      const res = await fetch(url, {
        method: options.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${options.bearerToken}`,
          ...(options.headers ?? {}),
        },
        body: options.body ?? null,
        signal: controller.signal,
      })

      const rawText = await res.text()
      let parsed: CfEnvelope<T> | null = null
      try {
        parsed = rawText ? (JSON.parse(rawText) as CfEnvelope<T>) : null
      } catch {
        parsed = null
      }

      if (!res.ok || (parsed && parsed.success === false)) {
        const firstErr = parsed?.errors?.[0]
        const cfMessage =
          parsed?.errors
            ?.map((e) => (e.code ? `[${e.code}] ${e.message ?? ''}` : (e.message ?? '')))
            .filter(Boolean)
            .join('; ') ||
          rawText.slice(0, 300) ||
          `HTTP ${res.status}`
        throw new CloudflareHttpError(
          scrubSecretText(`Cloudflare API error (${res.status}): ${cfMessage}`, [
            options.bearerToken,
            ...(options.scrubValues ?? []),
          ]),
          res.status,
          firstErr?.code,
        )
      }

      if (parsed && 'result' in parsed) {
        return parsed.result as T
      }
      return undefined as T
    } catch (error) {
      if (error instanceof CloudflareHttpError) throw error
      const msg = error instanceof Error ? error.message : String(error)
      throw new Error(
        scrubSecretText(`Cloudflare API connection error: ${msg}`, [
          options.bearerToken,
          ...(options.scrubValues ?? []),
        ]),
      )
    } finally {
      clearTimeout(timer)
    }
  }

  async getStatus(verify = false): Promise<CloudflareStatusView> {
    const [creds, localList] = await Promise.all([this.resolveCredentials(), this.store.list(undefined, 500)])
    const configured = Boolean(creds.token && creds.accountId)

    let verified = false
    let verificationError: string | null = null
    let projectsCount: number | null = null

    if (configured && verify) {
      try {
        const projects = await this.cfRequest<RawCfProject[]>(
          `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects?per_page=50`,
          { bearerToken: creds.token, scrubValues: [creds.accountId] },
        )
        verified = true
        projectsCount = Array.isArray(projects) ? projects.length : 0
      } catch (err) {
        verificationError = err instanceof Error ? err.message : String(err)
      }
    }

    return {
      configured,
      tokenConfigured: creds.tokenSource !== 'missing',
      accountConfigured: creds.accountSource !== 'missing',
      tokenSource: creds.tokenSource,
      accountSource: creds.accountSource,
      verified,
      verificationError,
      projectsCount,
      localDeploymentsCount: localList.length,
    }
  }

  private mapProject(raw: RawCfProject): CloudflareProjectSummary {
    const name = raw.name ?? 'unnamed'
    const productionUrl = formatPagesDevUrl(raw.subdomain) ?? formatPagesDevUrl(name)
    const domains = Array.isArray(raw.domains) ? raw.domains.filter((d): d is string => typeof d === 'string') : []

    return {
      id: raw.id ?? name,
      name,
      subdomain: raw.subdomain ?? null,
      productionUrl,
      productionBranch: raw.production_branch ?? 'main',
      domains,
      createdOn: raw.created_on ?? null,
      latestDeploymentUrl: sanitizeExternalHttpsUrl(raw.latest_deployment?.url),
      latestDeploymentStatus: raw.latest_deployment?.latest_stage?.status ?? null,
      latestDeploymentCreatedAt: raw.latest_deployment?.created_on ?? null,
    }
  }

  private mapDeployment(
    raw: RawCfDeployment,
    projectName: string,
    localByCfId: Map<string, PagesLocalDeploymentRecord>,
  ): CloudflareDeploymentSummary {
    const id = raw.id ?? ''
    const local = localByCfId.get(id)
    const aliases = Array.isArray(raw.aliases)
      ? raw.aliases.map((a) => sanitizeExternalHttpsUrl(a)).filter((a): a is string => Boolean(a))
      : []

    return {
      id,
      shortId: raw.short_id ?? id.slice(0, 8),
      projectName,
      environment: raw.environment === 'production' ? 'production' : 'preview',
      url: sanitizeExternalHttpsUrl(raw.url),
      aliases,
      branch: raw.deployment_trigger?.metadata?.branch ?? local?.branch ?? null,
      commitMessage: raw.deployment_trigger?.metadata?.commit_message ?? null,
      status: raw.latest_stage?.status ?? 'unknown',
      createdOn: raw.created_on ?? null,
      modifiedOn: raw.modified_on ?? null,
      localRecordId: local?.id ?? null,
      buildRan: local?.buildRan ?? false,
    }
  }

  async listProjects(): Promise<CloudflareProjectSummary[]> {
    const creds = await this.requireCredentials()
    const raw = await this.cfRequest<RawCfProject[]>(
      `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects?per_page=100`,
      { bearerToken: creds.token, scrubValues: [creds.accountId] },
    )
    const list = Array.isArray(raw) ? raw : []
    return list.map((p) => this.mapProject(p)).sort((a, b) => a.name.localeCompare(b.name))
  }

  async createProject(projectName: string, productionBranch = 'main'): Promise<CloudflareProjectSummary> {
    const creds = await this.requireCredentials()
    const normalized = normalizePagesProjectName(projectName)
    const cleanBranch = productionBranch.trim() || 'main'
    const created = await this.cfRequest<RawCfProject>(
      `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects`,
      {
        method: 'POST',
        bearerToken: creds.token,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: normalized,
          production_branch: cleanBranch,
        }),
        scrubValues: [creds.accountId],
      },
    )
    return this.mapProject(created)
  }

  async listDeployments(projectName: string): Promise<{
    deployments: CloudflareDeploymentSummary[]
    localDeployments: PagesLocalDeploymentRecord[]
  }> {
    const creds = await this.requireCredentials()
    const normalized = normalizePagesProjectName(projectName)
    const [rawDeps, localDeployments] = await Promise.all([
      this.cfRequest<RawCfDeployment[]>(
        `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(normalized)}/deployments?per_page=50`,
        { bearerToken: creds.token, scrubValues: [creds.accountId] },
      ),
      this.store.list(normalized, 100),
    ])

    const localByCfId = new Map<string, PagesLocalDeploymentRecord>()
    for (const rec of localDeployments) {
      if (rec.cloudflareId) localByCfId.set(rec.cloudflareId, rec)
    }

    const list = Array.isArray(rawDeps) ? rawDeps : []
    return {
      deployments: list.map((d) => this.mapDeployment(d, normalized, localByCfId)),
      localDeployments,
    }
  }

  async getDeploymentLogs(projectName: string, deploymentId: string): Promise<CloudflareDeploymentLogsView> {
    const creds = await this.requireCredentials()
    const normalized = normalizePagesProjectName(projectName)
    if (!DEPLOYMENT_ID_PATTERN.test(deploymentId.trim())) {
      throw new Error('Invalid Cloudflare deployment id.')
    }
    const cleanId = deploymentId.trim()

    const [localRecord, cfLogs] = await Promise.all([
      this.store.get(cleanId),
      this.cfRequest<{
        total?: number
        data?: Array<{ ts?: string; line?: string }>
      }>(
        `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(normalized)}/deployments/${encodeURIComponent(cleanId)}/history/logs`,
        { bearerToken: creds.token, scrubValues: [creds.accountId] },
      ).catch(() => ({ total: 0, data: [] })),
    ])

    const lines = Array.isArray(cfLogs?.data)
      ? cfLogs.data.map((entry) => ({
          ts: typeof entry.ts === 'string' ? entry.ts : '',
          line: scrubSecretText(typeof entry.line === 'string' ? entry.line : '', [creds.token, creds.accountId]),
        }))
      : []

    return {
      projectName: normalized,
      deploymentId: cleanId,
      total: typeof cfLogs?.total === 'number' ? cfLogs.total : lines.length,
      lines,
      localBuildLogs: localRecord?.buildLogs ? scrubSecretText(localRecord.buildLogs, [creds.token]) : null,
      localRecord,
    }
  }

  async deleteDeployment(
    projectName: string,
    deploymentId: string,
  ): Promise<{ deleted: true; projectName: string; deploymentId: string }> {
    const creds = await this.requireCredentials()
    const normalized = normalizePagesProjectName(projectName)
    if (!DEPLOYMENT_ID_PATTERN.test(deploymentId.trim())) {
      throw new Error('Invalid Cloudflare deployment id.')
    }
    const cleanId = deploymentId.trim()
    await this.cfRequest<unknown>(
      `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(normalized)}/deployments/${encodeURIComponent(cleanId)}?force=true`,
      {
        method: 'DELETE',
        bearerToken: creds.token,
        scrubValues: [creds.accountId],
      },
    )
    await this.store.removeDeployment(cleanId)
    return { deleted: true, projectName: normalized, deploymentId: cleanId }
  }

  async deleteProject(projectName: string): Promise<{ deleted: true; projectName: string }> {
    const creds = await this.requireCredentials()
    const normalized = normalizePagesProjectName(projectName)
    await this.cfRequest<unknown>(
      `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(normalized)}`,
      {
        method: 'DELETE',
        bearerToken: creds.token,
        scrubValues: [creds.accountId],
      },
    )
    await this.store.removeProject(normalized)
    return { deleted: true, projectName: normalized }
  }

  private async runSafeBuild(sourceDir: string, buildScript: string, secretValues: string[]): Promise<string> {
    if (!BUILD_SCRIPT_PATTERN.test(buildScript)) {
      throw new Error(`Invalid build script name: "${buildScript}".`)
    }
    const pkgPath = await resolveInsideReal(sourceDir, 'package.json')
    const rawPkg = await readTextFile(pkgPath)
    if (!rawPkg) {
      throw new Error('The project folder has no package.json, which the automatic build needs.')
    }
    let parsedPkg: { scripts?: Record<string, unknown> }
    try {
      parsedPkg = JSON.parse(rawPkg) as { scripts?: Record<string, unknown> }
    } catch {
      throw new Error('Could not parse package.json in the project directory.')
    }
    if (!parsedPkg.scripts || typeof parsedPkg.scripts[buildScript] !== 'string') {
      throw new Error(`No "${buildScript}" script in package.json.`)
    }

    // Strip server credentials before running repository build script
    const safeEnv: NodeJS.ProcessEnv = { ...process.env }
    delete safeEnv.CLOUDFLARE_API_TOKEN
    delete safeEnv.CLOUDFLARE_ACCOUNT_ID
    delete safeEnv.GEMINI_API_KEY
    delete safeEnv.AGENT_ENV_UI_TOKEN
    delete safeEnv.AGENT_ENV_SECRET_KEY
    delete safeEnv.AGENT_ENV_GITHUB_TOKEN
    delete safeEnv.GITHUB_TOKEN

    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    try {
      const outcome = await execFileAsync(npmBin, ['run', buildScript], {
        cwd: sourceDir,
        env: safeEnv,
        timeout: Math.max(15_000, this.config.cloudflareTimeoutMs),
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      })
      const combined = [outcome.stdout, outcome.stderr].filter(Boolean).join('\n').trim()
      return scrubSecretText(combined || `npm run ${buildScript} finished with code 0.`, secretValues)
    } catch (error) {
      const errObj = error as {
        stdout?: string
        stderr?: string
        message?: string
      }
      const detail = [errObj.stdout, errObj.stderr, errObj.message].filter(Boolean).join('\n').trim()
      throw new Error(
        scrubSecretText(`The "npm run ${buildScript}" build failed:\n${detail.slice(-1500)}`, secretValues),
      )
    }
  }

  private async resolveBuildOutputDir(
    sourceDir: string,
    requestedOutputDir?: string,
  ): Promise<{ dir: string; label: string }> {
    if (requestedOutputDir && requestedOutputDir.trim()) {
      const resolved = await resolveInsideReal(sourceDir, requestedOutputDir.trim())
      const info = await stat(resolved).catch(() => null)
      if (!info || !info.isDirectory()) {
        throw new Error(`The output directory "${requestedOutputDir}" does not exist or is not a directory.`)
      }
      return {
        dir: resolved,
        label: toPosix(relative(sourceDir, resolved)) || '.',
      }
    }

    const candidates = ['dist', 'build', 'out', 'public', '.']
    for (const candidate of candidates) {
      const candidatePath = await resolveInsideReal(sourceDir, candidate)
      if (candidate === '.') {
        const hasIndex = await pathExists(join(candidatePath, 'index.html'))
        if (hasIndex) return { dir: candidatePath, label: '.' }
        continue
      }
      const info = await stat(candidatePath).catch(() => null)
      if (info?.isDirectory()) {
        return { dir: candidatePath, label: candidate }
      }
    }

    throw new Error(
      'No static directory to deploy was found (checked dist, build, out, public and index.html in the source directory). Pass the outputDir parameter.',
    )
  }

  private async scanAssets(outputDir: string): Promise<{ assets: ScannedAsset[]; totalBytes: number }> {
    const assets: ScannedAsset[] = []
    let totalBytes = 0

    const visit = async (dir: string): Promise<void> => {
      const dirents = await readdir(dir, { withFileTypes: true })
      for (const dirent of dirents) {
        if (dirent.isSymbolicLink()) continue
        if (IGNORED_NAMES.has(dirent.name) || isSensitiveFileName(dirent.name)) continue

        const full = resolve(dir, dirent.name)
        if (dirent.isDirectory()) {
          await visit(full)
          continue
        }
        if (!dirent.isFile()) continue

        if (assets.length >= MAX_ASSET_FILES) {
          throw new Error(`The limit of ${MAX_ASSET_FILES} files for a Cloudflare Pages deployment is exceeded.`)
        }
        const info = await stat(full)
        if (info.size > MAX_SINGLE_FILE_BYTES) {
          throw new Error(
            `File "${toPosix(relative(outputDir, full))}" exceeds the Cloudflare Pages 25 MiB single-asset limit.`,
          )
        }

        const relPosix = toPosix(relative(outputDir, full))
        const raw = await readFile(full)
        const base64 = raw.toString('base64')
        const key = computeCloudflareAssetHash(base64, relPosix)
        assets.push({
          manifestPath: `/${relPosix}`,
          key,
          base64,
          contentType: contentTypeFor(relPosix),
          bytes: raw.byteLength,
        })
        totalBytes += raw.byteLength
      }
    }

    await visit(outputDir)
    if (assets.length === 0) {
      throw new Error('The output directory is empty: no static files to upload to Cloudflare Pages.')
    }
    return { assets, totalBytes }
  }

  async deploy(input: DeployPagesInput): Promise<DeployPagesResult> {
    const projectName = normalizePagesProjectName(input.projectName)
    const scope: 'workspace' | 'sandbox' = input.sourceScope === 'sandbox' ? 'sandbox' : 'workspace'
    const baseRoot = scope === 'sandbox' ? this.config.sandboxDir : this.config.workspaceDir
    const relSource = (input.sourcePath ?? '.').trim() || '.'
    const sourceDir = await resolveInsideReal(baseRoot, relSource)

    const sourceStat = await stat(sourceDir).catch(() => null)
    if (!sourceStat || !sourceStat.isDirectory()) {
      throw new Error(`Source directory "${relSource}" does not exist in ${scope}.`)
    }

    const creds = await this.requireCredentials()
    const scrubValues = [creds.token, creds.accountId]

    let buildLogs = ''
    const buildRan = Boolean(input.build)
    const buildScript = buildRan ? input.buildScript?.trim() || 'build' : null
    let outputLabel = input.outputDir?.trim() || '.'

    try {
      if (buildRan && buildScript) {
        buildLogs = await this.runSafeBuild(sourceDir, buildScript, scrubValues)
      }

      const resolvedOutput = await this.resolveBuildOutputDir(sourceDir, input.outputDir)
      outputLabel = resolvedOutput.label
      const { assets, totalBytes } = await this.scanAssets(resolvedOutput.dir)

      // 1. Verify or auto-create project
      let projectCreated = false
      let productionBranch = 'main'
      let projectSubdomain: string | null = projectName

      try {
        const existingProject = await this.cfRequest<RawCfProject>(
          `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(projectName)}`,
          { bearerToken: creds.token, scrubValues },
        )
        productionBranch = existingProject?.production_branch || 'main'
        projectSubdomain = existingProject?.subdomain || projectName
      } catch (err) {
        if (err instanceof CloudflareHttpError && (err.statusCode === 404 || err.cfCode === 8000007)) {
          const created = await this.cfRequest<RawCfProject>(
            `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects`,
            {
              method: 'POST',
              bearerToken: creds.token,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: projectName,
                production_branch: input.branch?.trim() || 'main',
              }),
              scrubValues,
            },
          )
          projectCreated = true
          productionBranch = created?.production_branch || input.branch?.trim() || 'main'
          projectSubdomain = created?.subdomain || projectName
        } else {
          throw err
        }
      }

      const targetBranch = input.branch?.trim() || productionBranch
      const environment: 'production' | 'preview' = targetBranch === productionBranch ? 'production' : 'preview'

      // 2. Request ephemeral JWT upload token
      const tokenResult = await this.cfRequest<{ jwt?: string }>(
        `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(projectName)}/upload-token`,
        { bearerToken: creds.token, scrubValues },
      )
      const uploadJwt = tokenResult?.jwt?.trim()
      if (!uploadJwt) {
        throw new Error('The Cloudflare API did not return a JWT upload token for a direct deployment.')
      }

      // 3. Check missing asset hashes
      const allHashes = Array.from(new Set(assets.map((a) => a.key)))
      const missingHashesRaw = await this.cfRequest<string[]>('/pages/assets/check-missing', {
        method: 'POST',
        bearerToken: uploadJwt,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hashes: allHashes }),
        scrubValues: [...scrubValues, uploadJwt],
      })
      const missingSet = new Set(Array.isArray(missingHashesRaw) ? missingHashesRaw : allHashes)

      // Deduplicate by content hash before uploading
      const uniqueAssetsToUpload: ScannedAsset[] = []
      const queuedHashes = new Set<string>()
      for (const asset of assets) {
        if (missingSet.has(asset.key) && !queuedHashes.has(asset.key)) {
          queuedHashes.add(asset.key)
          uniqueAssetsToUpload.push(asset)
        }
      }

      // 4. Upload missing assets in size-bounded batches
      let uploadedCount = 0
      let currentBatch: ScannedAsset[] = []
      let currentBatchBytes = 0

      const flushBatch = async (): Promise<void> => {
        if (currentBatch.length === 0) return
        const payload = currentBatch.map((a) => ({
          key: a.key,
          value: a.base64,
          metadata: { contentType: a.contentType },
          base64: true,
        }))
        await this.cfRequest<unknown>('/pages/assets/upload', {
          method: 'POST',
          bearerToken: uploadJwt,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          scrubValues: [...scrubValues, uploadJwt],
        })
        uploadedCount += currentBatch.length
        currentBatch = []
        currentBatchBytes = 0
      }

      for (const asset of uniqueAssetsToUpload) {
        if (
          currentBatch.length >= UPLOAD_BATCH_MAX_FILES ||
          (currentBatch.length > 0 && currentBatchBytes + asset.bytes > UPLOAD_BATCH_MAX_BYTES)
        ) {
          await flushBatch()
        }
        currentBatch.push(asset)
        currentBatchBytes += asset.bytes
      }
      await flushBatch()

      // 5. Upsert all asset hashes
      await this.cfRequest<unknown>('/pages/assets/upsert-hashes', {
        method: 'POST',
        bearerToken: uploadJwt,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hashes: allHashes }),
        scrubValues: [...scrubValues, uploadJwt],
      })

      // 6. Create deployment with manifest FormData
      const manifest: Record<string, string> = {}
      for (const asset of assets) {
        manifest[asset.manifestPath] = asset.key
      }
      const form = new FormData()
      form.append('manifest', JSON.stringify(manifest))
      if (targetBranch) {
        form.append('branch', targetBranch)
      }

      const createdDeployment = await this.cfRequest<RawCfDeployment>(
        `/accounts/${encodeURIComponent(creds.accountId)}/pages/projects/${encodeURIComponent(projectName)}/deployments`,
        {
          method: 'POST',
          bearerToken: creds.token,
          body: form,
          scrubValues,
        },
      )

      const productionUrl = formatPagesDevUrl(projectSubdomain ?? projectName)
      const deploymentUrl = sanitizeExternalHttpsUrl(createdDeployment?.url) ?? productionUrl
      const localRecord = await this.store.record({
        cloudflareId: createdDeployment?.id ?? null,
        projectName,
        branch: targetBranch,
        environment,
        url: deploymentUrl,
        productionUrl,
        sourceScope: scope,
        sourcePath: relSource,
        outputPath: outputLabel,
        buildRan,
        buildScript,
        buildLogs,
        filesUploaded: uploadedCount,
        totalBytes,
        status: 'succeeded',
        error: null,
        author: input.author,
      })

      const summary = createdDeployment
        ? this.mapDeployment(
            createdDeployment,
            projectName,
            new Map(createdDeployment.id ? [[createdDeployment.id, localRecord]] : []),
          )
        : null

      return {
        projectName,
        projectCreated,
        environment,
        branch: targetBranch,
        url: deploymentUrl,
        productionUrl,
        deployment: summary,
        localRecord,
        filesUploaded: uploadedCount,
        totalFiles: assets.length,
        totalBytes,
      }
    } catch (error) {
      const cleanErr = scrubSecretText(error instanceof Error ? error.message : String(error), scrubValues)
      await this.store
        .record({
          cloudflareId: null,
          projectName,
          branch: input.branch?.trim() || null,
          environment: input.branch?.trim() && input.branch.trim() !== 'main' ? 'preview' : 'production',
          url: null,
          productionUrl: formatPagesDevUrl(projectName),
          sourceScope: scope,
          sourcePath: relSource,
          outputPath: outputLabel,
          buildRan,
          buildScript,
          buildLogs,
          filesUploaded: 0,
          totalBytes: 0,
          status: 'failed',
          error: cleanErr,
          author: input.author,
        })
        .catch(() => undefined)
      throw new Error(cleanErr)
    }
  }
}
