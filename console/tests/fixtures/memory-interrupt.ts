import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

// Fail only this fixture process, exactly at the atomic target rename.
const [, , dir, phase] = process.argv
const target = join(dir, Buffer.from('new').toString('base64url') + '.json')
const old = join(dir, Buffer.from('old').toString('base64url') + '.json')
const rename = fs.rename
fs.rename = async (from, to) => {
  if (to === target && phase === 'before') process.exit(77)
  await rename(from, to)
  if ((to === target && phase === 'after') || (to === old && phase === 'linked')) process.exit(77)
}
syncBuiltinESMExports()
const { MemoryStore } = await import('../../agent-env-mcp-server/src/store/memory.js')
await new MemoryStore(dir).save('new', 'The office city is Milan.')
