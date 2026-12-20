import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

// Fail only this fixture process, exactly at the atomic target rename.
const [, , dir, phase] = process.argv
const target = join(dir, Buffer.from('new').toString('base64url') + '.json')
const old = join(dir, Buffer.from('old').toString('base64url') + '.json')
const rename = fs.rename
fs.rename = async (from, to) => {
  if (phase === 'restore-before' && to === join(dir, '.memory-restore-ready')) process.exit(77)
  if (to === target && phase === 'before') process.exit(77)
  await rename(from, to)
  if (phase === 'restore-after' && to === target) process.exit(77)
  if ((to === target && phase === 'after') || (to === old && phase === 'linked')) process.exit(77)
}
const unlink = fs.unlink
fs.unlink = async path => {
  await unlink(path)
  if (phase === 'restore-cleanup' && path === old) process.exit(77)
}
syncBuiltinESMExports()
const { MemoryStore } = await import('../../agent-env-mcp-server/src/store/memory.js')
const store = new MemoryStore(dir)
if (phase.startsWith('restore-')) {
  const prior = await store.get('old')
  if (!prior) throw new Error('missing fixture')
  await store.replaceAll(['new', 'other'].map(key => ({ ...prior, key, value: 'restored-' + key })))
} else {
  await store.save('new', 'The office city is Milan.')
}
