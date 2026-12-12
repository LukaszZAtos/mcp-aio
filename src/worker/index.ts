import { Hono } from 'hono'

/*
  A minimal Worker in front of the static site: one health route for checks and
  the asset handler for everything else. Add API routes here when the page
  needs them.
*/
type Env = { ASSETS: Fetcher }

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
