import { ConsentStore } from '../../agent-env-mcp-server/src/store/consents.js'

const [file, prefix, countArg, startAtArg] = process.argv.slice(2)
const count = Number(countArg)
const wait = Number(startAtArg) - Date.now()
if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
const store = new ConsentStore(file)
for (let i = 0; i < count; i += 1) {
  await store.grant({ action: 'deploy', grantedBy: `${prefix}-${i}`, ttlMs: 60_000, note: `r205-${prefix}-${i}` })
}
