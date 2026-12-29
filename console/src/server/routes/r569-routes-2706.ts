/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  __lazy_5: any
  createRequestBodyParser: any
  createRequestGuard: any
  requestLimits: any
  requestLimitsHealthSummary: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    __lazy_5,
    createRequestBodyParser,
    createRequestGuard,
    requestLimits,
    requestLimitsHealthSummary,
    sendRedactedJson,
    stores,
  } = deps

  app.use((req, res, next) => {
    res.locals.requestStarted = performance.now()
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
    }
    next()
  })

  app.use(createRequestGuard(requestLimits))
  app.use(createRequestBodyParser(requestLimits))

  // --- Public Health & Auth Bootstrap Endpoints ---
  app.get('/api/health', async (_req, res) => {
    const inf = await stores.inference.list()
    sendRedactedJson(res, 200, {
      ok: true,
      name: stores.config.name,
      version: stores.config.version,
      geminiConfigured: ((await __lazy_5()).isGeminiConfigured)(),
      aiConfigured: inf.anyConfigured,
      defaultProviderId: inf.defaultProviderId,
      limits: requestLimitsHealthSummary(requestLimits),
    })
  })
}
