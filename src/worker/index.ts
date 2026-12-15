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

app.all('*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw)
  const path = new URL(c.req.url).pathname
  const headers = new Headers(res.headers)
  const type = headers.get('content-type') ?? ''

  if (path.startsWith('/assets/') || path.startsWith('/fonts/') || path.startsWith('/images/')) {
    /* Fingerprinted JS, fonts and images never change at the same URL. */
    headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  } else if (type.startsWith('text/html')) {
    /* Let the edge keep the page briefly so a run does not hit the origin on
       every request, while a deploy still shows up within a minute. */
    headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
  }

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
})

export default app
