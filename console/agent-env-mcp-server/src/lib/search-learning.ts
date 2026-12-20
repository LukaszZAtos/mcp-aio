import { AsyncLocalStorage } from 'node:async_hooks'
import { redactText } from './redact.js'

// Only the checked query travels to the handler. Never retain the secret list
// in async context or approve a different query after validation/elicitation.
const approvedQuery = new AsyncLocalStorage<string | null>()

export function canLearnSearch(query: unknown, secrets: string[] | null): query is string {
  return secrets !== null && typeof query === 'string' && query.length <= 500 &&
    query.trim().length > 0 && redactText(query, secrets) === query
}

export function withCheckedSearch<T>(args: unknown, secrets: string[] | null, run: () => T): T {
  const query = (args as { query?: unknown } | null)?.query
  return approvedQuery.run(canLearnSearch(query, secrets) ? query : null, run)
}

export function isCheckedSearch(query: unknown): query is string {
  return typeof query === 'string' && approvedQuery.getStore() === query
}
