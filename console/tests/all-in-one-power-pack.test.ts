import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { lookupLibraryDocs, parseDocsSpec, selectRelevantMarkdownSections } from '../agent-env-mcp-server/src/lib/docs-lookup.js'
import { discoverMcpRegistryServers } from '../agent-env-mcp-server/src/lib/registry-discover.js'
import { parseDdgHtmlResults, runWebSearch } from '../agent-env-mcp-server/src/lib/web-search.js'
import { AgentEfficiencyHubStore } from '../agent-env-mcp-server/src/store/agent-efficiency-hub.js'

const publicAddresses: Record<string, string> = {
  'search.example.com': '93.184.216.34',
  'api.search.brave.com': '104.16.24.34',
  'api.tavily.com': '104.16.24.35',
  'html.duckduckgo.com': '52.142.124.215',
  'registry.npmjs.org': '104.16.24.34',
  'pypi.org': '151.101.0.223',
  'crates.io': '151.101.1.223',
  'docs.example.dev': '93.184.216.35',
  'registry.modelcontextprotocol.io': '104.18.0.10',
}

const resolveHost = async (host: string) => {
  const addr = publicAddresses[host]
  if (!addr) throw new Error(`unmocked host: ${host}`)
  return [{ address: addr, family: 4 }]
}

async function main() {
  // 1. Web Search — SearXNG, Brave, Tavily, DuckDuckGo HTML, SSRF block
  {
    const prevSearx = process.env.AGENT_ENV_SEARXNG_URL
    const prevBrave = process.env.BRAVE_API_KEY
    const prevTavily = process.env.TAVILY_API_KEY
    try {
      process.env.AGENT_ENV_SEARXNG_URL = 'https://search.example.com'
      const searxRes = await runWebSearch(
        { query: 'mcp-aio', limit: 3 },
        {
          timeoutMs: 1500,
          userAgent: 'test/1.0',
          resolveHost,
          transport: async (url) => {
            assert.equal(url.hostname, 'search.example.com')
            assert.equal(url.searchParams.get('format'), 'json')
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  results: [{ title: 'MCP-AIO', url: 'https://your-server.example', content: 'All-in-one MCP hub' }],
                }),
              ),
            }
          },
        },
      )
      assert.equal(searxRes.ok, true)
      assert.equal(searxRes.provider, 'searxng')
      assert.equal(searxRes.results[0]?.title, 'MCP-AIO')
      delete process.env.AGENT_ENV_SEARXNG_URL

      process.env.BRAVE_API_KEY = 'brave_test_key'
      const braveRes = await runWebSearch(
        { query: 'zod schema', provider: 'brave', limit: 2 },
        {
          timeoutMs: 1500,
          userAgent: 'test/1.0',
          resolveHost,
          transport: async (url) => {
            assert.equal(url.hostname, 'api.search.brave.com')
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  web: { results: [{ title: 'Zod', url: 'https://zod.dev', description: 'TypeScript schema validation' }] },
                }),
              ),
            }
          },
        },
      )
      assert.equal(braveRes.ok, true)
      assert.equal(braveRes.provider, 'brave')
      assert.equal(braveRes.results[0]?.url, 'https://zod.dev')
      delete process.env.BRAVE_API_KEY

      process.env.TAVILY_API_KEY = 'tavily_test_key'
      const tavilyRes = await runWebSearch(
        { query: 'sqlite fts5', provider: 'tavily', limit: 2 },
        {
          timeoutMs: 1500,
          userAgent: 'test/1.0',
          resolveHost,
          transport: async (url, _addr, init) => {
            assert.equal(url.hostname, 'api.tavily.com')
            assert.equal(init.method, 'POST')
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  results: [{ title: 'SQLite FTS5', url: 'https://sqlite.org/fts5.html', content: 'Full-text search extension' }],
                }),
              ),
            }
          },
        },
      )
      assert.equal(tavilyRes.ok, true)
      assert.equal(tavilyRes.provider, 'tavily')
      delete process.env.TAVILY_API_KEY

      const ddgHtml = `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fmodelcontextprotocol.io">Model Context Protocol</a><div class="result__snippet">Open standard for connecting AI tools.</div>`
      const parsedDdg = parseDdgHtmlResults(ddgHtml, 5)
      assert.equal(parsedDdg.length, 1)
      assert.equal(parsedDdg[0]?.url, 'https://modelcontextprotocol.io')
      assert.match(parsedDdg[0]?.snippet ?? '', /Open standard/)

      // SSRF block on loopback SearXNG
      process.env.AGENT_ENV_SEARXNG_URL = 'http://127.0.0.1:8888'
      const blocked = await runWebSearch({ query: 'secret' }, { timeoutMs: 1000, userAgent: 'test/1.0' })
      assert.equal(blocked.ok, false)
      assert.match(blocked.note ?? '', /SSRF_BLOCKED/)
    } finally {
      if (prevSearx === undefined) delete process.env.AGENT_ENV_SEARXNG_URL
      else process.env.AGENT_ENV_SEARXNG_URL = prevSearx
      if (prevBrave === undefined) delete process.env.BRAVE_API_KEY
      else process.env.BRAVE_API_KEY = prevBrave
      if (prevTavily === undefined) delete process.env.TAVILY_API_KEY
      else process.env.TAVILY_API_KEY = prevTavily
    }
  }

  // 2. Live Docs Lookup — parseDocsSpec, npm + query section filter + cache, pypi, crates, url llms.txt
  {
    assert.deepEqual(parseDocsSpec('pypi/fastapi#routing'), { ecosystem: 'pypi', library: 'fastapi', query: 'routing' })
    assert.deepEqual(parseDocsSpec('crates/tokio'), { ecosystem: 'crates', library: 'tokio' })
    assert.equal(
      selectRelevantMarkdownSections('# Intro\nGeneral stuff\n\n## Routing\nFastAPI routing guide\n\n## Auth\nTokens', 'routing', 200).includes('FastAPI routing guide'),
      true,
    )

    const cache = new Map()
    let npmFetches = 0
    const npmRes = await lookupLibraryDocs(
      { library: 'zod', ecosystem: 'npm', query: 'objects' },
      {
        timeoutMs: 1500,
        userAgent: 'test/1.0',
        cache,
        resolveHost,
        transport: async (url) => {
          npmFetches += 1
          assert.equal(url.hostname, 'registry.npmjs.org')
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: Buffer.from(
              JSON.stringify({
                'dist-tags': { latest: '4.0.0' },
                homepage: 'https://zod.dev',
                readme: '# Zod\nSchema validation\n\n## Objects\nUse z.object({}) for structured objects.\n\n## Arrays\nUse z.array().',
              }),
            ),
          }
        },
      },
    )
    assert.equal(npmRes.ok, true)
    assert.equal(npmRes.cached, false)
    assert.match(npmRes.content, /z\.object/)

    const npmCached = await lookupLibraryDocs(
      { library: 'zod', ecosystem: 'npm' },
      { timeoutMs: 1500, userAgent: 'test/1.0', cache, resolveHost },
    )
    assert.equal(npmCached.cached, true)
    assert.equal(npmFetches, 1)

    const pypiRes = await lookupLibraryDocs(
      { library: 'fastapi', ecosystem: 'pypi' },
      {
        timeoutMs: 1500,
        userAgent: 'test/1.0',
        cache,
        resolveHost,
        transport: async () => ({
          status: 200,
          statusText: 'OK',
          headers: {},
          body: Buffer.from(JSON.stringify({ info: { version: '0.120.0', description: '# FastAPI\nModern API framework' } })),
        }),
      },
    )
    assert.equal(pypiRes.ok, true)
    assert.equal(pypiRes.version, '0.120.0')

    const cratesRes = await lookupLibraryDocs(
      { library: 'tokio', ecosystem: 'crates' },
      {
        timeoutMs: 1500,
        userAgent: 'test/1.0',
        cache,
        resolveHost,
        transport: async () => ({
          status: 200,
          statusText: 'OK',
          headers: {},
          body: Buffer.from(JSON.stringify({ crate: { max_stable_version: '1.45.0', description: 'Async runtime for Rust', documentation: 'https://docs.rs/tokio' } })),
        }),
      },
    )
    assert.equal(cratesRes.ok, true)
    assert.match(cratesRes.content, /Async runtime for Rust/)

    const llmsRes = await lookupLibraryDocs(
      { library: 'https://docs.example.dev/guide', ecosystem: 'url' },
      {
        timeoutMs: 1500,
        userAgent: 'test/1.0',
        cache,
        resolveHost,
        transport: async (url) => {
          const headers: Record<string, string> = url.pathname === '/llms.txt' ? { 'content-type': 'text/plain' } : {}
          if (url.pathname === '/llms.txt') {
            return { status: 200, statusText: 'OK', headers, body: Buffer.from('# Example Docs llms.txt\nFull API index') }
          }
          return { status: 404, statusText: 'Not Found', headers, body: Buffer.from('') }
        },
      },
    )
    assert.equal(llmsRes.ok, true)
    assert.match(llmsRes.sourceUrl ?? '', /\/llms\.txt$/)
  }

  // 3. Official MCP Registry discovery
  {
    const res = await discoverMcpRegistryServers(
      { query: 'postgres', limit: 5 },
      {
        timeoutMs: 1500,
        userAgent: 'test/1.0',
        resolveHost,
        transport: async (url) => {
          assert.equal(url.hostname, 'registry.modelcontextprotocol.io')
          assert.equal(url.pathname, '/v0.1/servers')
          assert.equal(url.searchParams.get('search'), 'postgres')
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: Buffer.from(
              JSON.stringify({
                servers: [
                  {
                    server: {
                      name: 'io.github.example/postgres-mcp',
                      description: 'Read-only PostgreSQL MCP server',
                      version: '1.0.0',
                      remotes: [{ type: 'streamable-http', url: 'https://pg.example.com/mcp' }],
                    },
                  },
                  {
                    server: {
                      name: 'io.github.example/sqlite-cli',
                      description: 'Local SQLite MCP server',
                      version: '0.5.0',
                      packages: [{ registryType: 'npm', identifier: '@example/sqlite-mcp', version: '0.5.0' }],
                    },
                  },
                ],
                metadata: { nextCursor: 'cur_2' },
              }),
            ),
          }
        },
      },
    )
    assert.equal(res.ok, true)
    assert.equal(res.count, 2)
    assert.equal(res.nextCursor, 'cur_2')
    assert.equal(res.servers[0]?.suggestedBridgeAddArgs?.transport, 'streamable-http')
    assert.equal(res.servers[1]?.suggestedBridgeAddArgs?.command, 'npx')
  }

  // 4. Multi-language symbol skeleton (Go, Rust, Java, C#, Ruby, PHP, Shell, SQL, Python)
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-multilang-'))
  try {
    const store = new AgentEfficiencyHubStore(dir)
    await store.init()
    const cfg = { ...baseConfig, home: dir, workspaceDir: dir }
    const samples: Array<[string, string, string]> = [
      ['service.py', 'class UserService:\n    pass\nasync def fetch_user(id: int):\n    return id\n', 'fetch_user'],
      ['main.go', 'type Server struct {}\nfunc HandleRequest(w int) {}\n', 'HandleRequest'],
      ['lib.rs', 'pub struct Engine {}\npub async fn execute_task() {}\n', 'execute_task'],
      ['App.java', 'public class UserController {\n    public String getUser(String id) { return id; }\n}\n', 'getUser'],
      ['Program.cs', 'public sealed class BillingService {\n    public Task RunAsync() { return null; }\n}\n', 'RunAsync'],
      ['worker.rb', 'class JobWorker\n  def perform(job)\n  end\nend\n', 'perform'],
      ['api.php', 'class OrderApi {\n  public function createOrder($id) {}\n}\n', 'createOrder'],
      ['deploy.sh', 'deploy_release() {\n  echo ok\n}\n', 'deploy_release'],
      ['schema.sql', 'CREATE TABLE IF NOT EXISTS agent_runs (id TEXT PRIMARY KEY);\n', 'agent_runs'],
    ]
    for (const [filename, content, expectedSymbol] of samples) {
      await writeFile(join(dir, filename), content, 'utf8')
      const res = await store.extractSymbolSkeleton(cfg, { path: filename })
      assert.ok(
        res.symbols.some((s) => s.name === expectedSymbol),
        `${filename} should extract symbol "${expectedSymbol}", got: ${res.symbols.map((s) => s.name).join(', ')}`,
      )
    }
    console.log('PASS all-in-one power pack tests (web_search, docs_lookup, mcp-registry, 11-lang skeleton)')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
