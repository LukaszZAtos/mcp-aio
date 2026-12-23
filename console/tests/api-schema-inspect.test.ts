/**
 * Stage 13 tests: live GraphQL introspection (`graphql:`) and OpenAPI/Swagger
 * spec discovery (`openapi:`) dispatched through `research-feeds.ts`.
 *
 * Run from console/:
 *   npx tsx tests/api-schema-inspect.test.ts
 */
import assert from 'node:assert/strict'

import {
  inspectGraphqlSchema,
  inspectOpenApiSpec,
  type ApiSchemaOptions,
} from '../agent-env-mcp-server/src/lib/api-schema-inspect.js'
import { fetchWebIntel, isWebIntelTarget } from '../agent-env-mcp-server/src/lib/research-feeds.js'

type Responder = (url: URL, init: { method: string; body?: string }) => {
  status: number
  body: string
  contentType?: string
}

function mockOpts(responder: Responder): ApiSchemaOptions {
  return {
    timeoutMs: 5_000,
    userAgent: 'mcp-aio-test/1.0',
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url, _addr, init) => {
      const res = responder(url, { method: init.method, body: init.body })
      const headers: Record<string, string> = { 'content-type': res.contentType ?? 'application/json' }
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers,
        body: Buffer.from(res.body, 'utf8'),
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isWebIntelTarget('graphql:https://example.com/graphql'), true)
  assert.equal(isWebIntelTarget('openapi:https://example.com/openapi.json'), true)

  // 1. GraphQL introspection happy path
  const gqlBody = JSON.stringify({
    data: {
      __schema: {
        queryType: { name: 'Query' },
        mutationType: { name: 'Mutation' },
        subscriptionType: null,
        types: [
          { name: '__Schema', kind: 'OBJECT', fields: [] },
          { name: 'String', kind: 'SCALAR', fields: null },
          {
            name: 'Query',
            kind: 'OBJECT',
            fields: [
              {
                name: 'user',
                description: 'Fetch user by ID',
                args: [{ name: 'id', type: { kind: 'NON_NULL', ofType: { name: 'ID', kind: 'SCALAR' } } }],
                type: {
                  kind: 'NON_NULL',
                  ofType: { kind: 'LIST', ofType: { kind: 'NON_NULL', ofType: { name: 'User', kind: 'OBJECT' } } },
                },
              },
            ],
          },
          {
            name: 'Mutation',
            kind: 'OBJECT',
            fields: [{ name: 'createUser', args: [], type: { name: 'User', kind: 'OBJECT' } }],
          },
          {
            name: 'User',
            kind: 'OBJECT',
            description: 'Application user',
            fields: [{ name: 'id' }, { name: 'email' }],
          },
        ],
      },
    },
  })

  const gql = await inspectGraphqlSchema(
    'https://example.com/graphql',
    mockOpts((_u, init) => {
      assert.equal(init.method, 'POST')
      assert.match(init.body ?? '', /__schema/)
      return { status: 200, body: gqlBody }
    }),
  )
  assert.equal(gql.ok, true)
  if (gql.ok) {
    assert.equal(gql.queryType, 'Query')
    assert.equal(gql.queries[0]?.type, '[User!]!')
    assert.equal(gql.queries[0]?.args[0]?.type, 'ID!')
    assert.equal(gql.mutations[0]?.name, 'createUser')
    assert.deepEqual(gql.customTypes.map((t) => t.name), ['User'])
  }

  // 2. GraphQL introspection disabled error
  const gqlDisabled = await inspectGraphqlSchema(
    'https://example.com/graphql',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({ errors: [{ message: 'Introspection is disabled' }] }),
    })),
  )
  assert.equal(gqlDisabled.ok, false)
  if (!gqlDisabled.ok) assert.match(gqlDisabled.error, /Introspection is disabled/)

  // 3. OpenAPI 3.1 JSON
  const oaJson = await inspectOpenApiSpec(
    'https://example.com/openapi.json',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({
        openapi: '3.1.0',
        info: { title: 'Demo API', version: '1.2.3' },
        servers: [{ url: 'https://api.example.com' }],
        paths: {
          '/pets': {
            get: { operationId: 'listPets', summary: 'List pets', tags: ['pets'] },
            post: { operationId: 'createPet', summary: 'Create pet' },
          },
        },
      }),
    })),
  )
  assert.equal(oaJson.ok, true)
  if (oaJson.ok) {
    assert.equal(oaJson.specVersion, '3.1.0')
    assert.equal(oaJson.title, 'Demo API')
    assert.equal(oaJson.operationCount, 2)
    assert.deepEqual(oaJson.servers, ['https://api.example.com'])
    assert.equal(oaJson.operations[0]?.method, 'GET')
    assert.equal(oaJson.operations[0]?.operationId, 'listPets')
  }

  // 4. Swagger 2.0 JSON
  const sw2 = await inspectOpenApiSpec(
    'https://example.com/swagger.json',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({
        swagger: '2.0',
        info: { title: 'Legacy API', version: '0.9' },
        host: 'legacy.example.com',
        basePath: '/v1',
        schemes: ['https'],
        paths: { '/status': { get: { summary: 'Health check' } } },
      }),
    })),
  )
  assert.equal(sw2.ok, true)
  if (sw2.ok) {
    assert.equal(sw2.specVersion, '2.0')
    assert.deepEqual(sw2.servers, ['https://legacy.example.com/v1'])
    assert.equal(sw2.operationCount, 1)
  }

  // 5. OpenAPI YAML fallback
  const yamlSpec = `openapi: 3.0.3
info:
  title: YAML API
  version: "2.0.0"
servers:
  - url: https://yaml.example.com
paths:
  /items:
    get:
      operationId: getItems
      summary: Fetch items
    delete:
      operationId: deleteItems
`
  const oaYaml = await inspectOpenApiSpec(
    'https://example.com/openapi.yaml',
    mockOpts(() => ({ status: 200, contentType: 'application/yaml', body: yamlSpec })),
  )
  assert.equal(oaYaml.ok, true)
  if (oaYaml.ok) {
    assert.equal(oaYaml.specVersion, '3.0.3')
    assert.equal(oaYaml.title, 'YAML API')
    assert.equal(oaYaml.version, '2.0.0')
    assert.deepEqual(oaYaml.servers, ['https://yaml.example.com'])
    assert.equal(oaYaml.operationCount, 2)
    assert.equal(oaYaml.operations[1]?.method, 'DELETE')
  }

  // 6. Error handling & research-feeds dispatch
  const badUrl = await inspectOpenApiSpec('ftp://example.com/spec.json', mockOpts(() => ({ status: 200, body: '{}' })))
  assert.equal(badUrl.ok, false)

  const http404 = await inspectOpenApiSpec('https://example.com/missing.json', mockOpts(() => ({ status: 404, body: '{}' })))
  assert.equal(http404.ok, false)
  if (!http404.ok) assert.match(http404.error, /HTTP 404/)

  const viaIntel = await fetchWebIntel(
    'graphql:https://example.com/graphql',
    mockOpts(() => ({ status: 200, body: gqlBody })),
  )
  assert.equal(viaIntel.ok, true)
  assert.equal(viaIntel.mode, 'graphql_schema')

  const oaViaIntel = await fetchWebIntel(
    'openapi:https://example.com/openapi.yaml',
    mockOpts(() => ({ status: 200, contentType: 'application/yaml', body: yamlSpec })),
  )
  assert.equal(oaViaIntel.ok, true)
  assert.equal(oaViaIntel.mode, 'openapi_spec')

  console.log('PASS api-schema-inspect tests (GraphQL introspection, OpenAPI 3.1/Swagger 2.0/YAML, dispatch, error handling)')
}

await run()
