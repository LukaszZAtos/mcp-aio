import express, { type RequestHandler } from 'express'
import { join } from 'node:path'

// Mount after current static files, before the SPA fallback. An open tab may
// still import a chunk named by the previous entry bundle after an update.
export function previousAssets(updateDir: string, previousSha: string | null): RequestHandler {
  const serve = previousSha && /^[a-f0-9]{40}$/.test(previousSha)
    ? express.static(join(updateDir, 'versions', previousSha, 'console', 'dist', 'assets'),
        { index: false, redirect: false, maxAge: 3600000 })
    : null
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    const missing = (err?: unknown) => {
      if (err) return next(err)
      res.set('Cache-Control', 'no-store').status(404).end()
    }
    if (!serve || !/^\/[\w-]+-[\w-]{8}\.(?:js|css)$/.test(req.path)) return missing()
    serve(req, res, missing)
  }
}
