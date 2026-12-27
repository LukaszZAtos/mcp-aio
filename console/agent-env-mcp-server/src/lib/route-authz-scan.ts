/**
 * R530: static scan for mutating console routes. It parses the route headers
 * (method, path, middleware before the handler) from console/server.ts so the
 * authz test can require requireOperatorRole on every new POST/PATCH/PUT/DELETE
 * route without a manual route list.
 */
import { isMutationRouteExempt, type MutatingMethod } from './route-authz-policy.js'

export interface MutatingRouteScan {
  file: string
  method: MutatingMethod
  path: string
  line: number
  header: string
  hasOperatorRole: boolean
  exempt: boolean
}

const ROUTE_START = /^\s*(?:app|router)\.(post|patch|put|delete)\(\s*['"`]([^'"`]+)['"`]/
const HANDLER_START = /\b(?:async\s+)?\((?:req|_req|request|_request|res|response)\b|\b(?:async\s+)?[A-Za-z_$][\w$]*\s*=>/

export function scanMutatingRoutes(source: string, file = 'server.ts'): MutatingRouteScan[] {
  const lines = source.split('\n')
  const routes: MutatingRouteScan[] = []
  let i = 0
  while (i < lines.length) {
    const match = ROUTE_START.exec(lines[i]!)
    if (!match) {
      i += 1
      continue
    }
    const start = i
    const path = match[2]!
    let j = i
    while (j < lines.length) {
      const line = lines[j]!
      const pathAt = line.indexOf(path)
      const rest = pathAt >= 0 ? line.slice(pathAt + path.length + 1) : line
      if (HANDLER_START.test(rest)) break
      j += 1
      if (j - start > 25) break
    }
    const header = lines.slice(start, j + 1).join('\n')
    const method = match[1]!.toUpperCase() as MutatingMethod
    routes.push({
      file,
      method,
      path,
      line: start + 1,
      header,
      hasOperatorRole: header.includes('requireOperatorRole'),
      exempt: isMutationRouteExempt(method, path),
    })
    i = j + 1
  }
  return routes
}

/** Replace Express params with a safe value so a dynamic test can call the route. */
export function concreteAuditPath(path: string): string {
  return path.replace(/:[A-Za-z0-9_]+/g, 'route-audit-id')
}
