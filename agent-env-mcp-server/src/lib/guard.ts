interface Rule {
  pattern: RegExp
  reason: string
}

/**
 * Commands that can wreck the host rather than the sandbox. They are refused
 * unless AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1. This is a guard rail, not a
 * security boundary: the sandbox is a directory, not a container.
 */
const RULES: Rule[] = [
  { pattern: /\brm\s+(-[a-zA-Z]+\s+)*\/(\s|$|\*)/, reason: 'delete the filesystem root' },
  { pattern: /\brm\s+(-[a-zA-Z]+\s+)*~(\s|$|\/)/, reason: 'delete the home directory' },
  { pattern: /\bmkfs(\.\w+)?\b/, reason: 'format a block device' },
  { pattern: /\bdd\b[^\n]*\bof=\/dev\//, reason: 'write raw disk devices' },
  { pattern: /\bsudo\b|\bdoas\b/, reason: 'escalate privileges' },
  { pattern: /\bshutdown\b|\breboot\b|\bhalt\b|\bpoweroff\b/, reason: 'power the machine off' },
  { pattern: /:\s*\(\s*\)\s*\{/, reason: 'fork bomb' },
  { pattern: />\s*\/dev\/(sd|nvme|disk)/, reason: 'overwrite a disk device' },
  { pattern: /\bchmod\s+-R\s+0*777\s+\/(\s|$)/, reason: 'open the whole filesystem' },
  { pattern: /\b(useradd|userdel|passwd)\b/, reason: 'change system accounts' },
]

export function checkCommand(command: string): string | null {
  for (const rule of RULES) {
    if (rule.pattern.test(command)) return rule.reason
  }
  return null
}
