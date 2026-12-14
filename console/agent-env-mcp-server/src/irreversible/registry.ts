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
const CONNECTOR_WRITE =
  /(create|update|delete|remove|send|post|write|merge|close|comment|archive|move|assign|upload|publish)/i

export const IRREVERSIBLE_ACTIONS: IrreversibleAction[] = [
  {
    id: 'publish',
    description:
      'Publishing a package to a registry (npm, cargo, twine) or a GitHub release: a version number cannot be taken back.',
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
    id: 'agent_disable',
    description: 'Disabling an agent stops its inbox and its work: a queued swarm task cannot be recovered from the agent side.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['agent_disable'],
  },
  {
    id: 'agent_token_revoke',
    description: 'Revoking or rotating an agent token breaks every client that uses it, and the old secret cannot be restored.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: false,
    tools: ['agent_revoke_token', 'agent_rotate_token'],
  },
  {
    id: 'agent_privileged_command',
    description: 'A command that tells an agent to act with elevated rights or on a non-reversible action.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: [],
    matches: (tool, args) =>
      tool === 'agent_command_send' && (args.requiresApproval === true || typeof args.approveAction === 'string'),
  },
  {
    id: 'secret_write',
    description: 'Secret write or delete: once the key is gone the old value cannot be decrypted.',
    weight: 'critical',
    requiresConsent: true,
    consentTtlMs: 10 * MINUTE,
    fourEyes: true,
    dryRun: false,
    tools: ['secret_set', 'secret_remove'],
  },
  {
    id: 'git_push',
    description: 'Pushing commits to a remote repository (git push, git send-email).',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    // `pr_create` pushes the branch by itself, so it belongs to this action.
    tools: ['pr_create'],
    // Flags such as `-C repo` come before the subcommand, so the gap is not empty.
    commandPatterns: ['\\bgit\\b[^|;&\\n]*\\s+push\\b', '\\bgit\\b[^|;&\\n]*\\s+send-email\\b'],
  },
  {
    id: 'deploy_run',
    description:
      'Deploying, replacing or deleting a running application (app_deploy, pages_deploy, wrangler, docker push).',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 30 * MINUTE,
    fourEyes: false,
    dryRun: false,
    // `deploy_run` ships the console to Cloudflare; it is the same act as an
    // application deploy and needs the operator's consent too.
    tools: ['app_deploy', 'app_remove', 'pages_deploy', 'pages_delete', 'deploy_run'],
    commandPatterns: [
      '\\b(?:wrangler|vercel|netlify|flyctl|heroku)\\b[^|;&\\n]*\\b(?:deploy|publish|release|promote)\\b',
      '\\bdocker\\s+push\\b',
    ],
  },
  {
    id: 'home_delete',
    description:
      'Deleting data in the agent home: a memory note, skill, artifact, RAG document, prompt, goal or a snapshot rollback.',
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
    description: 'Run any shell command in the sandbox or in the workspace.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['sandbox_exec', 'sandbox_run', 'sandbox_vm_eval'],
  },
  {
    id: 'connector_write',
    description:
      'Changing state on the other side of the connector: an issue, entry, comment or message through the MCP bridge.',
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
    description: 'Writing to the database with db_execute: INSERT, UPDATE, DELETE, DROP - the row cannot be recovered.',
    weight: 'high',
    requiresConsent: true,
    consentTtlMs: 15 * MINUTE,
    fourEyes: false,
    dryRun: true,
    tools: ['db_execute'],
  },
  {
    id: 'trace_wipe',
    description: 'Trace and log erasure: sandbox reset and ephemeral memory wipe.',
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
      'Writing a note to shared memory. Reversible: it is removed by memory_delete, which has approval, so the write needs no approval - otherwise the first product promise fails on a fresh home.',
    weight: 'low',
    requiresConsent: false,
    consentTtlMs: 0,
    fourEyes: false,
    dryRun: false,
    tools: ['memory_set', 'memory_cross_pollinate', 'graph_link'],
  },
  {
    id: 'notify_send',
    description: 'Sending a message to people: Slack, Discord, Telegram, email, webhook.',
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
    description: 'Secret metadata read. The value never leaves the store, so approval is not required.',
    weight: 'low',
    requiresConsent: false,
    consentTtlMs: 0,
    fourEyes: false,
    dryRun: false,
    tools: ['secret_list'],
  },
]

const WEIGHT_ORDER: Record<IrreversibleWeight, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
}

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
