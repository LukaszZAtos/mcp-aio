import type { Express, NextFunction, Request, Response } from 'express'

type RouteHandler = (req: Request, res: Response, next: NextFunction) => unknown

const ROUTE_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'all', 'use'] as const

/**
 * R455: Express 4 does not observe promises returned by route handlers. A
 * rejection in an `async` handler therefore never reaches the JSON error
 * middleware: the client waits for a response that never arrives and Node
 * reports an unhandled rejection. Wrap every registered handler so a rejected
 * promise (or synchronous throw) is forwarded to `next(error)`.
 */
export function installAsyncRouteErrorForwarding(app: Express): void {
  for (const method of ROUTE_METHODS) {
    const original = app[method] as (...args: unknown[]) => unknown
    ;(app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      const wrapped = args.map((arg) => {
        if (typeof arg === 'function') return forwardAsyncErrors(arg as RouteHandler)
        if (Array.isArray(arg)) {
          return arg.map((item) => (typeof item === 'function' ? forwardAsyncErrors(item as RouteHandler) : item))
        }
        return arg
      })
      return original.apply(app, wrapped)
    }
  }
}

function forwardAsyncErrors(handler: RouteHandler): RouteHandler {
  // Express identifies error middleware by arity; leave four-argument handlers alone.
  if (handler.length === 4) return handler
  const wrapped = (req: Request, res: Response, next: NextFunction): unknown => {
    try {
      const result = handler(req, res, next)
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        void Promise.resolve(result).catch(next)
      }
      return result
    } catch (error) {
      next(error)
      return undefined
    }
  }
  Object.defineProperty(wrapped, 'length', { value: handler.length })
  // Preserve route-table introspection and transparent debugging views.
  Object.defineProperty(wrapped, 'toString', { value: () => Function.prototype.toString.call(handler) })
  return wrapped
}
