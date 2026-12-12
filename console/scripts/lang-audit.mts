import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const base = 'http://127.0.0.1:3000'
const passcode = process.env.LANG_AUDIT_PASSCODE ?? 'c825-pass-2026'
const post = (path: string, body: unknown) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json())

// A fresh home needs the first claim; an initialised one needs the login.
let session = (await post('/api/auth/login', { credential: passcode })) as { sessionToken?: string }
if (!session.sessionToken) {
  session = (await post('/api/auth/claim', { passcode })) as { sessionToken?: string }
}
const login = session as { sessionToken: string }
if (!login.sessionToken) throw new Error('the audit could not open an operator session')

const minted = (await fetch(base + '/api/tokens', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${login.sessionToken}` },
  body: JSON.stringify({ label: `lang-check-${Date.now()}`, role: 'admin', mcpProfile: 'full' }),
}).then((r) => r.json())) as { token: string }

const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp?profile=full'), {
  requestInit: { headers: { authorization: `Bearer ${minted.token}` } },
})
const client = new Client({ name: 'lang-check', version: '1.0.0' })
await client.connect(transport)

const text = (res: any): string =>
  (res?.content ?? [])
    .map((c: any) => (c?.type === 'text' ? c.text : ''))
    .join('\n')

const call = async (name: string, args: Record<string, unknown>) => {
  try {
    const res = await client.callTool({ name, arguments: args })
    return { name, ok: !(res as any).isError, body: text(res) }
  } catch (error) {
    return { name, ok: false, body: `THREW ${(error as Error).message}` }
  }
}

const seeds: Array<[string, Record<string, unknown>]> = [
  ['cost_attribution_set_budget', { monthlyBudgetUsd: 500 }],
  ['cost_attribution_record', { agentId: 'agent-alpha', model: 'gpt-4.1', inputTokens: 1200, outputTokens: 800, toolName: 'fs_read' }],
  ['cost_attribution_record', { agentId: 'agent-beta', model: 'gpt-4.1-mini', inputTokens: 3000, outputTokens: 1500, toolName: 'test_run' }],
  ['memory_set', { key: 'lang-check:note', value: 'Seeded note for the report language check.', tags: ['lang-check'] }],
  ['trace_record', { tool: 'fs_read', status: 'ok', durationMs: 12, agent: 'agent-alpha' }],
  ['test_run', { runner: 'node', command: 'node -e "process.exit(0)"' }],
  ['agent_presence_heartbeat', { agentId: 'agent-alpha', status: 'online' }],
  ['agent_swarm_help_request', { agentId: 'agent-alpha', question: 'Which store owns the swarm report?', context: 'lang check' }],
  ['orchestrator_sync', { agentId: 'agent-alpha' }],
]

const reports: Array<[string, Record<string, unknown>]> = [
  ['dojo_export_session_report', { format: 'markdown' }],
  ['cost_attribution_report', {}],
  ['autonomous_swarm_analytics_report', {}],
  ['mcp_fleet_overview_report', {}],
  ['agent_efficiency_audit_report', {}],
  ['orchestrator_status', {}],
  ['agent_executive_summary', {}],
]

for (const [name, args] of seeds) {
  const r = await call(name, args)
  console.log(`SEED ${name} ok=${r.ok} bytes=${r.body.length}`)
}

const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
const WORDS = new Set(
  'oraz jest nie sie przez dla ktory ktora ktore tego tym przy jako musi tylko bedzie zostal moze aby jesli gdy lub albo takze juz beda byc sa zostaly wszystkie kazdy danych narzedzie narzedzia pamiec pamieci sesji kroki zadania zadanie raport blad bledy nalezy wywolaj zapisz sprawdz uzyj wynik wyniku liczba wersja zmian zmiany projektu agenta agentow wymagana wymagany znaleziono podaj wskaz zamknij pobierz zweryfikuj zapisuje wykonaj identyfikator schemat tresc pole wpisz ustaw zwraca zwroc lista opcje tryb wartosc wartosci blokada zgoda'.split(
    ' ',
  ),
)
let bad = 0
for (const [name, args] of reports) {
  const r = await call(name, args)
  const polish = r.body.match(new RegExp(POLISH.source, 'g'))?.slice(0, 5) ?? []
  const words = [...new Set((r.body.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => WORDS.has(w)))]
  const verdict = polish.length > 0 || words.length >= 2 ? 'POLISH' : 'ENGLISH'
  if (verdict === 'POLISH') bad += 1
  console.log(
    `REPORT ${name} ok=${r.ok} bytes=${r.body.length} ${verdict}${polish.length ? ' diacritics=' + polish.join('') : ''}${words.length >= 2 ? ' words=' + words.join(',') : ''}`,
  )
  if (r.body.length < 200) console.log(`  SHORT: ${r.body.slice(0, 300).replace(/\n/g, ' ')}`)
  else console.log(`  HEAD: ${r.body.slice(0, 200).replace(/\n/g, ' ')}`)
}
console.log(bad === 0 ? 'ALL REPORTS ENGLISH AND NON-TRIVIAL' : `POLISH REPORTS: ${bad}`)
await client.close()
