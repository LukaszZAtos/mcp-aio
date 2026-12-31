#!/usr/bin/env tsx
/**
 * Build the production server without tsx at runtime.
 *
 * esbuild (already a devDependency) bundles `server.ts` into
 * `dist-server/server.mjs` and the stdio CLI into `dist-server/stdio.mjs`.
 * Both bundles carry linked source maps whose sources point at the real
 * TypeScript files, so `node --enable-source-maps` prints original stacks.
 *
 * Files the server reads at runtime are copied next to the bundle:
 * - routing/prices.json (sample price list for model routing)
 * - golden/tasks/*.json (starter golden tasks)
 * - docs/proof-agent-ux/eval.json (agent UX evaluation report)
 *
 * Run from console/: `npm run build:server` (also part of `npm run build`).
 */
import { build, type Plugin } from 'esbuild'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

import { de } from '../src/lib/locales/de'
import { en } from '../src/lib/locales/en'
import { es } from '../src/lib/locales/es'
import { fr } from '../src/lib/locales/fr'
import { pl } from '../src/lib/locales/pl'
import { uk } from '../src/lib/locales/uk'

import { generateToolCatalogJson } from './generate-tool-catalog.mts'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mimeShim } from './mime-shim.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(consoleRoot, 'dist-server')
const packageJson = JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as { version: string }

/**
 * R13: makes every tool file's `server.registerTool('name', ...)` conditional
 * on the server's lazy filter. The full registration path leaves `__onlyTool`
 * unset and behaves as before; the lazy path evaluates only the config and
 * handler of the requested tool, not the other 374 schemas.
 */
function escapeNonAscii(source: string): string {
  // V8 keeps the whole ESM source string alive for stack traces. A non-Latin1
  // character (for example a Polish letter in a regex) forces that string into
  // two-byte form and doubles its heap cost. Escapes keep the same semantics
  // and keep the whole bundle one-byte.
  return source.replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

function iconvLiteShim(): string {
  return `const normalize = (encoding) => String(encoding || 'utf-8').trim().toLowerCase().replace(/_/g, '-')
const isSupported = (encoding) => /^utf-?(8|16le|16be)$/.test(normalize(encoding).replace(/-/g, ''))
const label = (encoding) => (normalize(encoding).replace(/-/g, '') === 'utf8' ? 'utf-8' : normalize(encoding))
export function encodingExists(encoding) { return isSupported(encoding) }
export function getDecoder(encoding) {
  if (!encoding) return null
  if (!isSupported(encoding)) {
    const error = new Error('Encoding not recognized: ' + String(encoding))
    error.code = 'ENCODING_NOT_SUPPORTED'
    throw error
  }
  const decoder = new TextDecoder(label(encoding))
  return {
    write(chunk) { return decoder.decode(chunk, { stream: true }) },
    end(chunk) { return chunk ? decoder.decode(chunk) : decoder.decode() },
  }
}
export function decode(buffer, encoding) {
  return new TextDecoder(label(encoding)).decode(buffer instanceof Uint8Array ? buffer : Buffer.from(buffer))
}
export default { encodingExists, getDecoder, decode }
`
}


// R567: force one module format for shared dependencies. The app imports zod
// and the MCP server root as ESM while a few transitive CJS files require the
// CJS builds; bundling both copies adds about 1 MB of eager JavaScript that
// Node must compile on every cold start. Map both sides to the ESM files.
function esmDepsPlugin(): Plugin {
  const nm = join(consoleRoot, 'node_modules')
  return {
    name: 'single-format-deps',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^zod$/ }, () => ({ path: join(nm, 'zod', 'index.js') }))
      pluginBuild.onResolve({ filter: /^zod\/v4$/ }, () => ({ path: join(nm, 'zod', 'v4', 'index.js') }))
      pluginBuild.onResolve({ filter: /^@modelcontextprotocol\/server$/ }, () => ({
        path: join(nm, '@modelcontextprotocol', 'server', 'dist', 'index.mjs'),
      }))
      pluginBuild.onResolve({ filter: /^@modelcontextprotocol\/server\/_shims$/ }, () => ({
        path: join(nm, '@modelcontextprotocol', 'server', 'dist', 'shimsNode.mjs'),
      }))
      pluginBuild.onResolve({ filter: /^@modelcontextprotocol\/core\/internal$/ }, () => ({
        path: join(nm, '@modelcontextprotocol', 'core', 'dist', 'internal.mjs'),
      }))
      // R568: the app never calls z.locales.*; keep only the English default so
      // the other 62 locale tables do not inflate the eager bundle.
      pluginBuild.onLoad({ filter: /zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, (args) => ({
        contents: `export { default as en } from "./en.js"`,
        loader: 'js',
        resolveDir: dirname(args.path),
      }))
    },
  }
}

function lazyToolRegistrationPlugin(options: { lazyToolModules?: boolean } = {}): Plugin {
  return {
    name: 'lazy-tool-registration',
    setup(pluginBuild) {
      // Load vocabulary as data. Compiling tens of thousands of string
      // literals leaves a second large constant table resident in V8.
      pluginBuild.onLoad({ filter: /gpt-tokenizer[\\/]esm[\\/]bpeRanks[\\/]r50k_base\.js$/ }, async args => {
        const { default: ranks } = await import(pathToFileURL(args.path).href)
        if (!Array.isArray(ranks) || ranks.length !== 50256) throw new Error('Unexpected r50k_base vocabulary')
        const packed = gzipSync(JSON.stringify(ranks), { level: 9 }).toString('base64')
        return {
          contents: `import { gunzipSync } from 'node:zlib'
            export default JSON.parse(gunzipSync(Buffer.from('${packed}', 'base64')).toString('utf8'))`,
          loader: 'js',
        }
      })
      if (options.lazyToolModules !== false) {
        pluginBuild.onResolve({ filter: /^\.\/tool-modules\.js$/ }, () => ({
          path: join(consoleRoot, 'agent-env-mcp-server/src/tool-modules.ts'), namespace: 'lazy-wrappers',
        }))
        // R349: keep tool modules out of the startup chunk. The source module
        // re-exports them synchronously; the production bundle gets wrappers
        // that require the separate tools.mjs chunk on first tool registration.
        pluginBuild.onLoad({ filter: /.*/, namespace: 'lazy-wrappers' }, async (args) => {
          const source = await readFile(args.path, 'utf8')
          const names = [...source.matchAll(/export\s*\{([^}]*)\}\s*from/g)]
            .flatMap((match) => match[1]!.split(',').map((part) => part.trim()).filter(Boolean))
            .map((part) => part.replace(/^type\s+/, '').split(/\s+as\s+/).pop()!)
            .filter((name) => name && name !== 'default')
          const wrappers = names
            .map((name) => `export function ${name}(...args) { return __loadToolModules().${name}(...args) }`)
            .join('\n')
          const contents = `let __toolModules\nfunction __loadToolModules() {\n  if (!__toolModules) {\n    const req = process.getBuiltinModule('node:module').createRequire(import.meta.url)\n    __toolModules = req('./tools.mjs')\n    if (process.env.AGENT_ENV_LAZY_DIAGNOSTICS === '1') process.stderr.write(\`[lazy-tools] modules loaded t=\${performance.now().toFixed(1)}ms\\n\`)\n  }\n  return __toolModules\n}\n${wrappers}\n`
          return { contents, loader: 'js' }
        })
      }
      pluginBuild.onResolve({ filter: /^iconv-lite$/ }, () => ({ path: 'iconv-lite-shim', namespace: 'iconv-shim' }))
      pluginBuild.onLoad({ filter: /.*/, namespace: 'iconv-shim' }, () => ({ contents: iconvLiteShim(), loader: 'js' }))
      pluginBuild.onResolve({ filter: /^(mime|mime-types)$/ }, () => ({ path: 'mime-shim', namespace: 'mime-shim' }))
      pluginBuild.onLoad({ filter: /.*/, namespace: 'mime-shim' }, () => ({ contents: mimeShim(), loader: 'js' }))
      pluginBuild.onLoad(
        { filter: /agent-env-mcp-server[\\/]src[\\/]tools[\\/].*\.ts$/ },
        async (args) => {
          let source = await readFile(args.path, 'utf8')
          if (source.includes('.registerTool(')) {
            const pattern = /server\.registerTool\(\s*(['"])([A-Za-z0-9_]+)\1/g
            const inserts: Array<{ pos: number; name: string }> = []
            for (const match of source.matchAll(pattern)) {
              if (match.index === undefined) continue
              inserts.push({ pos: match.index, name: match[2]! })
            }
            if (inserts.length === 0) {
              throw new Error(`lazy-tool-registration: no literal registerTool calls found in ${args.path}`)
            }
            for (const insert of inserts.sort((a, b) => b.pos - a.pos)) {
              source =
                source.slice(0, insert.pos) +
                `if (!(server as any).__onlyTool || (server as any).__onlyTool === ${JSON.stringify(insert.name)}) ` +
                source.slice(insert.pos)
            }
            // Keep V8 from compiling every large registration function on
            // the first single-tool request. Fall back to the per-call guards
            // when a module has multiple factories or computed tool names.
            const factories = [...source.matchAll(/export function (register\w+)\s*\(\s*server\s*:/g)]
            if (factories.length === 1 && source.split('server.registerTool(').length - 1 === inserts.length) {
              const name = factories[0]![1]!
              const names = JSON.stringify(inserts.map(insert => insert.name))
              source = source.replace(`export function ${name}`, `function __build_${name}`)
              source += `
export function ${name}(...args) {
  const only = args[0]?.__onlyTool
  if (only && !${names}.includes(only)) return
  return __build_${name}(...args)
}
`
            }
          }
          return { contents: escapeNonAscii(source), loader: 'ts' }
        },
      )
      pluginBuild.onLoad({ filter: /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/ }, async (args) => {
        if (args.path.includes('node_modules') || /agent-env-mcp-server[\\/]src[\\/]tools[\\/].*\.ts$/.test(args.path)) return null
        const source = await readFile(args.path, 'utf8')
        if (!/[^\x00-\x7f]/.test(source)) return null
        const ext = extname(args.path)
        const loader = ext === '.tsx' || ext === '.jsx' ? 'tsx' : ext === '.ts' || ext === '.mts' || ext === '.cts' ? 'ts' : 'js'
        return { contents: escapeNonAscii(source), loader }
      })
    },
  }
}

const toolCatalogJson = await generateToolCatalogJson()
const parsedToolCatalog = JSON.parse(toolCatalogJson) as {
  count: number
  digestModern: string
  digestLegacy: string
  healedSignature: string
  tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean }; [key: string]: unknown }>
}
// The two protocol versions usually expose identical JSON. Store only
// differences, preserving key order for clients that hash tools/list.
for (const tool of parsedToolCatalog.tools) {
  for (const field of ['input', 'output', 'icons']) {
    const legacy = field + 'Legacy'
    if (JSON.stringify(tool[legacy]) === JSON.stringify(tool[field + 'Modern'])) delete tool[legacy]
  }
}
const packedToolCatalog = gzipSync(Buffer.from(JSON.stringify(parsedToolCatalog), 'utf8'), { level: 9 }).toString('base64')
const toolCatalogMetaJson = JSON.stringify({
  count: parsedToolCatalog.count,
  digestModern: parsedToolCatalog.digestModern,
  digestLegacy: parsedToolCatalog.digestLegacy,
  healedSignature: parsedToolCatalog.healedSignature,
  names: parsedToolCatalog.tools.map((tool) => tool.name).join(','),
  readOnly: parsedToolCatalog.tools.map((tool) => (tool.annotations?.readOnlyHint === true ? '1' : '0')).join(''),
})

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

const shared = {
  absWorkingDir: consoleRoot,
  bundle: true,
  platform: 'node' as const,
  format: 'esm' as const,
  target: ['node22'],
  sourcemap: 'linked' as const,
  sourcesContent: false,
  minify: true,
  charset: 'ascii' as const,
  keepNames: false,
  legalComments: 'none' as const,
  // `vite` is imported only in the dev middleware branch (NODE_ENV !== production).
  // Production images do not install node_modules, so keep it external.
  external: ['vite'],
  // CommonJS dependencies call require() for Node built-ins; provide a real
  // require anchored at the bundle URL.
  banner: {
    js: "import { createRequire as __esbuildCreateRequire } from 'node:module'; import { fileURLToPath as __esbuildFileURLToPath } from 'node:url'; import { dirname as __esbuildDirname } from 'node:path'; const require = __esbuildCreateRequire(import.meta.url); const __filename = __esbuildFileURLToPath(import.meta.url); const __dirname = __esbuildDirname(__filename);",
  },
  define: {
    __BUILD_PRODUCT_VERSION__: JSON.stringify(packageJson.version),
  },
  logLevel: 'warning' as const,
}

const serverBuild = await build({
  ...shared,
  splitting: true,
  metafile: process.env.BUILD_METAFILE === '1',
  plugins: [lazyToolRegistrationPlugin(), esmDepsPlugin()],
  define: {
    ...shared.define,
    __TOOL_CATALOG_PACKED__: 'undefined',
    __TOOL_CATALOG_PACKED_FILE__: JSON.stringify('./tool-catalog-pack.b64'),
    __TOOL_CATALOG_META__: JSON.stringify(toolCatalogMetaJson),
  },
  // Build both HTTP entries together. Shared modules (SDK, Zod, request state)
  // must be singletons across the HTTP host and lazy tool handlers.
  entryPoints: {
    server: join(consoleRoot, 'server.ts'),
    tools: join(consoleRoot, 'agent-env-mcp-server/src/tool-modules.ts'),
  },
  outdir: outDir,
  outExtension: { '.js': '.mjs' },
})
if (process.env.BUILD_METAFILE === '1') {
  await writeFile('/tmp/meta-server.json', JSON.stringify(serverBuild.metafile))
}
// R567: ship the packed tools/list catalog as a data file beside the bundle.
await writeFile(join(outDir, 'tool-catalog-pack.b64'), packedToolCatalog, 'utf8')

// Stdio registers tools at startup and can remain a standalone entry.
await build({
  ...shared,
  plugins: [lazyToolRegistrationPlugin({ lazyToolModules: false })],
  define: {
    ...shared.define,
    __TOOL_CATALOG_JSON__: 'undefined',
    __TOOL_CATALOG_PACKED__: 'undefined',
    __TOOL_CATALOG_PACKED_FILE__: 'undefined',
    __TOOL_CATALOG_META__: 'undefined',
  },
  entryPoints: [join(consoleRoot, 'agent-env-mcp-server', 'src', 'index.ts')],
  outfile: join(outDir, 'stdio.mjs'),
})

await mkdir(join(outDir, 'locales'), { recursive: true })
const localeTables = { pl, en, de, es, uk, fr } as const
for (const [lang, table] of Object.entries(localeTables)) {
  await writeFile(join(outDir, 'locales', `${lang}.json.gz`), gzipSync(JSON.stringify(table), { level: 9 }))
}

await mkdir(join(outDir, 'routing'), { recursive: true })
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'routing', 'prices.json'), join(outDir, 'routing', 'prices.json'))
await copyFile(join(consoleRoot, 'src', 'server', 'error-sources.json'), join(outDir, 'error-sources.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib', 'product-i18n-data.json'), join(outDir, 'product-i18n-data.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib', 'user-language-catalog-data.json'), join(outDir, 'user-language-catalog-data.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib', 'tool-language-catalog.json'), join(outDir, 'tool-language-catalog.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib', 'playbooks-data.json'), join(outDir, 'playbooks-data.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'lib', 'seed-lang-data.json'), join(outDir, 'seed-lang-data.json'))
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'manual-body.md'), join(outDir, 'manual-body.md'))
await cp(join(consoleRoot, 'agent-env-mcp-server', 'golden', 'tasks'), join(outDir, 'golden', 'tasks'), { recursive: true })
await mkdir(join(outDir, 'docs', 'proof-agent-ux'), { recursive: true })
await copyFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.json'), join(outDir, 'docs', 'proof-agent-ux', 'eval.json'))
// R461: the health and cost view reads the same measured report the site ships.
if (existsSync(join(consoleRoot, '..', 'src', 'profile-token-cost.generated.json'))) {
  await copyFile(
    join(consoleRoot, '..', 'src', 'profile-token-cost.generated.json'),
    join(outDir, 'docs', 'profile-token-cost.generated.json'),
  )
}
// R582: the conformance score endpoint reads the pinned summary from docs/.
if (existsSync(join(consoleRoot, 'docs', 'mcp-conformance-summary.json'))) {
  await copyFile(
    join(consoleRoot, 'docs', 'mcp-conformance-summary.json'),
    join(outDir, 'docs', 'mcp-conformance-summary.json'),
  )
}

await rm(join(outDir, 'skills', 'mcp-aio'), { recursive: true, force: true })
await mkdir(join(outDir, 'skills'), { recursive: true })
await cp(join(consoleRoot, '..', '.agents', 'skills', 'mcp-aio'), join(outDir, 'skills', 'mcp-aio'), { recursive: true })

const files = ['server.mjs', 'server.mjs.map', 'stdio.mjs', 'stdio.mjs.map', 'tools.mjs', 'tools.mjs.map'] as const
const sizes: string[] = []
for (const file of files) {
  const info = await stat(join(outDir, file))
  sizes.push(`${file}=${(info.size / 1024).toFixed(1)}KiB`)
}
console.log(`build:server wrote ${relative(consoleRoot, outDir)}/ (${sizes.join(', ')})`)
