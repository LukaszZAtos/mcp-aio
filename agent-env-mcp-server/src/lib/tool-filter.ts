import type { McpServer } from '@modelcontextprotocol/server'

interface PatchableServer {
  registerTool: (name: string, config: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

/**
 * Registers only the tools in `exposed`, before tracing wraps the server, so a
 * hidden tool costs neither tokens nor a trace event. `null` exposes everything.
 * A tool that is not registered is not callable at all: the client gets the
 * protocol's "unknown tool" error, which is the honest answer.
 */
export function installToolFilter(server: McpServer, exposed: Set<string> | null): { skipped: string[] } {
  const skipped: string[] = []
  if (exposed === null) return { skipped }
  const target = server as unknown as PatchableServer
  const original = target.registerTool.bind(server)
  target.registerTool = (name, config, handler) => {
    if (!exposed.has(name)) {
      skipped.push(name)
      return undefined
    }
    return original(name, config, handler)
  }
  return { skipped }
}
