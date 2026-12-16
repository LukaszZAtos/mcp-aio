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
import { copyFile, cp, mkdir, readFile, rm, stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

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
function lazyToolRegistrationPlugin(): Plugin {
  return {
    name: 'lazy-tool-registration',
    setup(pluginBuild) {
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
          return { contents: source, loader: 'ts' }
        },
      )
    },
  }
}

const toolCatalogJson = await generateToolCatalogJson()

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

await build({
  ...shared,
  plugins: [lazyToolRegistrationPlugin()],
  define: {
    ...shared.define,
    __TOOL_CATALOG_JSON__: JSON.stringify(toolCatalogJson),
  },
  entryPoints: [join(consoleRoot, 'server.ts')],
  outfile: join(outDir, 'server.mjs'),
})

await build({
  ...shared,
  plugins: [lazyToolRegistrationPlugin()],
  define: {
    ...shared.define,
    __TOOL_CATALOG_JSON__: 'undefined',
  },
  entryPoints: [join(consoleRoot, 'agent-env-mcp-server', 'src', 'index.ts')],
  outfile: join(outDir, 'stdio.mjs'),
})

await mkdir(join(outDir, 'routing'), { recursive: true })
await copyFile(join(consoleRoot, 'agent-env-mcp-server', 'routing', 'prices.json'), join(outDir, 'routing', 'prices.json'))
await cp(join(consoleRoot, 'agent-env-mcp-server', 'golden', 'tasks'), join(outDir, 'golden', 'tasks'), { recursive: true })
await mkdir(join(outDir, 'docs', 'proof-agent-ux'), { recursive: true })
await copyFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.json'), join(outDir, 'docs', 'proof-agent-ux', 'eval.json'))

const files = ['server.mjs', 'server.mjs.map', 'stdio.mjs', 'stdio.mjs.map'] as const
const sizes: string[] = []
for (const file of files) {
  const info = await stat(join(outDir, file))
  sizes.push(`${file}=${(info.size / 1024).toFixed(1)}KiB`)
}
console.log(`build:server wrote ${relative(consoleRoot, outDir)}/ (${sizes.join(', ')})`)
