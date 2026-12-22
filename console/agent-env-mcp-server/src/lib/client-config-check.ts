import { lstat, readFile } from 'node:fs/promises'

import type { Config } from '../config.js'
import { PathError, resolveInsideReal } from './fsx.js'
import { SECRET_RULES, maskSecretMatch } from './secret-scan.js'

/**
 * R469 / T194: read-only inspection of workspace MCP client configuration.
 * It never writes, never uses the network and never echoes a value from the
 * file: only paths, server names, field paths, rule ids and masked matches.
 */
export const CLIENT_CONFIG_MAX_PATHS = 10
export const CLIENT_CONFIG_MAX_FILE_BYTES = 256 * 1024
export const CLIENT_CONFIG_MAX_FINDINGS_PER_FILE = 50
export const CLIENT_CONFIG_MAX_FINDINGS = 200

export type ClientConfigFindingKind =
  | 'stale_servers_key'
  | 'missing_mcp_servers_key'
  | 'unsupported_input_variable'
  | 'unsupported_env_file'
  | 'duplicate_server_name'
  | 'likely_plaintext_secret'
  | 'parse_error'
  | 'too_large'
  | 'not_found'
  | 'not_a_file'
  | 'outside_allowed_roots'
  | 'unreadable'

export interface ClientConfigFinding {
  kind: ClientConfigFindingKind
  severity: 'info' | 'warning' | 'high'
  message: string
  path: string
  server?: string
  field?: string
  rule?: string
  maskedMatch?: string
  line?: number
}

export interface ClientConfigFileResult {
  path: string
  ok: boolean
  bytes?: number
  findings: ClientConfigFinding[]
  counts: {
    staleServersKeys: number
    inputVariables: number
    duplicateServerNames: number
    likelySecrets: number
    unsupportedEnvFiles: number
  }
  truncated: boolean
}

export interface ClientConfigCheckResult {
  readOnly: true
  writes: false
  network: false
  checkedAt: string
  limits: {
    maxPaths: number
    maxFileBytes: number
    maxFindingsPerFile: number
    maxFindings: number
  }
  files: ClientConfigFileResult[]
  findings: ClientConfigFinding[]
  counts: {
    files: number
    okFiles: number
    findings: number
    staleServersKeys: number
    inputVariables: number
    duplicateServerNames: number
    likelySecrets: number
    unsupportedEnvFiles: number
    errors: number
  }
  truncated: boolean
}

function cleanLabel(value: string, max = 80): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlaceholder(value: string): boolean {
  return /\$\{[^}]*\}|\{\{[^}]*\}\}|\$env:|%[A-Za-z_][A-Za-z0-9_]*%|\$[A-Z_][A-Z0-9_]*\b/.test(value)
}

function hasPlaintextUrlCredentials(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i.test(value.trim())
}

async function resolveClientConfigPath(
  config: Config,
  rawPath: string,
): Promise<{ fullPath: string; error?: undefined } | { fullPath?: undefined; error: 'outside_allowed_roots' | 'not_found' }> {
  for (const root of [config.workspaceDir, config.sandboxDir]) {
    try {
      const fullPath = await resolveInsideReal(root, rawPath)
      return { fullPath }
    } catch (error) {
      if (!(error instanceof PathError)) throw error
      // Try the sandbox root next; report outside roots only when both reject.
    }
  }
  return { error: 'outside_allowed_roots' }
}

function lineForVariable(content: string, variable: string): number | undefined {
  const idx = content.indexOf(variable)
  if (idx < 0) return undefined
  return content.slice(0, idx).split('\n').length
}

function collectDuplicates(maps: Array<{ mapName: string; entries: Record<string, unknown> }>): string[] {
  const seenLower = new Map<string, string>()
  const duplicates = new Set<string>()
  for (const { entries } of maps) {
    const local = new Map<string, string>()
    for (const name of Object.keys(entries)) {
      const key = name.toLowerCase()
      const prior = local.get(key) ?? seenLower.get(key)
      if (prior !== undefined && prior !== name) duplicates.add(name)
      local.set(key, name)
      if (!seenLower.has(key)) seenLower.set(key, name)
    }
  }
  return [...duplicates]
}

function scanServerSecrets(
  entry: unknown,
  serverName: string,
  fieldPrefix: string,
  pathLabel: string,
  findings: ClientConfigFinding[],
  addFinding: (finding: ClientConfigFinding) => void,
): void {
  let visitedStrings = 0
  const seen = new Set<string>()

  const visit = (value: unknown, fieldPath: string, depth: number): void => {
    if (depth > 6 || visitedStrings > 500) return
    if (typeof value === 'string') {
      visitedStrings += 1
      const trimmed = value.trim()
      if (!trimmed || trimmed.length > 20_000) return
      if (isPlaceholder(trimmed)) return
      const ruleHit = SECRET_RULES.find((rule) => {
        const re = new RegExp(rule.regex.source, rule.regex.flags.replace('g', ''))
        return re.test(trimmed)
      })
      if (ruleHit) {
        const re = new RegExp(ruleHit.regex.source, ruleHit.regex.flags.replace('g', ''))
        const matched = trimmed.match(re)?.[0] ?? trimmed
        const dedupe = `${serverName}:${fieldPath}:${ruleHit.id}`
        if (!seen.has(dedupe)) {
          seen.add(dedupe)
          addFinding({
            kind: 'likely_plaintext_secret',
            severity: ruleHit.severity === 'high' ? 'high' : 'warning',
            path: pathLabel,
            server: cleanLabel(serverName),
            field: fieldPath,
            rule: ruleHit.id,
            maskedMatch: maskSecretMatch(matched),
            message: `Possible plaintext secret in ${fieldPath} (${ruleHit.kind}); value masked.`,
          })
        }
        return
      }
      const fieldName = fieldPath.split('.').at(-1) ?? ''
      const sensitiveField =
        /(?:token|secret|password|passwd|api[_-]?key|authorization|credential|private[_-]?key|cookie)/i.test(
          fieldName,
        )
      if (sensitiveField && trimmed.length >= 8) {
        const dedupe = `${serverName}:${fieldPath}:sensitive-field`
        if (!seen.has(dedupe)) {
          seen.add(dedupe)
          addFinding({
            kind: 'likely_plaintext_secret',
            severity: 'high',
            path: pathLabel,
            server: cleanLabel(serverName),
            field: fieldPath,
            rule: 'sensitive-field-literal',
            maskedMatch: '[REDACTED]',
            message: `Field ${fieldPath} contains a literal value and looks like a credential; value masked.`,
          })
        }
        return
      }
      if (hasPlaintextUrlCredentials(trimmed)) {
        const dedupe = `${serverName}:${fieldPath}:url-credentials`
        if (!seen.has(dedupe)) {
          seen.add(dedupe)
          addFinding({
            kind: 'likely_plaintext_secret',
            severity: 'high',
            path: pathLabel,
            server: cleanLabel(serverName),
            field: fieldPath,
            rule: 'url-embedded-credentials',
            maskedMatch: '[REDACTED]',
            message: `URL in ${fieldPath} contains embedded credentials; value masked.`,
          })
        }
      }
      return
    }
    if (Array.isArray(value)) {
      value.slice(0, 50).forEach((item, index) => visit(item, `${fieldPath}[${index}]`, depth + 1))
      return
    }
    if (isRecord(value)) {
      for (const [key, nested] of Object.entries(value).slice(0, 100)) {
        const next = fieldPath ? `${fieldPath}.${cleanLabel(key, 60)}` : cleanLabel(key, 60)
        visit(nested, next, depth + 1)
      }
    }
  }

  visit(entry, fieldPrefix, 0)
  // Findings are pushed through addFinding in visit; keep parameter for clarity.
  void findings
}

export async function checkClientConfigs(
  config: Config,
  requestedPaths: string[],
): Promise<ClientConfigCheckResult> {
  const checkedAt = new Date().toISOString()
  const files: ClientConfigFileResult[] = []
  const allFindings: ClientConfigFinding[] = []
  let globalTruncated = false

  const counts = {
    files: 0,
    okFiles: 0,
    findings: 0,
    staleServersKeys: 0,
    inputVariables: 0,
    duplicateServerNames: 0,
    likelySecrets: 0,
    unsupportedEnvFiles: 0,
    errors: 0,
  }

  for (const rawPath of requestedPaths.slice(0, CLIENT_CONFIG_MAX_PATHS)) {
    const pathLabel = cleanLabel(rawPath, 300)
    const fileFindings: ClientConfigFinding[] = []
    let fileTruncated = false
    const addFinding = (finding: ClientConfigFinding): void => {
      if (fileFindings.length >= CLIENT_CONFIG_MAX_FINDINGS_PER_FILE) {
        fileTruncated = true
        return
      }
      fileFindings.push(finding)
      if (fileFindings.length === 1 && typeof finding.line === 'number') {
        // no-op: keeps ordering explicit for readers
      }
    }

    const resolved = await resolveClientConfigPath(config, rawPath)
    if (!resolved.fullPath) {
      addFinding({
        kind: 'outside_allowed_roots',
        severity: 'warning',
        path: pathLabel,
        message:
          'Path is outside the allowed workspace/sandbox roots (or uses a symbolic link); only workspace-relative files are read.',
      })
      files.push({
        path: pathLabel,
        ok: false,
        findings: fileFindings,
        counts: {
          staleServersKeys: 0,
          inputVariables: 0,
          duplicateServerNames: 0,
          likelySecrets: 0,
          unsupportedEnvFiles: 0,
        },
        truncated: false,
      })
      counts.files += 1
      counts.errors += 1
      allFindings.push(...fileFindings)
      continue
    }

    const fullPath = resolved.fullPath
    let bytes: number | undefined
    let content: string | null = null
    try {
      const info = await lstat(fullPath)
      if (!info.isFile()) {
        addFinding({
          kind: 'not_a_file',
          severity: 'warning',
          path: pathLabel,
          message: 'Path exists but is not a regular file; nothing was read.',
        })
      } else if (info.size > CLIENT_CONFIG_MAX_FILE_BYTES) {
        addFinding({
          kind: 'too_large',
          severity: 'warning',
          path: pathLabel,
          message: `File is larger than ${CLIENT_CONFIG_MAX_FILE_BYTES} bytes and was not read.`,
        })
      } else {
        bytes = info.size
        content = await readFile(fullPath, 'utf8')
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      if (code === 'ENOENT') {
        addFinding({
          kind: 'not_found',
          severity: 'info',
          path: pathLabel,
          message: 'File does not exist; nothing was read.',
        })
      } else {
        addFinding({
          kind: 'unreadable',
          severity: 'warning',
          path: pathLabel,
          message: `File could not be read (${code ?? 'unknown error'}); no content was included.`,
        })
      }
    }

    let parsed: unknown = null
    if (content !== null) {
      const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content
      const inputVariables = [...new Set(text.match(/\$\{input:[^}]+\}/g) ?? [])].slice(0, 20)
      for (const variable of inputVariables) {
        addFinding({
          kind: 'unsupported_input_variable',
          severity: 'warning',
          path: pathLabel,
          line: lineForVariable(text, variable),
          rule: 'input-variable',
          message: `Unsupported variable ${cleanLabel(variable, 80)}: VS Code MCP configuration does not resolve \${input:...} variables.`,
        })
      }

      try {
        parsed = JSON.parse(text) as unknown
      } catch {
        addFinding({
          kind: 'parse_error',
          severity: 'warning',
          path: pathLabel,
          message: 'File is not valid JSON (or JSONC with comments); no config keys were evaluated.',
        })
      }
    }

    let staleServersKeys = 0
    let duplicateServerNames = 0
    let likelySecrets = 0
    let unsupportedEnvFiles = 0

    if (content !== null && parsed !== null) {
      if (!isRecord(parsed)) {
        addFinding({
          kind: 'parse_error',
          severity: 'warning',
          path: pathLabel,
          message: 'Top-level JSON value is not an object; no MCP servers were evaluated.',
        })
      } else {
        const mcpServers = isRecord(parsed.mcpServers) ? parsed.mcpServers : null
        const legacyServers = isRecord(parsed.servers) ? parsed.servers : null
        if (legacyServers) {
          staleServersKeys = 1
          addFinding({
            kind: 'stale_servers_key',
            severity: 'warning',
            path: pathLabel,
            field: 'servers',
            message:
              'Uses "servers" (old VS Code Local harness key, removed February 2027); current VS Code / Copilot configs read "mcpServers".',
          })
        }
        if (!mcpServers && !legacyServers) {
          addFinding({
            kind: 'missing_mcp_servers_key',
            severity: 'info',
            path: pathLabel,
            message: 'No "mcpServers" (or legacy "servers") object found in this JSON file.',
          })
        }

        const maps: Array<{ mapName: string; entries: Record<string, unknown> }> = []
        if (mcpServers) maps.push({ mapName: 'mcpServers', entries: mcpServers })
        if (legacyServers) maps.push({ mapName: 'servers', entries: legacyServers })

        for (const dup of collectDuplicates(maps)) {
          duplicateServerNames += 1
          addFinding({
            kind: 'duplicate_server_name',
            severity: 'warning',
            path: pathLabel,
            server: cleanLabel(dup),
            message: `Server name "${cleanLabel(dup)}" appears more than once (case-insensitive match across config maps).`,
          })
        }

        for (const { mapName, entries } of maps) {
          for (const [serverName, entry] of Object.entries(entries).slice(0, 100)) {
            const before = fileFindings.length
            if (isRecord(entry)) {
              if ('envFile' in entry) {
                unsupportedEnvFiles += 1
                addFinding({
                  kind: 'unsupported_env_file',
                  severity: 'warning',
                  path: pathLabel,
                  server: cleanLabel(serverName),
                  field: `${mapName}.${cleanLabel(serverName)}.envFile`,
                  message:
                    'envFile is not supported in VS Code MCP server entries; set env entries directly on the server.',
                })
              }
            }
            const secretStart = fileFindings.length
            scanServerSecrets(
              entry,
              `${mapName}.${cleanLabel(serverName)}`,
              `${mapName}.${cleanLabel(serverName)}`,
              pathLabel,
              fileFindings,
              addFinding,
            )
            likelySecrets += fileFindings.slice(secretStart).filter((f) => f.kind === 'likely_plaintext_secret').length
            void before
          }
        }
      }
    }

    if (fileFindings.length >= CLIENT_CONFIG_MAX_FINDINGS_PER_FILE) fileTruncated = true
    const fileResult: ClientConfigFileResult = {
      path: pathLabel,
      ok: content !== null,
      ...(bytes !== undefined ? { bytes } : {}),
      findings: fileFindings,
      counts: {
        staleServersKeys,
        inputVariables: fileFindings.filter((f) => f.kind === 'unsupported_input_variable').length,
        duplicateServerNames,
        likelySecrets,
        unsupportedEnvFiles,
      },
      truncated: fileTruncated,
    }
    files.push(fileResult)
    counts.files += 1
    if (fileResult.ok) counts.okFiles += 1
    counts.staleServersKeys += staleServersKeys
    counts.inputVariables += fileResult.counts.inputVariables
    counts.duplicateServerNames += duplicateServerNames
    counts.likelySecrets += likelySecrets
    counts.unsupportedEnvFiles += unsupportedEnvFiles
    if (!fileResult.ok) counts.errors += 1
    for (const finding of fileFindings) {
      if (allFindings.length >= CLIENT_CONFIG_MAX_FINDINGS) {
        globalTruncated = true
        break
      }
      allFindings.push(finding)
    }
    if (fileTruncated) globalTruncated = true
  }

  counts.findings = allFindings.length
  return {
    readOnly: true,
    writes: false,
    network: false,
    checkedAt,
    limits: {
      maxPaths: CLIENT_CONFIG_MAX_PATHS,
      maxFileBytes: CLIENT_CONFIG_MAX_FILE_BYTES,
      maxFindingsPerFile: CLIENT_CONFIG_MAX_FINDINGS_PER_FILE,
      maxFindings: CLIENT_CONFIG_MAX_FINDINGS,
    },
    files,
    findings: allFindings,
    counts,
    truncated: globalTruncated,
  }
}
