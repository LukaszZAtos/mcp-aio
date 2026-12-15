import { acceptedContent, inputRequired, type ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  clientSupportsElicitation,
  isModernRequest,
  mrtrCodec,
  mrtrDigest,
  PROTOCOL_VERSION_META_KEY,
  CLIENT_CAPABILITIES_META_KEY,
} from '../irreversible/mrtr.js'
import { failCode } from './result.js'

/**
 * R3 form elicitation for one missing read parameter.
 *
 * When a modern client with the `elicitation` capability calls a read tool
 * without its single required parameter, the server asks for that value with
 * one form instead of returning a validation error. A client without the
 * capability keeps the existing INVALID_ARGUMENTS error with a hint.
 */
export interface ElicitSpec {
  field: string
  description: string
}

export const ELICITATION_FIELDS: Record<string, ElicitSpec> = {
  memory_get: { field: 'key', description: 'Memory note key to read, for example architecture/overview' },
  fs_read: { field: 'path', description: 'Workspace or sandbox relative file path to read' },
  goal_get: { field: 'goalId', description: 'Goal id to inspect, for example goal_...' },
  handover_read: { field: 'id', description: 'Handover id or session id to read' },
  skill_read: { field: 'name', description: 'Skill name or slug to read' },
  mcp_apps_diff: { field: 'path', description: 'Workspace-relative file path to diff against Git HEAD' },
}

const ELICIT_FIELD_TOKEN = (field: string) => field

function formSchema(spec: ElicitSpec): z.ZodObject<Record<string, z.ZodString>> {
  return z.object({
    [spec.field]: z.string().min(1).max(400).describe(spec.description),
  })
}

export interface MaybeElicitInput {
  tool: string
  args: Record<string, unknown>
  missingField: string
  ctx: ServerContext | undefined
  home: string
  profileId: string
  tokenId: string | null
}

export type ElicitOutcome =
  | { kind: 'response'; response: unknown }
  | { kind: 'resolved'; args: Record<string, unknown> }
  | { kind: 'fallback' }

export async function maybeElicitMissingField(input: MaybeElicitInput): Promise<ElicitOutcome> {
  const spec = ELICITATION_FIELDS[input.tool]
  if (!spec || input.missingField !== spec.field) return { kind: 'fallback' }
  if (!isModernRequest(input.ctx) || !clientSupportsElicitation(input.ctx)) return { kind: 'fallback' }
  if (input.args[spec.field] !== undefined) return { kind: 'fallback' }

  const responses = input.ctx?.mcpReq.inputResponses
  if (responses && Object.keys(responses).length > 0) {
    const accepted = acceptedContent(responses, ELICIT_FIELD_TOKEN(spec.field), formSchema(spec)) as
      | Record<string, unknown>
      | undefined
    const value = accepted?.[spec.field]
    if (typeof value === 'string' && value.trim().length > 0) {
      return { kind: 'resolved', args: { ...input.args, [spec.field]: value.trim() } }
    }
    const raw = responses[ELICIT_FIELD_TOKEN(spec.field)] as { action?: unknown } | undefined
    if (raw && (raw.action === 'decline' || raw.action === 'cancel')) {
      return {
        kind: 'response',
        response: failCode(
          'MRTR_DECLINED',
          `The operator ${raw.action === 'cancel' ? 'cancelled' : 'declined'} the request for "${spec.field}". Nothing was read.`,
          `Call ${input.tool} again with ${spec.field} when you have the value.`,
        ),
      }
    }
  }

  const ts = Date.now()
  const digest = mrtrDigest({
    tool: input.tool,
    args: input.args,
    profileId: input.profileId,
    tokenId: input.tokenId,
    ts,
  })
  const requestState = await mrtrCodec(input.home).mint(
    { v: 1, tool: input.tool, digest, profile: input.profileId, token: input.tokenId, ts },
    input.ctx,
  )
  const key = ELICIT_FIELD_TOKEN(spec.field)
  return {
    kind: 'response',
    response: inputRequired({
      inputRequests: {
        [key]: inputRequired.elicit({
          message: `${input.tool} needs "${spec.field}". ${spec.description}.`,
          requestedSchema: formSchema(spec),
        }),
      },
      requestState,
    }),
  }
}

export { PROTOCOL_VERSION_META_KEY, CLIENT_CAPABILITIES_META_KEY }
