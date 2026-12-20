import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/?lang=en' })
const win = dom.window
const originals = new Map<string, PropertyDescriptor | undefined>()
function install(key: string, value: unknown) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'Node', 'CustomEvent']) {
  install(key, win[key])
}
install('IS_REACT_ACT_ENVIRONMENT', true)
const pending: Array<(response: Response) => void> = []
let revision = 'one'
install('fetch', async (input: string) => {
  const path = new URL(input, win.location.href).pathname
  // Deliberately ignore abort so late responses still reach the component.
  if (path === '/api/rag/search') return new Promise<Response>(resolve => pending.push(resolve))
  return Response.json({
    workflows: [], runs: [], skills: [], providers: [], groups: [], tools: [],
    collections: [{ name: 'docs', documentsCount: 1 }], totalChunks: 1,
    documents: [{ id: 'one', collection: 'docs', title: 'source', tags: [], updatedAt: revision }],
  })
})
const { createRoot } = await import('react-dom/client')
const { applyLang, loadLang } = await import('../src/lib/i18n.js')
await loadLang('en')
applyLang('en')
const { WorkflowsRagView } = await import('../src/views/WorkflowsRagView.js')
const container = document.getElementById('root')!
const root = createRoot(container)
const render = (refreshSignal: number) => act(async () => {
  root.render(createElement(WorkflowsRagView, { refreshSignal, onNavigate() {} }))
})
try {
  await render(0)
  const tab = [...container.querySelectorAll('button')].find(button => /RAG/.test(button.textContent ?? ''))!
  await act(async () => tab.click())
  const input = container.querySelector<HTMLInputElement>('input[type=search]')!
  const form = input.form!
  const edit = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new win.Event('input', { bubbles: true }))
  })
  const submit = () => act(async () => { form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })) })
  const reply = (index: number, excerpt: string) => act(async () => {
    pending[index]!(Response.json({ hits: [{ excerpt, docId: 'one', chunkIndex: 0, score: 1, title: 'source' }] }))
  })
  await edit('first')
  await submit()
  await edit('second')
  await submit()
  await reply(1, 'current evidence')
  await reply(0, 'obsolete evidence')
  assert.match(form.textContent!, /current evidence/)
  assert.doesNotMatch(form.textContent!, /obsolete evidence/)
  const collection = form.querySelector('select')!
  await act(async () => {
    collection.value = 'docs'
    collection.dispatchEvent(new win.Event('change', { bubbles: true }))
  })
  assert.doesNotMatch(form.textContent!, /current evidence/)
  await submit()
  await reply(2, 'selected evidence')
  await render(1)
  assert.match(form.textContent!, /selected evidence/)
  revision = 'two'
  await render(2)
  assert.doesNotMatch(form.textContent!, /selected evidence/)
  console.log('PASS RAG late response, collection change and document refresh')
} finally {
  await act(async () => root.unmount())
  win.close()
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
}
