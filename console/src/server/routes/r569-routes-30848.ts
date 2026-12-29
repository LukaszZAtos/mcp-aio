/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  AGENT_FEEDBACK_LINK: any
  localizeServerText: any
  resolveServerLang: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    AGENT_FEEDBACK_LINK,
    localizeServerText,
    resolveServerLang,
  } = deps

  app.all('/mcp/*', (_req, res) => {
    res.setHeader('Link', AGENT_FEEDBACK_LINK)
    res.setHeader('Cache-Control', 'no-store')
    res.sendStatus(404)
  })

  app.all('/api/*', (req, res) => {
    res.setHeader('Link', AGENT_FEEDBACK_LINK)
    res.status(404).json({ error: localizeServerText('Nieznany endpoint API.', resolveServerLang(req.query.lang, req.header('accept-language'))) })
  })
}
