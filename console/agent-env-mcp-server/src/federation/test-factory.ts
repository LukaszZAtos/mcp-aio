/**
 * R368: test-only federation factory.
 *
 * The production federation API (`probeUpstream`, `UpstreamStore`,
 * `validateUpstreamUrl`, `fetchGuarded`) has no `allowLocal` argument. Tests
 * that need a real local streamable-http socket use this separate module,
 * which enters the SSRF local-test context for one call. The server entry
 * point does not import this file, so production code has no path to it.
 */
import { runWithSsrfLocalTest } from '../lib/ssrf-test-hook.js'
import { fetchGuarded, type SsrfOptions } from '../lib/ssrf.js'
import { probeUpstream as probeUpstreamProduction, type ProbeOptions } from './probe.js'
import type { UpstreamRecord } from './store.js'
import type { CatalogUsage } from './budget.js'

export function withLocalTestTarget<T>(run: () => T): T {
  return runWithSsrfLocalTest(run)
}

export function probeUpstreamForTest(
  record: UpstreamRecord,
  usage: readonly CatalogUsage[] = [],
  options: ProbeOptions = {},
) {
  return runWithSsrfLocalTest(() => probeUpstreamProduction(record, usage, options))
}

export function fetchGuardedForTest(
  url: string,
  init: Parameters<typeof fetchGuarded>[1],
  options: SsrfOptions = {},
) {
  return runWithSsrfLocalTest(() => fetchGuarded(url, init, options))
}
