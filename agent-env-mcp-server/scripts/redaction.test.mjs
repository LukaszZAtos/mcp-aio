import assert from 'node:assert/strict'
import test from 'node:test'
import { redactMessage, redactText, redactToolResult, setRedactionSecrets } from '../dist/lib/redact.js'

test('outbound messages and text blocks read the environment once and pick up rotations', () => {
  const original = process.env
  let scans = 0
  try {
    const values = { SAMPLE_API_KEY: 'synthetic-key-one' }
    process.env = new Proxy(values, {
      ownKeys(target) { scans++; return Reflect.ownKeys(target) },
    })
    const binary = new Uint8Array([0, 1, 2])
    const result = redactMessage({ content: [values.SAMPLE_API_KEY, { text: values.SAMPLE_API_KEY }, binary] })
    assert.deepEqual(result.content, ['[REDACTED]', { text: '[REDACTED]' }, binary])
    assert.equal(result.content[2], binary)
    assert.equal(scans, 1)
    values.SAMPLE_API_KEY = 'synthetic-key-two'
    const content = [values.SAMPLE_API_KEY, 'ordinary'].map(text => ({ type: 'text', text }))
    assert.deepEqual(redactToolResult({ content }).content.map(block => block.text), ['[REDACTED]', 'ordinary'])
    assert.equal(scans, 2)
  } finally {
    process.env = original
  }
})

test('longer and JSON-escaped values are masked before matching a shared prefix', () => {
  const original = process.env
  try {
    const secret = 'synthetic-key-"quoted"\nline'
    process.env = { SAMPLE_TOKEN: 'synthetic-key', SAMPLE_PASSWORD: secret }
    assert.equal(redactText(secret), '[REDACTED]')
    assert.equal(redactText(JSON.stringify(secret)), '"[REDACTED]"')
    assert.deepEqual(redactMessage([JSON.stringify({ text: secret })]), ['{"text":"[REDACTED]"}'])
  } finally {
    process.env = original
  }
})

test('stored and environment secrets use a single longest-first order', () => {
  const original = process.env
  try {
    process.env = { SAMPLE_PASSWORD: 'synthetic-prefix', SAMPLE_SECRET: 'second-prefix-and-more' }
    setRedactionSecrets([
      { name: 'long', value: 'synthetic-prefix-and-more' },
      { name: 'short', value: 'second-prefix' },
    ])
    assert.equal(redactText('synthetic-prefix-and-more / second-prefix-and-more'), '«redacted:long» / [REDACTED]')
  } finally {
    setRedactionSecrets([])
    process.env = original
  }
})
