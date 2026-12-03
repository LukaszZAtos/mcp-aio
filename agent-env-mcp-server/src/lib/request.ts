import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * What a tool call knows about its client while it runs: the abort signal the
 * host sends on cancellation, and a way to report progress. It travels through
 * AsyncLocalStorage so a deep helper (a child process, a Docker build, an
 * upload loop) can observe it without threading a context argument through
 * every module.
 */
export interface RequestContext {
  /** Aborted when the client cancels the request or the connection closes. */
  signal?: AbortSignal
  /** True once the signal fired; long loops check this between steps. */
  cancelled: boolean
  /** Sends notifications/progress when the client supplied a progress token. */
  progress: (progress: number, total?: number, message?: string) => void
}

const storage = new AsyncLocalStorage<RequestContext>()

export function runWithRequestContext<T>(context: RequestContext, run: () => Promise<T>): Promise<T> {
  return storage.run(context, run)
}

export function requestContext(): RequestContext | undefined {
  return storage.getStore()
}

/** The abort signal of the tool call in progress, when there is one. */
export function requestSignal(): AbortSignal | undefined {
  return storage.getStore()?.signal
}

/** True when the client has cancelled the call being handled. */
export function requestCancelled(): boolean {
  return storage.getStore()?.cancelled === true
}

/** Reports progress for the tool call in progress; a no-op without a token. */
export function reportProgress(progress: number, total?: number, message?: string): void {
  storage.getStore()?.progress(progress, total, message)
}
