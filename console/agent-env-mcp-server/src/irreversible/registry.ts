/**
 * One list of the actions that cannot be undone.
 *
 * Consent per tool was the old shape: each tool carried its own rule, and a new
 * tool was unprotected until someone remembered to add one. Here an action is a
 * class of risk, not a tool. A tool either names the action it belongs to, or
 * its command text matches one, and the single guard in `runtime.ts` asks this
 * list before any handler runs. Adding a row here protects that action
 * everywhere it can be reached from, including `sandbox_exec`.
 *
 * The fields are the answer to four questions an operator asks: what is this,
 * how bad is it, does it need consent, and how long does one consent last.
 */
import { computeParamsHash, extractToolTarget } from '../store/policies.js'

export type IrreversibleWeight = 'low' | 'medium' | 'high' | 'critical'

export interface IrreversibleAction {
  /** Stable id that a consent names and a refusal quotes. */
  id: string
  description: string
  weight: IrreversibleWeight
  /** `false` only for actions that are listed for clarity and carry no risk. */
  requiresConsent: boolean
  /** How long one consent for this action stays valid. */
  consentTtlMs: number
  /** Two different operators must grant consent, not one. */
  fourEyes: boolean
  /** The call may be answered with a preview instead of being executed. */
  dryRun: boolean
  /** Tools whose whole purpose is this action. */
  tools: string[]
  /** Command text of the tool call, as a regular expression source. */
  commandPatterns?: string[]
  /** Anything else a tool and its arguments have to satisfy. */
  matches?: (tool: string, args: Record<string, unknown>) => boolean
}

const MINUTE = 60_000

/** Hosts that deliver a message to people, where a wrong send cannot be recalled. */
const NOTIFY_HOSTS = [
  'hooks.slack.com',
  'discord.com/api/webhooks',
  'discordapp.com/api/webhooks',
  'api.telegram.org',
  'api.sendgrid.com',
  'api.mailgun.net',
  'api.postmarkapp.com',
  'outlook.office.com/webhook',
  'webhook.office.com',
]

/** A connector tool name that changes something on the other side. */
const CONNECTOR_WRITE = /(create|update|delete|remove|send|post|write|merge|close|comment|archive|move|assign|upload|publish)/i

export const IRREVERSIBLE_ACTIONS: IrreversibleAction[] = [
  {
    id: 'publish',
    description: 'Publikacja paczki do rejestru (npm, cargo, twine) albo wydania na GitHubie — numeru wersji nie da się cofnąć.',
    weight: 'critical',
    requiresConsent: true,
    consentTtlMs: 30 * MINUTE,
    fourEyes: true,
    dryRun: false,
    tools: [],
    commandPatterns: [
      '\\b(?:npm|pnpm|yarn|bun)\\s+(?:--?[\\w-]+\\s+)*publish\\b',
      '\\bcargo\\s+publish\\b',
      '\\btwine\\s+upload\\b',
      '\\bgh\\s+release\\s+create\\b',
    ],
  },
  {
    id: 'secret_write',
    description: 'Zapis lub usunięcie sekretu — po usunięciu klucza nie da się odszyfrować starej wartości.',
    weight: 'critical',
    requiresConsent: true,
    consentTtlMs: 10 * MINUTE,
    fourEyes: true,
    dryRun: false,
    tools: ['secret_set', 'secret_remove'],
  },
  {
    id: 'git_push',
    description: 'Wypchnięcie commitów do zdalnego repozytorium (git push, git send-email).',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: [],
    // Flags such as `-C repo` come before the subcommand, so the gap is not empty.
    commandPatterns: ['\\bgit\\b[^|;&\\n]*\\s+push\\b', '\\bgit\\b[^|;&\\n]*\\s+send-email\\b'],
  },
  {
    id: 'deploy_run',
    description: 'Wdrożenie, podmiana albo usunięcie działającej aplikacji (app_deploy, pages_deploy, wrangler, docker push).',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 30 * MINUTE,
    fourEyes: false,
    dryRun: false,
    tools: ['app_deploy', 'app_remove', 'pages_deploy', 'pages_delete'],
    commandPatterns: [
      '\\b(?:wrangler|vercel|netlify|flyctl|heroku)\\b[^|;&\\n]*\\b(?:deploy|publish|release|promote)\\b',
      '\\bdocker\\s+push\\b',
    ],
  },
  {
    id: 'home_delete',
    description: 'Usunięcie danych w domu agenta: notatki pamięci, skilla, artefaktu, dokumentu RAG, promptu, celu albo cofnięcie snapshotu.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: [
      'memory_delete',
      'skill_delete',
      'artifact_delete',
      'rag_delete_document',
      'prompt_delete',
      'workflow_delete',
      'snapshot_restore',
      'goal_delete',
    ],
  },
  {
    id: 'sandbox_exec',
    description: 'Wykonanie dowolnej komendy powłoki w piaskownicy albo w przestrzeni roboczej.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['sandbox_exec', 'sandbox_run', 'sandbox_vm_eval'],
  },
  {
    id: 'connector_write',
    description: 'Zmiana stanu po drugiej stronie connectora: zgłoszenie, wpis, komentarz, wiadomość przez mostek MCP.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: false,
    tools: ['mcp_bridge_add', 'mcp_bridge_repin', 'mcp_bridge_remove'],
    matches: (tool, args) => {
      if (tool.startsWith('bridge_')) return true
      if (tool !== 'mcp_bridge_call') return false
      const remote = typeof args.toolName === 'string' ? args.toolName : ''
      return CONNECTOR_WRITE.test(remote)
    },
  },
  {
    id: 'db_execute',
    description: 'Zapis w bazie danych przez db_execute: INSERT, UPDATE, DELETE, DROP — wiersza nie da się odzyskać.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['db_execute'],
  },
  {
    id: 'trace_wipe',
    description: 'Kasowanie śladów i logów: reset piaskownicy i czyszczenie pamięci efemerycznej.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['sandbox_reset', 'ephemeral_memory_sweeper_sweep'],
  },
  {
    id: 'memory_write',
    description:
      'Zapis notatki w pamięci współdzielonej. Odwracalny: usuwa się go przez memory_delete, które ma zgodę, więc zapis nie wymaga zgody — inaczej pierwsza obietnica produktu nie działa na świeżym home.',
    weight: 'low',
    requiresConsent: false,
    consentTtlMs: 0,
    fourEyes: false,
    dryRun: false,
    tools: ['memory_set', 'memory_cross_pollinate', 'graph_link'],
  },
  {
    id: 'notify_send',
    description: 'Wysłanie wiadomości do ludzi: Slack, Discord, Telegram, poczta, webhook.',
    weight: 'medium',
    requiresConsent: true,
    consentTtlMs: 60 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: [],
    matches: (tool, args) => {
      if (tool !== 'http_request') return false
      const method = typeof args.method === 'string' ? args.method.toUpperCase() : 'GET'
      if (method === 'GET' || method === 'HEAD') return false
      const url = typeof args.url === 'string' ? args.url : ''
      return NOTIFY_HOSTS.some((host) => url.includes(host))
    },
  },
  {
    id: 'secret_read',
    description: 'Odczyt metadanych sekretów. Wartość nigdy nie opuszcza magazynu, więc zgoda nie jest wymagana.',
    weight: 'low',
    requiresConsent: false,
    consentTtlMs: 0,
    fourEyes: false,
    dryRun: false,
    tools: ['secret_list'],
  },
]

const WEIGHT_ORDER: Record<IrreversibleWeight, number> = { critical: 4, high: 3, medium: 2, low: 1 }

export function findIrreversibleAction(
  id: string,
  registry: IrreversibleAction[] = IRREVERSIBLE_ACTIONS,
): IrreversibleAction | null {
  return registry.find((action) => action.id === id) ?? null
}

/** The text a command pattern is tested against, for tools that run a command. */
export function commandTextOf(tool: string, args: Record<string, unknown>): string | null {
  if (typeof args.command === 'string') return args.command
  if (typeof args.program === 'string') {
    const rest = Array.isArray(args.args) ? args.args.filter((part): part is string => typeof part === 'string') : []
    return [args.program, ...rest].join(' ').trim()
  }
  return null
}

export interface IrreversibleMatch {
  action: IrreversibleAction
  target: string
  paramsHash: string
  matchedBy: 'command' | 'tool' | 'selector'
}

/**
 * Which action, if any, this call is. A command wins over a tool, because
 * `git push` through `sandbox_exec` is a push, not "a sandbox run". When a call
 * is several actions at once the heaviest one decides.
 */
export function detectIrreversibleCall(
  tool: string,
  args: Record<string, unknown>,
  registry: IrreversibleAction[] = IRREVERSIBLE_ACTIONS,
): IrreversibleMatch | null {
  const command = commandTextOf(tool, args)
  const target = extractToolTarget(tool, args)
  const paramsHash = computeParamsHash(tool, target, args)
  const matches: IrreversibleMatch[] = []

  for (const action of registry) {
    let matchedBy: IrreversibleMatch['matchedBy'] | null = null
    if (action.commandPatterns && command) {
      for (const pattern of action.commandPatterns) {
        if (new RegExp(pattern, 'i').test(command)) {
          matchedBy = 'command'
          break
        }
      }
    }
    if (!matchedBy && action.tools.includes(tool)) matchedBy = 'tool'
    if (!matchedBy && action.matches?.(tool, args)) matchedBy = 'selector'
    if (matchedBy) matches.push({ action, target, paramsHash, matchedBy })
  }

  if (matches.length === 0) return null
  matches.sort((a, b) => WEIGHT_ORDER[b.action.weight] - WEIGHT_ORDER[a.action.weight])
  return matches[0]!
}

/** The registry as a table an operator or a test can read. */
export function describeRegistry(registry: IrreversibleAction[] = IRREVERSIBLE_ACTIONS): Array<{
  id: string
  weight: IrreversibleWeight
  requiresConsent: boolean
  consentTtlMs: number
  fourEyes: boolean
  dryRun: boolean
  tools: string[]
  commandPatterns: string[]
}> {
  return registry.map((action) => ({
    id: action.id,
    weight: action.weight,
    requiresConsent: action.requiresConsent,
    consentTtlMs: action.consentTtlMs,
    fourEyes: action.fourEyes,
    dryRun: action.dryRun,
    tools: action.tools,
    commandPatterns: action.commandPatterns ?? [],
  }))
}
