#!/usr/bin/env node
// Extracts the first failure line from a captured gate log, so CI names the
// failing check/test and its first error instead of hiding it behind a rerun.
import { readFileSync } from 'node:fs'

const [, , logPath, label = 'gate'] = process.argv
if (!logPath) {
  console.error('usage: first-failure.mjs <log-path> [label]')
  process.exit(2)
}

let text = ''
try {
  text = readFileSync(logPath, 'utf8')
} catch (error) {
  console.log(`${label}: could not read ${logPath}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(0)
}

const lines = text
  .split(/\r?\n/)
  .map((line) => line.replace(/\u001b\[[0-9;]*m/g, '').trim())
  .filter(Boolean)

const patterns = [
  /^FAIL threshold\b/i,
  /^FAIL\b/,
  /^not ok\b/i,
  /AssertionError\b/,
  /^Error:\s/,
  /TypeError\b/,
  /ReferenceError\b/,
  /^\S*Error:\s/,
  /failed\b.*\b(expected|got|received|actual|limit|timeout)/i,
  /^Width proof failed/i,
  /^Sign-in\b.*\bfailed\b/i,
]
let first = ''
let widthHeader = false
for (const line of lines) {
  if (widthHeader && line.startsWith('- ')) {
    first = line
    break
  }
  if (/^Width proof failed/i.test(line)) {
    widthHeader = true
    first = line
    continue
  }
  if (patterns.some((pattern) => pattern.test(line))) {
    first = line
    break
  }
}
if (!first) {
  const stack = lines.find((line) => /\bat\s+\S+\s+\(/.test(line))
  first = stack ?? lines.at(-1) ?? 'no output captured'
}
if (first.length > 500) first = `${first.slice(0, 500)}...`
console.log(`${label}: ${first}`)
