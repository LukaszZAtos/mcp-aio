import type { SecretStore } from '../store/secrets.js'
import { redactMessageKeepingFreshToken } from './redact.js'

/**
 * The MCP transport is the one door every message leaves the server through:
 * tool results, resource reads, prompt text, the metadata in both listings and
 * protocol notifications all become one JSON-RPC message here. Filtering at the
 * door instead of in each handler means a channel added later cannot forget it,
 * and there is one place to keep the registry fresh rather than one per channel.
 */
interface OutboundTransport {
  send: (message: unknown, options?: unknown) => Promise<void>
}

export function installOutboundRedaction(transport: object, secrets?: SecretStore): void {
  const target = transport as unknown as OutboundTransport & { __agentEnvRedacted?: boolean }
  if (target.__agentEnvRedacted) return
  const original = target.send.bind(transport)
  target.send = async (message, options) => {
    // A secret another process stored since the last message has to be known
    // before this one is written: a console that booted before the write would
    // otherwise serve the value back inside a resource or a prompt.
    await secrets?.refreshRedactionIfChanged().catch(() => undefined)
    return original(redactMessageKeepingFreshToken(message), options)
  }
  target.__agentEnvRedacted = true
}
