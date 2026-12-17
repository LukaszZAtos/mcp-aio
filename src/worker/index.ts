import { Hono } from 'hono'

import { handleAssetRequest, type WorkerEnv } from './app'

/*
  A minimal Worker in front of the static site: one health route for checks and
  the asset handler for everything else (see app.ts).
*/
const app = new Hono<{ Bindings: WorkerEnv }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

app.all('*', (c) => handleAssetRequest(c.req.raw, c.env))

export default app
