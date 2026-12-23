// Run with Bun from this directory after reviewing console catalog changes.
import { MCP_SERVER_PRESETS } from '../../console/agent-env-mcp-server/src/lib/mcp-catalog.ts'
import { writeFileSync } from 'node:fs'

const items = MCP_SERVER_PRESETS.map(({id,category,transport,tags,requiredSecrets}) => ({
  id, category, transport, tags, requiresCredentials: requiredSecrets.some(entry => entry.required),
}))
writeFileSync(new URL('./presets.json', import.meta.url), JSON.stringify(items, null, 2) + '\n')
