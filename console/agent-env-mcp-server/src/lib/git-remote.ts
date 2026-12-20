/**
 * R367 / T118: one validator for every git remote URL that can reach a git
 * command, and one invocation guard for the arguments of every git call.
 *
 * GHSA-3vc8-qc33-7g2j: a remote URL with an ext:: helper makes git run an
 * arbitrary command, and the helper receives credentials. Our tools accept
 * agent-supplied remote URLs, so only https, ssh (with an explicit host) and
 * git+https are allowed. All other schemes, flags, control characters, spaces,
 * backslashes and shell characters are refused before any process starts.
 */
import { redactText } from './redact.js'

export const GIT_REMOTE_MAX_LENGTH = 2000

export type GitRemoteErrorCode =
  | 'GIT_REMOTE_EMPTY'
  | 'GIT_REMOTE_TOO_LONG'
  | 'GIT_REMOTE_CONTROL'
  | 'GIT_REMOTE_ENCODED_NEWLINE'
  | 'GIT_REMOTE_FLAG'
  | 'GIT_REMOTE_EXT'
  | 'GIT_REMOTE_SCHEME_MARKER'
  | 'GIT_REMOTE_SPACE'
  | 'GIT_REMOTE_BACKSLASH'
  | 'GIT_REMOTE_SHELL'
  | 'GIT_REMOTE_SCHEME'
  | 'GIT_REMOTE_SSH_HOST'
  | 'GIT_REMOTE_HOST'
  | 'GIT_REMOTE_INVALID'

export class GitRemoteError extends Error {
  constructor(
    readonly code: GitRemoteErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'GitRemoteError'
  }
}

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const ENCODED_NEWLINE_RE = /%0[ad]|%00/i
const SHELL_RE = /[;|`$()<>{}[\]*!'"]/
const HOST_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/
const SCHEME_URL_RE = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//i
const SCHEME_COLON_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/
const REMOTE_COMMANDS = new Set(['clone', 'fetch', 'pull', 'ls-remote', 'push', 'remote', 'submodule', 'archive', 'bundle'])

function fail(code: GitRemoteErrorCode, detail: string): never {
  throw new GitRemoteError(code, `Git remote URL rejected (${code}): ${detail}`)
}

function validHost(host: string): boolean {
  if (!host || host.startsWith('-') || host.endsWith('-') || host.includes('..')) return false
  if (host.startsWith('[') && host.endsWith(']')) return /^\[[0-9A-Fa-f:.]+\]$/.test(host)
  return HOST_RE.test(host)
}

/**
 * Validate one remote URL. Returns the original string when it is allowed.
 * Error messages never echo the input, so credentials cannot leak through a
 * refusal.
 */
export function validateGitRemoteUrl(raw: string): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    fail('GIT_REMOTE_EMPTY', 'use an https://, ssh:// or git+https:// repository URL.')
  }
  if (raw.length > GIT_REMOTE_MAX_LENGTH) {
    fail('GIT_REMOTE_TOO_LONG', `the URL is longer than ${GIT_REMOTE_MAX_LENGTH} characters.`)
  }
  if (CONTROL_RE.test(raw)) fail('GIT_REMOTE_CONTROL', 'control characters are not allowed in a remote URL.')
  if (ENCODED_NEWLINE_RE.test(raw)) fail('GIT_REMOTE_ENCODED_NEWLINE', 'percent-encoded newline or NUL bytes are not allowed.')
  if (raw.startsWith('-')) fail('GIT_REMOTE_FLAG', 'a remote URL must not start with a flag.')
  if (/^ext::/i.test(raw)) fail('GIT_REMOTE_EXT', 'the ext:: remote helper is not allowed.')
  if (/^[A-Za-z][A-Za-z0-9+.-]*::/.test(raw)) fail('GIT_REMOTE_SCHEME_MARKER', 'a double colon in a scheme is not allowed.')
  if (/\s/.test(raw)) fail('GIT_REMOTE_SPACE', 'spaces are not allowed in a remote URL.')
  if (raw.includes('\\')) fail('GIT_REMOTE_BACKSLASH', 'backslashes are not allowed in a remote URL.')
  if (SHELL_RE.test(raw)) fail('GIT_REMOTE_SHELL', 'shell characters are not allowed in a remote URL.')
  const queryStart = raw.indexOf('?')
  for (let index = raw.indexOf('&'); index >= 0; index = raw.indexOf('&', index + 1)) {
    if (queryStart < 0 || index < queryStart) fail('GIT_REMOTE_SHELL', 'an ampersand is only allowed inside a query string.')
  }

  const schemeMatch = SCHEME_URL_RE.exec(raw)
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase()
    if (scheme !== 'https' && scheme !== 'ssh' && scheme !== 'git+https') {
      fail('GIT_REMOTE_SCHEME', `scheme "${scheme}" is not allowed; use https, ssh or git+https.`)
    }
    const rest = raw.slice(schemeMatch[0].length)
    const authority = rest.split(/[/?#]/, 1)[0] ?? ''
    const at = authority.lastIndexOf('@')
    const hostPort = at >= 0 ? authority.slice(at + 1) : authority
    if (!hostPort) {
      if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host.')
      fail('GIT_REMOTE_HOST', 'the URL has no host.')
    }
    let host = hostPort
    let port = ''
    if (hostPort.startsWith('[')) {
      const close = hostPort.indexOf(']')
      if (close < 0) {
        if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host.')
        fail('GIT_REMOTE_HOST', 'the URL has no valid host.')
      }
      host = hostPort.slice(0, close + 1)
      const tail = hostPort.slice(close + 1)
      if (tail) {
        if (!tail.startsWith(':')) {
          if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host.')
          fail('GIT_REMOTE_HOST', 'the URL has no valid host.')
        }
        port = tail.slice(1)
      }
    } else {
      const colon = hostPort.lastIndexOf(':')
      if (colon >= 0) {
        host = hostPort.slice(0, colon)
        port = hostPort.slice(colon + 1)
      }
    }
    if (!host) {
      if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host.')
      fail('GIT_REMOTE_HOST', 'the URL has no host.')
    }
    if (!validHost(host)) {
      if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit valid host.')
      fail('GIT_REMOTE_HOST', 'the URL host is not valid.')
    }
    if (port) {
      if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit valid host and port.')
        fail('GIT_REMOTE_INVALID', 'the URL port is not valid.')
      }
    }
    try {
      new URL(raw)
    } catch {
      if (scheme === 'ssh') fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit valid host.')
      fail('GIT_REMOTE_INVALID', 'the URL is not valid.')
    }
    return raw
  }

  if (SCHEME_COLON_RE.test(raw)) fail('GIT_REMOTE_SCHEME', 'only https://, ssh:// with an explicit host, ssh user@host:path and git+https:// are allowed.')
  if (raw.includes('@')) {
    if (!raw.includes(':')) fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host.')
    const scp = /^([^@\s/:]+)@([^:\s]+):(.+)$/.exec(raw)
    if (!scp) fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host and a repository path.')
    const host = scp[2]!
    const path = scp[3]!
    if (!validHost(host)) fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit valid host.')
    if (!path || path.startsWith('-')) fail('GIT_REMOTE_SSH_HOST', 'ssh needs an explicit host and a repository path.')
    return raw
  }
  fail('GIT_REMOTE_SCHEME', 'a local path or a URL without a scheme is not allowed; use https://, ssh:// or git+https://.')
}

function looksLikeRemoteArg(arg: string): boolean {
  if (arg === '') return false
  if (arg.includes('://') || arg.includes('::') || arg.includes('\\')) return true
  if (/^[^@\s]+@[^:\s]+:/.test(arg)) return true
  if (/^[A-Za-z]:[\\/]/.test(arg)) return true
  if (/^(?:file|git|ext|fd|https?|ssh|git\+https):/i.test(arg)) return true
  return false
}

function gitSubcommand(args: readonly string[]): string | null {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!
    if (arg === '-C' || arg === '-c') {
      index += 1
      continue
    }
    if (arg.startsWith('-')) continue
    return arg
  }
  return null
}

/**
 * Check the argument array of a git call before it starts. Any URL-like
 * argument goes through validateGitRemoteUrl; forbidden option tokens that
 * could redirect an upload or run a helper are refused.
 */
const CLONE_VALUE_OPTIONS = new Set([
  '-b', '--branch', '--depth', '--origin', '-o', '--reference', '--template', '--separate-git-dir',
  '--filter', '--shallow-since', '--shallow-exclude', '--jobs', '-j', '--upload-pack', '-u', '--config',
])

export function validateGitArgv(args: readonly string[]): void {
  if (!Array.isArray(args) || args.length === 0) fail('GIT_REMOTE_INVALID', 'the git argument list is empty.')
  const command = gitSubcommand(args)
  const remoteCommand = command !== null && REMOTE_COMMANDS.has(command)
  let skipNext = false
  let commandSeen = false
  let cloneTargetSeen = false
  for (const arg of args) {
    if (typeof arg !== 'string') fail('GIT_REMOTE_INVALID', 'every git argument must be a string.')
    if (arg.includes('\0')) fail('GIT_REMOTE_CONTROL', 'control characters are not allowed in git arguments.')
    if (arg !== '--receive-pack=git-receive-pack' && (/^(?:--upload-pack|--receive-pack|--config|--help|-u)(?:=|\s|$)/.test(arg) || /^-c\s/.test(arg))) {
      fail('GIT_REMOTE_FLAG', 'remote helper or config flags are not allowed in a git invocation.')
    }
    if (skipNext) {
      skipNext = false
      continue
    }
    if (arg === '-C' || arg === '-c' || (command === 'clone' && CLONE_VALUE_OPTIONS.has(arg))) {
      skipNext = true
      continue
    }
    if (arg.startsWith('-')) continue
    if (!commandSeen && command !== null && arg === command) {
      commandSeen = true
      continue
    }
    const value = arg.trimStart()
    if (command === 'clone' && !cloneTargetSeen) {
      cloneTargetSeen = true
      validateGitRemoteUrl(arg)
      continue
    }
    if (looksLikeRemoteArg(value) || value.startsWith('./') || value.startsWith('../')) {
      validateGitRemoteUrl(value)
      continue
    }
    if (remoteCommand && (value === '' || value.trim() === '')) {
      validateGitRemoteUrl(arg)
    }
  }
}

/** Sanitise credentials in URLs, query tokens, headers and environment secrets. */
export function sanitizeGitSecrets(text: string, extraSecrets: string[] = []): string {
  return redactText(text, extraSecrets)
}
