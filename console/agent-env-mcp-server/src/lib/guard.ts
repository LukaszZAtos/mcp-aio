const DANGEROUS_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'recursive root deletion', pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/(\s|$|\*)/ },
  { label: 'recursive root deletion', pattern: /\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+\/(\s|$|\*)/ },
  { label: 'disk formatting', pattern: /\bmkfs(?:\.[a-z0-9]+)?\b/i },
  { label: 'raw block device write', pattern: /\bdd\b[^|;\n]*\bof=\/dev\/(?:sd|nvme|hd|vd|disk)/i },
  { label: 'fork bomb', pattern: /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;\s*:/ },
  { label: 'system shutdown or reboot', pattern: /(?:^|[;&|]\s*)(?:shutdown|reboot|poweroff|halt)\b/i },
  { label: 'kernel sysrq trigger', pattern: /\/proc\/sysrq-trigger/i },
  { label: 'chmod recursive root', pattern: /\bchmod\s+-R\s+(?:777|000)\s+\/(\s|$)/ },
]

export function checkCommand(command: string): string | null {
  const normalized = command.trim()
  if (!normalized) return 'empty command'
  for (const rule of DANGEROUS_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return rule.label
    }
  }
  return null
}
