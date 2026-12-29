/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  sendRedactedJson: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    sendRedactedJson,
  } = deps

  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error)
      return
    }
    const readStatus = (value: unknown): number | null => {
      if (!value || typeof value !== 'object') return null
      const candidates = ['status', 'statusCode'] as const
      for (const key of candidates) {
        const raw = (value as Record<string, unknown>)[key]
        if (typeof raw === 'number' && raw >= 400 && raw <= 599) return raw
      }
      return null
    }
    const status = readStatus(error) ?? (error instanceof URIError ? 400 : 500)
    const code =
      status === 413
        ? 'REQUEST_BODY_TOO_LARGE'
        : status === 431
          ? 'HEADERS_TOO_LARGE'
          : status === 408
            ? 'REQUEST_TIMEOUT'
            : status === 415
              ? 'UNSUPPORTED_MEDIA_TYPE'
              : status === 400
                ? error instanceof SyntaxError
                  ? 'INVALID_JSON'
                  : 'BAD_REQUEST'
                : 'INTERNAL_ERROR'
    const message =
      status === 413
        ? 'Ciało żądania jest za duże.'
        : status === 400
          ? error instanceof SyntaxError
            ? 'Nieprawidłowy JSON w żądaniu.'
            : 'Nieprawidłowe żądanie.'
          : status === 431
            ? 'Request headers are too large.'
            : status === 408
              ? 'Request timed out.'
              : status === 415
                ? 'Unsupported Media Type.'
                : 'Wewnętrzny błąd serwera.'
    sendRedactedJson(res, status, { error: message, code })
  })
}
