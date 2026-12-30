import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

import { STRUCTURED_DATA } from './src/i18n/structured-data.generated'
import { injectBuildIdHtml, injectStructuredDataHtml } from './src/i18n/seo'

/*
  Writes the four JSON-LD scripts into <head> at build/dev time from the typed
  generated snapshot. The Worker replaces them with the requested language for
  `?lang=...` SSR; the browser updates the same scripts on a language switch.
*/
function structuredDataPlugin(): Plugin {
  return {
    name: 'mcp-aio-structured-data',
    transformIndexHtml(html) {
      return injectStructuredDataHtml(injectBuildIdHtml(html), STRUCTURED_DATA.en)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), structuredDataPlugin()],
  server: { port: 5364, strictPort: false },
  // R578: keep third-party modules in one static vendor chunk so Vite emits a
  // modulepreload link again after the Vite 8.4/Rolldown chunking change.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules\/(?:react|react-dom|scheduler|motion|motion-dom|motion-utils|framer-motion|lucide-react)\//,
            },
          ],
        },
      },
    },
  },
})
