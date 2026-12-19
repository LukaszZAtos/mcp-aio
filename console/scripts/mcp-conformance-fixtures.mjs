// Local conformance fixture adapter (R264).
// Loaded only through NODE_OPTIONS=--import by scripts/mcp-conformance-audit.mts.
// It registers the fixture tools, resources and prompts that the official
// @modelcontextprotocol/conformance suite expects on a server under test.
// The tested server stays the real /mcp runtime; no audit result is faked.

import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { tsImport } from 'tsx/esm/api'

const ENABLED = process.env.AGENT_ENV_CONFORMANCE_FIXTURES === '1'

if (ENABLED) {
  const serverModule = await import('@modelcontextprotocol/server')
  const { z } = await import('zod')
  const {
    McpServer,
    ResourceTemplate,
    inputRequired,
    acceptedContent,
    inputResponse,
    createRequestStateCodec,
    MissingRequiredClientCapabilityError,
  } = serverModule
  const { TASK_POLL_INTERVAL_MS, createTaskResult } = await tsImport(
    '../agent-env-mcp-server/src/lib/tasks-extension.ts',
    import.meta.url,
  )
  const { TaskJobStore } = await tsImport(
    '../agent-env-mcp-server/src/store/task-jobs.ts',
    import.meta.url,
  )

  const sdk = (name) => new URLSearchParams(new URL(serverModule[name] ? 'x' : 'x')).get('x')

  const TEST_IMAGE_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  const TEST_AUDIO_BASE64 =
    'UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAAB9AAACABAAZGF0YQIAAAA='
  const STATIC_TEXT = 'This is the content of the static text resource.'
  const EMBEDDED_RESOURCE_TEXT = 'Embedded resource content for testing.'

  const JSON_SCHEMA_2020_12_INPUT_SCHEMA = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    $defs: {
      address: {
        $anchor: 'addressDef',
        type: 'object',
        properties: {
          street: { type: 'string' },
          city: { type: 'string' },
        },
      },
    },
    properties: {
      name: { type: 'string' },
      address: { $ref: '#/$defs/address' },
      contactMethod: { type: 'string', enum: ['phone', 'email'] },
      phone: { type: 'string' },
      email: { type: 'string' },
    },
    allOf: [{ anyOf: [{ required: ['phone'] }, { required: ['email'] }] }],
    if: {
      properties: { contactMethod: { const: 'phone' } },
      required: ['contactMethod'],
    },
    then: { required: ['phone'] },
    else: { required: ['email'] },
    additionalProperties: false,
  }

  const stateKey = (() => {
    const fromEnv = process.env.AGENT_ENV_MRTR_STATE_KEY?.trim()
    if (fromEnv && Buffer.byteLength(fromEnv, 'utf8') >= 32) return fromEnv
    const home = process.env.AGENT_ENV_HOME?.trim()
    if (home) {
      try {
        const hex = readFileSync(join(home, 'mrtr-state.key'), 'utf8').trim()
        if (/^[0-9a-f]{64,}$/i.test(hex)) return Buffer.from(hex, 'hex')
      } catch {
        // fall through to the generated key below
      }
    }
    return 'freebuff-conformance-fixture-mrtr-state-key-0123456789'
  })()

  const rawTtl = Number.parseInt(process.env.AGENT_ENV_MRTR_STATE_TTL_SECONDS ?? '', 10)
  const stateTtl = Number.isFinite(rawTtl) && rawTtl >= 1 ? Math.min(rawTtl, 3600) : 300

  const fixtureStateCodec = createRequestStateCodec({
    key: stateKey,
    ttlSeconds: stateTtl,
    bind: (ctx) => ctx.mcpReq.method,
  })

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const text = (value) => ({ content: [{ type: 'text', text: value }] })
  const acceptedText = (responses, key, field) => {
    const content = acceptedContent(responses, key)
    return content && typeof content[field] === 'string' ? content[field] : undefined
  }

  function applyFixtureOverrides(mcpServer) {
    const low = mcpServer.server
    const setRaw = (method, handler) => low._requestHandlers?.set?.(method, handler)
    setRaw('resources/subscribe', async (request) => {
      if (request.params?.uri === 'test://watched-resource') return {}
      throw new Error(`Resource ${request.params?.uri} is not subscribable`)
    })
    setRaw('resources/unsubscribe', async (request) => {
      if (request.params?.uri === 'test://watched-resource') return {}
      throw new Error(`Resource ${request.params?.uri} is not subscribable`)
    })
    const currentToolsCall = low._requestHandlers?.get?.('tools/call')
    if (currentToolsCall) {
      setRaw('tools/call', async (request, ctx) => {
        if (request.params?.name === 'test_missing_capability') {
          const envelope = ctx?.mcpReq?.envelope ?? {}
          const capabilities =
            envelope['io.modelcontextprotocol/clientCapabilities'] ??
            ctx?.mcpReq?._meta?.['io.modelcontextprotocol/clientCapabilities']
          const sampling = capabilities && typeof capabilities === 'object' ? capabilities.sampling : undefined
          if (!sampling) {
            throw new MissingRequiredClientCapabilityError({ requiredCapabilities: { sampling: {} } })
          }
        }
        return currentToolsCall(request, ctx)
      })
    }
    const currentToolsList = low._requestHandlers?.get?.('tools/list')
    if (currentToolsList) {
      setRaw('tools/list', async (request, ctx) => {
        const result = await currentToolsList(request, ctx)
        if (result && Array.isArray(result.tools)) {
          result.tools = result.tools.map((tool) =>
            tool.name === 'json_schema_2020_12_tool'
              ? { ...tool, inputSchema: JSON_SCHEMA_2020_12_INPUT_SCHEMA }
              : tool,
          )
        }
        return result
      })
    }
  }

  function installFixtures(mcpServer) {
    const low = mcpServer.server
    const registerTool = (name, config, handler) => McpServer.prototype.registerTool.call(mcpServer, name, config, handler)
    const registerPrompt = (name, config, handler) => McpServer.prototype.registerPrompt.call(mcpServer, name, config, handler)
    const registerResource = (name, target, metadata, handler) => {
      const { title, ...rest } = metadata
      if (typeof target === 'string') {
        mcpServer._createRegisteredResource(name, title, target, rest, undefined, handler)
      } else {
        mcpServer._createRegisteredResourceTemplate(name, title, target, rest, undefined, handler)
      }
    }

    // Keep the capability set that the runtime trims after build. The fixture
    // prompt exposes a completion surface, so completions are advertised again.
    const originalGetCapabilities = low.getCapabilities.bind(low)
    low.getCapabilities = () => ({ ...originalGetCapabilities(), completions: {} })

    // ── Tools ──────────────────────────────────────────────────────────────
    const simpleTextTools = {
      test_simple_text: 'This is a simple text response for testing.',
      test_reconnection: 'Reconnection test completed.',
    }
    for (const [name, textValue] of Object.entries(simpleTextTools)) {
      registerTool(
        name,
        { description: `Conformance fixture tool ${name}`, inputSchema: z.object({}) },
        async () => text(textValue),
      )
    }

    registerTool(
      'test_image_content',
      { description: 'Conformance fixture image content tool', inputSchema: z.object({}) },
      async () => ({
        content: [{ type: 'image', data: TEST_IMAGE_BASE64, mimeType: 'image/png' }],
      }),
    )

    registerTool(
      'test_audio_content',
      { description: 'Conformance fixture audio content tool', inputSchema: z.object({}) },
      async () => ({
        content: [{ type: 'audio', data: TEST_AUDIO_BASE64, mimeType: 'audio/wav' }],
      }),
    )

    registerTool(
      'test_embedded_resource',
      { description: 'Conformance fixture embedded resource tool', inputSchema: z.object({}) },
      async () => ({
        content: [
          {
            type: 'resource',
            resource: {
              uri: 'test://embedded-resource',
              mimeType: 'text/plain',
              text: EMBEDDED_RESOURCE_TEXT,
            },
          },
        ],
      }),
    )

    registerTool(
      'test_multiple_content_types',
      { description: 'Conformance fixture mixed content tool', inputSchema: z.object({}) },
      async () => ({
        content: [
          { type: 'text', text: 'Multiple content types test:' },
          { type: 'image', data: TEST_IMAGE_BASE64, mimeType: 'image/png' },
          {
            type: 'resource',
            resource: {
              uri: 'test://mixed-content-resource',
              mimeType: 'application/json',
              text: JSON.stringify({ test: 'data', value: 123 }),
            },
          },
        ],
      }),
    )

    registerTool(
      'test_tool_with_logging',
      { description: 'Conformance fixture logging tool', inputSchema: z.object({}) },
      async (_args, ctx) => {
        await ctx.mcpReq.log('debug', 'Tool execution started')
        await ctx.mcpReq.log('info', 'Tool execution in progress')
        await ctx.mcpReq.log('info', 'Tool execution completed')
        return text('Tool with logging completed')
      },
    )

    registerTool(
      'test_tool_with_progress',
      { description: 'Conformance fixture progress tool', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const progressToken = ctx.mcpReq._meta?.progressToken
        for (const progress of [0, 50, 100]) {
          if (progressToken !== undefined) {
            await ctx.mcpReq.notify({
              method: 'notifications/progress',
              params: {
                progressToken,
                progress,
                total: 100,
                message: `Progress: ${progress}%`,
              },
            })
          }
          await sleep(60)
        }
        return text('Tool with progress completed')
      },
    )

    registerTool(
      'test_error_handling',
      { description: 'Conformance fixture error tool', inputSchema: z.object({}) },
      async () => {
        throw new Error('This is a test error')
      },
    )

    registerTool(
      'test_sampling',
      {
        description: 'Conformance fixture sampling tool',
        inputSchema: z.object({ prompt: z.string().optional() }),
      },
      async ({ prompt }, ctx) => {
        const result = await ctx.mcpReq.requestSampling({
          messages: [
            {
              role: 'user',
              content: { type: 'text', text: prompt ?? 'Test prompt for sampling' },
            },
          ],
          maxTokens: 100,
        })
        const content = result?.content
        const responseText =
          content && typeof content === 'object' && content.type === 'text'
            ? content.text
            : JSON.stringify(content)
        return text(`LLM response: ${responseText}`)
      },
    )

    registerTool(
      'test_elicitation',
      {
        description: 'Conformance fixture elicitation tool',
        inputSchema: z.object({ message: z.string().optional() }),
      },
      async ({ message }, ctx) => {
        const result = await ctx.mcpReq.elicitInput({
          message: message ?? 'Please provide your information',
          requestedSchema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              age: { type: 'integer' },
              email: { type: 'string' },
            },
            required: ['name'],
          },
        })
        return text(`User response: action=${result.action}, content=${JSON.stringify(result.content ?? {})}`)
      },
    )

    registerTool(
      'test_elicitation_sep1034_defaults',
      { description: 'Conformance fixture elicitation defaults tool', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const result = await ctx.mcpReq.elicitInput({
          message: 'Please provide your information',
          requestedSchema: {
            type: 'object',
            properties: {
              name: { type: 'string', default: 'John Doe' },
              age: { type: 'integer', default: 30 },
              score: { type: 'number', default: 95.5 },
              status: {
                type: 'string',
                enum: ['active', 'inactive', 'pending'],
                default: 'active',
              },
              verified: { type: 'boolean', default: true },
            },
            required: ['name'],
          },
        })
        return text(`Elicitation completed: action=${result.action}, content=${JSON.stringify(result.content ?? {})}`)
      },
    )

    registerTool(
      'test_elicitation_sep1330_enums',
      { description: 'Conformance fixture elicitation enums tool', inputSchema: z.object({}) },
      async (_args, ctx) => {
        // Let the legacy standalone GET SSE stream open before the push request.
        await sleep(100)
        const result = await ctx.mcpReq.elicitInput({
          message: 'Please select options',
          requestedSchema: {
            type: 'object',
            properties: {
              untitledSingle: {
                type: 'string',
                description: 'Select one option',
                enum: ['option1', 'option2', 'option3'],
              },
              titledSingle: {
                type: 'string',
                description: 'Select one option with titles',
                oneOf: [
                  { const: 'value1', title: 'First Option' },
                  { const: 'value2', title: 'Second Option' },
                  { const: 'value3', title: 'Third Option' },
                ],
              },
              legacyEnum: {
                type: 'string',
                description: 'Select one option (legacy)',
                enum: ['opt1', 'opt2', 'opt3'],
                enumNames: ['Option One', 'Option Two', 'Option Three'],
              },
              untitledMulti: {
                type: 'array',
                description: 'Select multiple options',
                minItems: 1,
                maxItems: 3,
                items: { type: 'string', enum: ['option1', 'option2', 'option3'] },
              },
              titledMulti: {
                type: 'array',
                description: 'Select multiple options with titles',
                minItems: 1,
                maxItems: 3,
                items: {
                  anyOf: [
                    { const: 'value1', title: 'First Choice' },
                    { const: 'value2', title: 'Second Choice' },
                    { const: 'value3', title: 'Third Choice' },
                  ],
                },
              },
            },
            required: [],
          },
        })
        return text(`Elicitation completed: action=${result.action}, content=${JSON.stringify(result.content ?? {})}`)
      },
    )

    registerTool(
      'json_schema_2020_12_tool',
      {
        description: 'Conformance fixture JSON Schema 2020-12 tool',
        inputSchema: z.object({}),
      },
      async () => text('JSON Schema 2020-12 tool completed'),
    )

    // ── MRTR / SEP-2322 fixture tools ──────────────────────────────────────
    const elicitNameSchema = {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    }
    const elicitConfirmSchema = {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
    }

    registerTool(
      'test_input_required_result_elicitation',
      { description: 'MRTR basic elicitation fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const name = acceptedText(ctx.mcpReq.inputResponses, 'user_name', 'name')
        if (name === undefined) {
          return inputRequired({
            inputRequests: {
              user_name: inputRequired.elicit({
                message: 'What is your name?',
                requestedSchema: elicitNameSchema,
              }),
            },
          })
        }
        return text(`Hello, ${name}!`)
      },
    )

    registerTool(
      'test_input_required_result_sampling',
      { description: 'MRTR sampling fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const response = inputResponse(ctx.mcpReq.inputResponses, 'sample_request')
        if (response.kind === 'sampling') {
          const content = response.result?.content
          const value =
            content && typeof content === 'object' && content.type === 'text'
              ? content.text
              : 'no response'
          return text(`Sampling result: ${value}`)
        }
        return inputRequired({
          inputRequests: {
            sample_request: inputRequired.createMessage({
              messages: [
                {
                  role: 'user',
                  content: {
                    type: 'text',
                    text: 'What is the capital of France?',
                  },
                },
              ],
              maxTokens: 100,
            }),
          },
        })
      },
    )

    registerTool(
      'test_input_required_result_list_roots',
      { description: 'MRTR list roots fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const response = inputResponse(ctx.mcpReq.inputResponses, 'roots_request')
        if (response.kind === 'roots') {
          return text(`Roots: ${JSON.stringify(response.roots)}`)
        }
        return inputRequired({
          inputRequests: {
            roots_request: inputRequired.listRoots(),
          },
        })
      },
    )

    registerTool(
      'test_input_required_result_request_state',
      { description: 'MRTR requestState fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const state = ctx.mcpReq.requestState()
        const confirmed = inputResponse(ctx.mcpReq.inputResponses, 'confirm')
        if (
          state &&
          typeof state === 'object' &&
          state.fixtureTool === 'request_state' &&
          state.step === 1 &&
          confirmed.kind === 'elicit' &&
          confirmed.action === 'accept'
        ) {
          return text('state-ok: requestState validated')
        }
        const requestState = await fixtureStateCodec.mint(
          { fixtureTool: 'request_state', step: 1 },
          ctx,
        )
        return inputRequired({
          inputRequests: {
            confirm: inputRequired.elicit({
              message: 'Please confirm',
              requestedSchema: elicitConfirmSchema,
            }),
          },
          requestState,
        })
      },
    )

    registerTool(
      'test_input_required_result_multiple_inputs',
      { description: 'MRTR multiple inputs fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const state = ctx.mcpReq.requestState()
        const name = acceptedText(ctx.mcpReq.inputResponses, 'user_name', 'name')
        const sampling = inputResponse(ctx.mcpReq.inputResponses, 'greeting')
        const roots = inputResponse(ctx.mcpReq.inputResponses, 'client_roots')
        if (
          state &&
          typeof state === 'object' &&
          state.fixtureTool === 'multiple_inputs' &&
          name !== undefined &&
          sampling.kind === 'sampling' &&
          roots.kind === 'roots'
        ) {
          return text(
            `All inputs received for ${name}: roots=${roots.roots.length}, sampling=${JSON.stringify(sampling.result)}`,
          )
        }
        const requestState = await fixtureStateCodec.mint(
          { fixtureTool: 'multiple_inputs', step: 1 },
          ctx,
        )
        return inputRequired({
          inputRequests: {
            user_name: inputRequired.elicit({
              message: 'What is your name?',
              requestedSchema: elicitNameSchema,
            }),
            greeting: inputRequired.createMessage({
              messages: [
                {
                  role: 'user',
                  content: { type: 'text', text: 'Generate a greeting' },
                },
              ],
              maxTokens: 50,
            }),
            client_roots: inputRequired.listRoots(),
          },
          requestState,
        })
      },
    )

    registerTool(
      'test_input_required_result_multi_round',
      { description: 'MRTR multi-round fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const state = ctx.mcpReq.requestState()
        const step1 = acceptedText(ctx.mcpReq.inputResponses, 'step1', 'name')
        if (
          state &&
          typeof state === 'object' &&
          state.fixtureTool === 'multi_round' &&
          state.round === 1 &&
          step1 !== undefined
        ) {
          const requestState = await fixtureStateCodec.mint(
            { fixtureTool: 'multi_round', round: 2, name: step1 },
            ctx,
          )
          return inputRequired({
            inputRequests: {
              step2: inputRequired.elicit({
                message: 'Step 2: What is your favorite color?',
                requestedSchema: {
                  type: 'object',
                  properties: { color: { type: 'string' } },
                  required: ['color'],
                },
              }),
            },
            requestState,
          })
        }
        const step2 = acceptedText(ctx.mcpReq.inputResponses, 'step2', 'color')
        if (
          state &&
          typeof state === 'object' &&
          state.fixtureTool === 'multi_round' &&
          state.round === 2 &&
          step2 !== undefined
        ) {
          const name = typeof state.name === 'string' ? state.name : 'friend'
          return text(`Multi-round complete for ${name} who likes ${step2}`)
        }
        const requestState = await fixtureStateCodec.mint(
          { fixtureTool: 'multi_round', round: 1 },
          ctx,
        )
        return inputRequired({
          inputRequests: {
            step1: inputRequired.elicit({
              message: 'Step 1: What is your name?',
              requestedSchema: elicitNameSchema,
            }),
          },
          requestState,
        })
      },
    )

    registerTool(
      'test_input_required_result_tampered_state',
      { description: 'MRTR tampered state fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const state = ctx.mcpReq.requestState()
        const confirm = inputResponse(ctx.mcpReq.inputResponses, 'confirm')
        if (
          state &&
          typeof state === 'object' &&
          state.fixtureTool === 'tampered_state' &&
          confirm.kind === 'elicit' &&
          confirm.action === 'accept'
        ) {
          return text('state verified and accepted')
        }
        const requestState = await fixtureStateCodec.mint(
          { fixtureTool: 'tampered_state', step: 1 },
          ctx,
        )
        return inputRequired({
          inputRequests: {
            confirm: inputRequired.elicit({
              message: 'Please confirm',
              requestedSchema: elicitConfirmSchema,
            }),
          },
          requestState,
        })
      },
    )

    registerTool(
      'test_input_required_result_capabilities',
      { description: 'MRTR capabilities fixture', inputSchema: z.object({}) },
      async (_args, ctx) => {
        const envelope = ctx.mcpReq.envelope ?? {}
        const capabilities = envelope['io.modelcontextprotocol/clientCapabilities'] ?? {}
        const inputRequests = {}
        if (capabilities.sampling) {
          inputRequests.sample_request = inputRequired.createMessage({
            messages: [
              {
                role: 'user',
                content: { type: 'text', text: 'Generate a greeting' },
              },
            ],
            maxTokens: 50,
          })
        }
        if (capabilities.elicitation) {
          inputRequests.user_name = inputRequired.elicit({
            message: 'What is your name?',
            requestedSchema: elicitNameSchema,
          })
        }
        if (capabilities.roots) {
          inputRequests.roots_request = inputRequired.listRoots()
        }
        if (Object.keys(inputRequests).length === 0) {
          inputRequests.fallback = inputRequired.elicit({
            message: 'Provide a value',
            requestedSchema: elicitNameSchema,
          })
        }
        return inputRequired({ inputRequests })
      },
    )

    // ── Tasks extension fixtures (R278 / T71, SEP-2663) ───────────────────
    // Registered through the running server's registerTool wrapper so the
    // real runtime guard creates the task with the real TaskJobStore and the
    // real tasks extension serves tasks/get, tasks/update and tasks/cancel.
    registerTool(
      'greet',
      {
        description: 'Tasks fixture sync-only greeting tool',
        inputSchema: z.object({ name: z.string().optional() }),
      },
      async (args) => {
        return text(`Hello, ${args?.name ?? 'World'}!`)
      },
    )

    // Task fixture records go through the real product TaskJobStore on the
    // same <AGENT_ENV_HOME>/tasks directory, so the real tasks extension
    // (tasks/get, tasks/update, tasks/cancel) serves them unchanged.
    let fixtureTaskStorePromise = null
    const fixtureTaskStoreFor = async () => {
      if (!fixtureTaskStorePromise) {
        fixtureTaskStorePromise = (async () => {
          const store = new TaskJobStore(
            join(process.env.AGENT_ENV_HOME ?? join(tmpdir(), 'mcp-conformance-fixtures-home'), 'tasks'),
          )
          await store.init()
          return store
        })()
      }
      return fixtureTaskStorePromise
    }
    const clientHasTasks = (ctx) => {
      const envelope = ctx?.mcpReq?.envelope ?? {}
      const capabilities =
        envelope['io.modelcontextprotocol/clientCapabilities'] ??
        ctx?.mcpReq?._meta?.['io.modelcontextprotocol/clientCapabilities']
      if (!capabilities || typeof capabilities !== 'object') return false
      const extensions = capabilities.extensions
      if (!extensions || typeof extensions !== 'object') return false
      const entry = extensions['io.modelcontextprotocol/tasks']
      return entry !== undefined && entry !== null && typeof entry === 'object'
    }
    const runFixtureTask = async (tool, args, runner) => {
      const store = await fixtureTaskStoreFor()
      const record = await store.create({
        tool,
        args,
        ttlMs: 10 * 60_000,
        pollIntervalMs: TASK_POLL_INTERVAL_MS,
        profile: 'full',
        tokenId: null,
      })
      store.run(record.taskId, async (answers) => runner(answers), TASK_POLL_INTERVAL_MS)
      return createTaskResult(record)
    }

    // Registered through the running server's registerTool wrapper so the
    // product handler registry knows these fixture names (tasks/update can
    // dispatch them) without adding them to the 382-tool catalogue.
    const registerRuntimeTool = (name, config, handler) => {
      // The console caches registrations per profile and replays them on later
      // requests. Skip a fixture tool that the replay already added.
      if (mcpServer._registeredTools?.[name]) return undefined
      return mcpServer.registerTool(name, config, handler)
    }

    registerRuntimeTool(
      'slow_compute',
      {
        description: 'Tasks fixture task-supporting long computation tool',
        inputSchema: z.object({
          seconds: z.number().nonnegative().optional(),
          label: z.string().optional(),
        }),
      },
      async (args, ctx) => {
        const seconds = typeof args?.seconds === 'number' ? args.seconds : 0
        const label = typeof args?.label === 'string' ? args.label : 'slow_compute'
        const body = async () => {
          if (seconds > 0) await sleep(seconds * 1000)
          return text(`Computed ${label} after ${seconds}s.`)
        }
        if (!ctx || !clientHasTasks(ctx)) return body()
        return runFixtureTask('slow_compute', { seconds, label }, body)
      },
    )

    registerRuntimeTool(
      'failing_job',
      {
        description: 'Tasks fixture tool that returns a tool execution error',
        inputSchema: z.object({}),
      },
      async (_args, ctx) => {
        const body = async () => {
          await sleep(1000)
          return {
            isError: true,
            content: [{ type: 'text', text: 'failing_job failed as requested.' }],
          }
        }
        if (!ctx || !clientHasTasks(ctx)) return body()
        return runFixtureTask('failing_job', {}, body)
      },
    )

    registerRuntimeTool(
      'protocol_error_job',
      {
        description: 'Tasks fixture tool that fails with a protocol-level error',
        inputSchema: z.object({}),
      },
      async (_args, ctx) => {
        const body = async () => {
          await sleep(500)
          throw new Error('protocol_error_job failed with a protocol-level error')
        }
        if (!ctx || !clientHasTasks(ctx)) return body()
        return runFixtureTask('protocol_error_job', {}, body)
      },
    )

    const elicitConfirm = (message) =>
      inputRequired.elicit({
        message,
        requestedSchema: {
          type: 'object',
          properties: { confirm: { type: 'boolean' } },
          required: ['confirm'],
        },
      })

    registerRuntimeTool(
      'confirm_delete',
      {
        description: 'Tasks fixture tool that parks for a deletion confirmation',
        inputSchema: z.object({ filename: z.string().optional() }),
      },
      async (args, ctx) => {
        const filename = typeof args?.filename === 'string' ? args.filename : 'file.txt'
        const body = (answers) => {
          const confirm = answers && typeof answers === 'object' ? answers.confirm : undefined
          if (confirm && typeof confirm === 'object' && confirm.action === 'accept') {
            return text(`Deleted ${filename}.`)
          }
          return inputRequired({
            inputRequests: {
              confirm: elicitConfirm(`Delete ${filename}?`),
            },
          })
        }
        if (!ctx) return body(undefined)
        if (!clientHasTasks(ctx)) return body(ctx.mcpReq?.inputResponses)
        return runFixtureTask('confirm_delete', { filename }, async (answers) => body(answers))
      },
    )

    registerRuntimeTool(
      'multi_input',
      {
        description: 'Tasks fixture tool with two parallel input requests',
        inputSchema: z.object({}),
      },
      async (_args, ctx) => {
        const body = (answers) => {
          const answered = (key) => {
            const value = answers && typeof answers === 'object' ? answers[key] : undefined
            return value && typeof value === 'object' && value.action === 'accept'
          }
          if (answered('first') && answered('second')) {
            return text('Both inputs received.')
          }
          return inputRequired({
            inputRequests: {
              first: elicitConfirm('Confirm the first input?'),
              second: elicitConfirm('Confirm the second input?'),
            },
          })
        }
        if (!ctx) return body(undefined)
        if (!clientHasTasks(ctx)) return body(ctx.mcpReq?.inputResponses)
        return runFixtureTask('multi_input', {}, async (answers) => body(answers))
      },
    )

    // MRTR -> Tasks composition: round 1 asks for user_name synchronously;
    // round 2 escalates to a task in the real product TaskJobStore.
    registerTool(
      'test_tool_with_task',
      {
        description: 'Tasks fixture MRTR then CreateTaskResult composition tool',
        inputSchema: z.object({}),
      },
      async (_args, ctx) => {
        const name = acceptedText(ctx.mcpReq.inputResponses, 'user_name', 'name')
        if (name === undefined) {
          return inputRequired({
            inputRequests: {
              user_name: inputRequired.elicit({
                message: 'What is your name?',
                requestedSchema: {
                  type: 'object',
                  properties: { name: { type: 'string' } },
                  required: ['name'],
                },
              }),
            },
          })
        }
        return runFixtureTask('test_tool_with_task', { name }, async () =>
          text(`Task complete for ${name}`),
        )
      },
    )

    // Stateless diagnostic tools named by the official suite.
    for (const [name, description] of [
      ['test_missing_capability', 'Diagnostic capability validator tool'],
      ['test_streaming_elicitation', 'Diagnostic streaming elicitation tool'],
      ['test_logging_tool', 'Diagnostic logging validator tool'],
    ]) {
      registerTool(
        name,
        { description: `Conformance ${description}`, inputSchema: z.object({}) },
        async () => text(`${name} completed`),
      )
    }

    // ── Resources ──────────────────────────────────────────────────────────
    registerResource(
      'static-text',
      'test://static-text',
      { mimeType: 'text/plain', description: 'Static text fixture resource' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/plain', text: STATIC_TEXT }],
      }),
    )

    registerResource(
      'static-binary',
      'test://static-binary',
      { mimeType: 'image/png', description: 'Static binary fixture resource' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'image/png', blob: TEST_IMAGE_BASE64 }],
      }),
    )

    registerResource(
      'watched-resource',
      'test://watched-resource',
      { mimeType: 'text/plain', description: 'Watched fixture resource' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/plain', text: 'Watched resource content.' }],
      }),
    )

    registerResource(
      'template-data',
      new ResourceTemplate('test://template/{id}/data', { list: undefined }),
      { mimeType: 'application/json', description: 'Template fixture resource' },
      async (uri, variables) => {
        const id = String(Array.isArray(variables.id) ? variables.id[0] : variables.id)
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify({
                id,
                templateTest: true,
                data: `Data for ID: ${id}`,
              }),
            },
          ],
        }
      },
    )

    // ── Prompts ────────────────────────────────────────────────────────────
    registerPrompt(
      'test_simple_prompt',
      { description: 'Simple fixture prompt' },
      async () => ({
        messages: [
          {
            role: 'user',
            content: { type: 'text', text: 'This is a simple prompt for testing.' },
          },
        ],
      }),
    )

    registerPrompt(
      'test_prompt_with_arguments',
      {
        description: 'Fixture prompt with arguments',
        argsSchema: z.object({
          arg1: z.string(),
          arg2: z.string(),
        }),
      },
      async ({ arg1, arg2 }) => ({
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Prompt with arguments: arg1='${arg1}', arg2='${arg2}'`,
            },
          },
        ],
      }),
    )

    registerPrompt(
      'test_prompt_with_embedded_resource',
      {
        description: 'Fixture prompt with embedded resource',
        argsSchema: z.object({ resourceUri: z.string() }),
      },
      async ({ resourceUri }) => ({
        messages: [
          {
            role: 'user',
            content: {
              type: 'resource',
              resource: {
                uri: resourceUri,
                mimeType: 'text/plain',
                text: EMBEDDED_RESOURCE_TEXT,
              },
            },
          },
          {
            role: 'user',
            content: { type: 'text', text: 'Please read the embedded resource above.' },
          },
        ],
      }),
    )

    registerPrompt(
      'test_prompt_with_image',
      { description: 'Fixture prompt with image' },
      async () => ({
        messages: [
          {
            role: 'user',
            content: { type: 'text', text: 'Here is an image for testing:' },
          },
          {
            role: 'user',
            content: { type: 'image', data: TEST_IMAGE_BASE64, mimeType: 'image/png' },
          },
        ],
      }),
    )

    registerPrompt(
      'test_input_required_result_prompt',
      { description: 'MRTR prompt requiring elicitation input' },
      async (ctx) => {
        const context = acceptedText(ctx.mcpReq.inputResponses, 'user_context', 'context')
        if (context !== undefined) {
          return {
            messages: [
              {
                role: 'user',
                content: { type: 'text', text: `Prompt with context: ${context}` },
              },
            ],
          }
        }
        return inputRequired({
          inputRequests: {
            user_context: inputRequired.elicit({
              message: 'What context should the prompt use?',
              requestedSchema: {
                type: 'object',
                properties: { context: { type: 'string' } },
                required: ['context'],
              },
            }),
          },
        })
      },
    )

    if (low._capabilities && typeof low._capabilities === 'object') {
      low._capabilities.completions = {}
    }
  }

  const probe = new McpServer({ name: 'fixture-probe', version: '0.0.0' })
  const lowServer = probe.server
  const ServerPrototype = Object.getPrototypeOf(lowServer)
  const mcpServerByLow = new WeakMap()
  const installed = new WeakSet()

  const originalRegisterTool = McpServer.prototype.registerTool
  McpServer.prototype.registerTool = function patchedRegisterTool(...args) {
    mcpServerByLow.set(this.server, this)
    return originalRegisterTool.apply(this, args)
  }

  const originalSetRequestHandler = ServerPrototype.setRequestHandler
  ServerPrototype.setRequestHandler = function patchedSetRequestHandler(method, handler, ...rest) {
    const result = originalSetRequestHandler.call(this, method, handler, ...rest)
    if (method === 'resources/templates/list' && ENABLED && this._requestHandlers?.has?.('resources/subscribe')) {
      const mcpServer = mcpServerByLow.get(this)
      if (mcpServer && !installed.has(mcpServer)) {
        installed.add(mcpServer)
        const saved = new Map()
        for (const key of [
          'tools/list',
          'tools/call',
          'resources/list',
          'resources/templates/list',
          'resources/read',
          'prompts/list',
          'prompts/get',
        ]) {
          const existing = this._requestHandlers?.get?.(key)
          if (existing) saved.set(key, existing)
        }
        try {
          installFixtures(mcpServer)
        } finally {
          for (const [key, existing] of saved) {
            this._requestHandlers?.set?.(key, existing)
          }
        }
        applyFixtureOverrides(mcpServer)
      }
    }
    return result
  }
  void sdk
}
