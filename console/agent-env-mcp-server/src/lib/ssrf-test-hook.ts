/**
 * R368: test-only SSRF local-target hook.
 *
 * Production code never enables this context. Only the test factory in
 * `federation/test-factory.ts` (imported by tests, not by the server entry
 * point or routes) enters it to reach loopback fake servers. There is no
 * production option or environment variable that maps to this context.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

const localTestContext = new AsyncLocalStorage<true>()

export function runWithSsrfLocalTest<T>(run: () => T): T {
  return localTestContext.run(true, run)
}

export function ssrfLocalTestActive(): boolean {
  return localTestContext.getStore() === true
}
