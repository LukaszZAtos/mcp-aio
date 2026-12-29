export const GIT_CONFIG_EMPTY = process.platform === 'win32' ? 'NUL' : '/dev/null'
export const GIT_ASKPASS_EMPTY = process.platform === 'win32' ? 'NUL' : '/bin/true'

/**
 * R287 / T75: fixed environment for every local git call. User and system git
 * config are ignored, so a machine-wide filter, alias or credential helper
 * cannot change what a local tool does. The repository config is still read
 * (git has no switch to ignore it); the execution keys from it are overridden
 * by LOCAL_GIT_SAFETY_ARGS.
 */
export function buildSafeGitEnv(extraEnv: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    LANG: process.env.LANG ?? 'C.UTF-8',
    GIT_TERMINAL_PROMPT: '0',
    // R367: an empty askpass program, never a prompt; only https and ssh.
    GIT_ASKPASS: GIT_ASKPASS_EMPTY,
    GIT_ALLOW_PROTOCOL: 'https:ssh',
    LC_ALL: 'C.UTF-8',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: GIT_CONFIG_EMPTY,
    GIT_ATTR_NOSYSTEM: '1',
    ...extraEnv,
  }
}

/** Global git flags that disable repo-config command execution keys. */
export const LOCAL_GIT_SAFETY_ARGS: readonly string[] = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  `core.hooksPath=${GIT_CONFIG_EMPTY}`,
  '-c',
  'core.pager=cat',
  '-c',
  `core.attributesFile=${GIT_CONFIG_EMPTY}`,
  // R329: a repository cannot ask git to run its gpg.program through signing.
  '-c',
  'commit.gpgsign=false',
  '-c',
  'tag.gpgsign=false',
  // R336: no repository ssh command, credential helper or non-http/file protocol.
  '-c',
  'core.sshCommand=false',
  '-c',
  'credential.helper=',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.ext.allow=never',
  '-c',
  'protocol.http.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'protocol.file.allow=always',
  '-c',
  'remote.origin.uploadpack=git-upload-pack',
  '-c',
  'remote.origin.receivepack=git-receive-pack',
]
