import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { mcpAppsAttachedMeta } from '../mcp-apps/spec.js'
import type { RagStore } from '../store/rag.js'

export interface RagToolOptions {
  /** R159 / multi-workspace: extra client roots from `roots/list`. */
  clientRoots?: () => string[]
}

export function registerRagTools(server: McpServer, rag: RagStore, options?: RagToolOptions): void {
  server.registerTool(
    'rag_collections',
    {
      title: 'List local RAG knowledge collections and indexed documents',
      description: 'Inspect all indexed RAG collections, document counts, and chunk counts in the local hybrid knowledge base.',
      inputSchema: z.object({}),
      _meta: mcpAppsAttachedMeta('rag_collections'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const res = await rag.listCollections()
        return okJson(res)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'rag_ingest_text',
    {
      title: 'Ingest a text or markdown document into the local RAG index',
      description: 'Split text into line-numbered overlapping chunks and index it for hybrid BM25 + trigram semantic retrieval.',
      inputSchema: z.object({
        title: z.string().min(1).max(180).describe('Document title or identifier'),
        content: z.string().min(1).max(500_000).describe('Raw text, markdown, or code content to index'),
        collection: z.string().max(48).optional().describe('Logical collection name (default: "default")'),
        source_path: z.string().max(300).optional().describe('Optional relative source path for citations'),
        tags: z.array(z.string().max(40)).max(12).optional().describe('Optional tags'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await rag.ingestText({
          title: args.title,
          content: args.content,
          collection: args.collection,
          sourcePath: args.source_path ?? null,
          tags: args.tags,
        })
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'rag_index_workspace',
    {
      title: 'Index workspace files into the local RAG knowledge base',
      description:
        'Recursively scan a folder inside the workspace (ignoring node_modules, .git, .env, keys, and binaries) and index files into a RAG collection with exact line-number citations.',
      inputSchema: z.object({
        path: z.string().max(300).default('.').describe('Relative folder or file path inside workspace'),
        collection: z.string().max(48).default('workspace').describe('Target collection name'),
        max_files: z.number().int().min(1).max(200).default(80).describe('Maximum files to index'),
        extensions: z.array(z.string().max(16)).max(20).optional().describe('Optional extension filter, e.g. [".ts", ".md"]'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await rag.indexWorkspace({
          path: args.path,
          collection: args.collection,
          maxFiles: args.max_files,
          extensions: args.extensions,
          extraRoots: options?.clientRoots?.(),
        })
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'rag_search',
    {
      title: 'Search the local RAG knowledge base',
      description: 'Run hybrid BM25 + character-trigram semantic search across indexed documents and code chunks, returning ranked excerpts with exact startLine–endLine citations.',
      inputSchema: z.object({
        query: z.string().min(1).max(1000).describe('Natural language question or code keywords'),
        collection: z.string().max(48).optional().describe('Optional collection filter'),
        limit: z.number().int().min(1).max(25).default(8).describe('Max hits to return'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await rag.search({
          query: args.query,
          collection: args.collection,
          limit: args.limit,
        })
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'rag_delete_document',
    {
      title: 'Delete a document from the local RAG index',
      description: 'Remove a previously indexed document and all its chunks by doc_id.',
      inputSchema: z.object({
        doc_id: z.string().min(1).max(80).describe('Document ID returned by rag_collections or rag_ingest_text'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const deleted = await rag.deleteDocument(args.doc_id)
        if (!deleted) return fail(`Document "${args.doc_id}" not found in RAG index.`)
        return okJson({ deleted: true, docId: args.doc_id })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )
}
