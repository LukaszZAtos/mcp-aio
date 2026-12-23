import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import {
  inspectExternalDbSchema,
  listExternalDbProfiles,
  parseExternalDbSpec,
  queryExternalDb,
} from '../lib/external-db.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'
import type { SqliteStore } from '../store/sqlite.js'

const sqlParamSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])

export interface SqliteToolOptions {
  config?: Config
  secrets?: SecretStore
  clientRoots?: () => string[]
}

export function registerSqliteTools(server: McpServer, sqlite: SqliteStore, options?: SqliteToolOptions): void {
  server.registerTool(
    'db_list',
    {
      title: 'List local SQLite databases',
      description: 'List all isolated local SQLite databases stored inside the agent environment with file size and table counts.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const [databases, externalProfiles] = await Promise.all([
          sqlite.listDatabases(),
          listExternalDbProfiles(options?.secrets),
        ])
        return okJson({ databases, externalProfiles })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'db_schema',
    {
      title: 'Inspect SQLite database schema',
      description: 'Return tables, views, columns, primary keys, row counts, and indexes for a local SQLite database.',
      inputSchema: z.object({
        database: z.string().min(1).max(60).default('default').describe('Database name (e.g. "default", "analytics")'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const external = parseExternalDbSpec(args.database)
        if (external && options?.config) {
          return okJson(await inspectExternalDbSchema(external, options.config, options.secrets, options.clientRoots))
        }
        return okJson(await sqlite.getSchema(args.database))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'db_query',
    {
      title: 'Run read-only parameterized SQLite query',
      description: 'Execute a single read-only SELECT / WITH / EXPLAIN query with positional "?" parameters against a local SQLite database.',
      inputSchema: z.object({
        database: z.string().min(1).max(60).default('default').describe('Database name'),
        sql: z.string().min(1).max(20_000).describe('Single read-only SQL query using "?" placeholders'),
        params: z.array(sqlParamSchema).max(100).optional().describe('Positional query parameters'),
        limit: z.number().int().min(1).max(1000).default(200).describe('Max rows to return'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const external = parseExternalDbSpec(args.database)
        if (external && options?.config) {
          return okJson(
            await queryExternalDb(external, args.sql, args.params, args.limit, options.config, options.secrets, options.clientRoots),
          )
        }
        return okJson(await sqlite.query(args.database, args.sql, args.params, args.limit))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'db_execute',
    {
      title: 'Execute parameterized SQLite write/DDL statement',
      description: 'Execute a single parameterized INSERT, UPDATE, DELETE, CREATE, ALTER, or DROP statement on a local SQLite database. Automatically creates the database file if missing. Protected by the Approval Gate.',
      inputSchema: z.object({
        database: z.string().min(1).max(60).default('default').describe('Database name'),
        sql: z.string().min(1).max(20_000).describe('Single write/DDL SQL statement using "?" placeholders'),
        params: z.array(sqlParamSchema).max(100).optional().describe('Positional statement parameters'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (parseExternalDbSpec(args.database)) {
          return fail(
            `Database "${args.database}" is strictly read-only. db_execute only supports isolated local SQLite databases.`,
          )
        }
        return okJson(await sqlite.execute(args.database, args.sql, args.params))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
