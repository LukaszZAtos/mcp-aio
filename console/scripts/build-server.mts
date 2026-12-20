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
import { fileURLToPath } from 'node:url'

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

function mimeShim(): string {
  return `const TYPES = {
  html: 'text/html', htm: 'text/html', js: 'application/javascript', mjs: 'application/javascript',
  css: 'text/css', json: 'application/json', map: 'application/json', txt: 'text/plain',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
  wasm: 'application/wasm', xml: 'application/xml', pdf: 'application/pdf', webmanifest: 'application/manifest+json',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', zip: 'application/zip'
}
export function lookup(path) {
  const clean = String(path || '').split('?')[0].split('#')[0]
  const dot = clean.lastIndexOf('.')
  if (dot < 0) return 'application/octet-stream'
  return TYPES[clean.slice(dot + 1).toLowerCase()] || 'application/octet-stream'
}
const charsetFor = (type) => { const value = String(type || ''); return value.startsWith('text/') || value === 'application/javascript' || value === 'application/json' || value === 'application/xml' ? 'UTF-8' : '' }
export const charsets = { lookup: charsetFor }
export const types = Object.keys(TYPES).reduce((acc, key) => { acc[TYPES[key]] = acc[TYPES[key]] ? acc[TYPES[key]] + ' ' + key : key; return acc }, {})
export const extensions = Object.keys(TYPES).reduce((acc, key) => { acc[key] = [TYPES[key]]; return acc }, {})
export const charset = charsetFor
export function contentType(str) {
  if (!str || typeof str !== 'string') return false
  const value = str.indexOf('/') === -1 ? lookup(str) : str
  if (!value) return false
  const set = charsetFor(value)
  return set ? value + '; charset=' + set : value
}
export function extension(type) { const key = Object.keys(TYPES).find((ext) => TYPES[ext] === String(type || '').toLowerCase()); return key || false }
export default { lookup, charsets, types, extensions, charset, contentType, extension }
`
}

function lazyToolRegistrationPlugin(options: { lazyToolModules?: boolean } = {}): Plugin {
  return {
    name: 'lazy-tool-registration',
    setup(pluginBuild) {
      if (options.lazyToolModules !== false) {
        // R349: keep tool modules out of the startup chunk. The source module
        // re-exports them synchronously; the production bundle gets wrappers
        // that require the separate tools.cjs chunk on first tool registration.
        pluginBuild.onLoad({ filter: /agent-env-mcp-server[\\/]src[\\/]tool-modules\.ts$/ }, async (args) => {
          const source = await readFile(args.path, 'utf8')
          const names = [...source.matchAll(/export\s*\{([^}]*)\}\s*from/g)]
            .flatMap((match) => match[1]!.split(',').map((part) => part.trim()).filter(Boolean))
            .map((part) => part.replace(/^type\s+/, '').split(/\s+as\s+/).pop()!)
            .filter((name) => name && name !== 'default')
          const wrappers = names
            .map((name) => `export function ${name}(...args) { return __loadToolModules().${name}(...args) }`)
            .join('\n')
          const contents = `let __toolModules\nfunction __loadToolModules() {\n  if (!__toolModules) {\n    const req = process.getBuiltinModule('node:module').createRequire(import.meta.url)\n    __toolModules = req('./tools.cjs')\n    if (process.env.AGENT_ENV_LAZY_DIAGNOSTICS === '1') process.stderr.write(\`[lazy-tools] modules loaded t=\${performance.now().toFixed(1)}ms\\n\`)\n  }\n  return __toolModules\n}\n${wrappers}\n`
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
  tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>
}
const packedToolCatalog = gzipSync(Buffer.from(toolCatalogJson, 'utf8'), { level: 9 }).toString('base64')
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
  keepNames: true,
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
  plugins: [lazyToolRegistrationPlugin()],
  define: {
    ...shared.define,
    __TOOL_CATALOG_PACKED__: JSON.stringify(packedToolCatalog),
    __TOOL_CATALOG_META__: JSON.stringify(toolCatalogMetaJson),
  },
  entryPoints: { server: join(consoleRoot, 'server.ts') },
  outdir: outDir,
  outExtension: { '.js': '.mjs' },
})
if (process.env.BUILD_METAFILE === '1') {
  await writeFile('/tmp/meta-server.json', JSON.stringify(serverBuild.metafile))
}

await build({
  ...shared,
  plugins: [lazyToolRegistrationPlugin()],
  define: {
    ...shared.define,
    __TOOL_CATALOG_JSON__: 'undefined',
    __TOOL_CATALOG_PACKED__: 'undefined',
    __TOOL_CATALOG_META__: 'undefined',
  },
  entryPoints: [join(consoleRoot, 'agent-env-mcp-server', 'src', 'index.ts')],
  outfile: join(outDir, 'stdio.mjs'),
})

await build({
  absWorkingDir: consoleRoot,
  bundle: true,
  splitting: false,
  platform: 'node' as const,
  format: 'cjs' as const,
  target: ['node22'],
  sourcemap: 'linked' as const,
  sourcesContent: false,
  minify: true,
  charset: 'ascii' as const,
  keepNames: true,
  legalComments: 'none' as const,
  external: ['vite'],
  banner: {
    js: "const __toolsImportMetaUrl = require('node:url').pathToFileURL(__filename).href;",
  },
  define: {
    __BUILD_PRODUCT_VERSION__: JSON.stringify(packageJson.version),
    'import.meta.url': '__toolsImportMetaUrl',
  },
  logLevel: 'warning' as const,
  plugins: [
    lazyToolRegistrationPlugin({ lazyToolModules: false }),
    {
      name: 'zod-global-shim',
      setup(pluginBuild) {
        // R349: every tool uses `import { z } from 'zod'`; reuse the startup
        // bundle's Zod instance instead of shipping and initialising a second copy.
        pluginBuild.onResolve({ filter: /^zod$/ }, () => ({ path: 'zod-global', namespace: 'zod-global' }))
        pluginBuild.onLoad({ filter: /.*/, namespace: 'zod-global' }, () => ({
          contents: 'const z = globalThis.__mcpAioZod; export { z }; export default z;',
          loader: 'js',
        }))
      },
    },
  ],
  entryPoints: [join(consoleRoot, 'agent-env-mcp-server', 'src', 'tool-modules.ts')],
  outfile: join(outDir, 'tools.cjs'),
})

await mkdir(join(outDir, 'locales'), { recursive: true })
const localeTables = { pl, en, de, es, uk, fr } as const
for (const [lang, table] of Object.entries(localeTables)) {
  await writeFile(join(outDir, 'locales', `${lang}.json.gz`), gzipSync(JSON.stringify(table), { level: 9 }))
}

await mkdir(join(outDir, 'routing'), { recursive: true })
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'routing', 'prices.json'), join(outDir, 'routing', 'prices.json'))
await cp(join(consoleRoot, 'agent-env-mcp-server', 'golden', 'tasks'), join(outDir, 'golden', 'tasks'), { recursive: true })
await mkdir(join(outDir, 'docs', 'proof-agent-ux'), { recursive: true })
await copyFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.json'), join(outDir, 'docs', 'proof-agent-ux', 'eval.json'))

const files = ['server.mjs', 'server.mjs.map', 'stdio.mjs', 'stdio.mjs.map', 'tools.cjs', 'tools.cjs.map'] as const
const sizes: string[] = []
for (const file of files) {
  const info = await stat(join(outDir, file))
  sizes.push(`${file}=${(info.size / 1024).toFixed(1)}KiB`)
}
console.log(`build:server wrote ${relative(consoleRoot, outDir)}/ (${sizes.join(', ')})`)
