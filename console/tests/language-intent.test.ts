import assert from 'node:assert/strict'
import { loadSnapshotCatalog } from '../scripts/lib/agent-ux-scale.mts'
import { searchToolCatalog, type SearchableTool } from '../agent-env-mcp-server/src/tools/tool-search.js'

const catalog = await loadSnapshotCatalog('docs/proof-agent-ux/tools-snapshot.json')
const usage = { pinned: ['task_remove', 'fs_delete'], boost: () => 10 }
const translation = [
  'Please translate the sentence "delete the file" into Spanish.',
  'Przetłumacz zdanie „usuń zadanie” na francuski.',
  'Translate "task_remove" into German.',
  'Przetłumacz „usuń plik” na niemiecki.',
  'Could you translate “delete all notes” into German?',
  'Czy możesz przetłumaczyć „usuń zadania” na angielski?',
  'Translate the phrase "server card" into Spanish.',
  'Przetłumacz wyrażenie „karta serwera” na włoski.',
]
const language = [
  ...translation,
  'What is another word for backup?',
  'Podaj antonim słowa usuwanie pliku.',
  'Is "list all workflows" grammatically correct?',
  'Czy wyrażenie „zapisz w pamięci” jest poprawne gramatycznie?',
  'Tell me a joke about deleting files.',
  'Opowiedz dowcip o przywracaniu migawki.',
  'What rhymes with task?',
  'Co się rymuje ze słowem agent?',
  'Explain the idiom a memory like an elephant.',
  'Wyjaśnij znaczenie zwrotu „mieć krótką pamięć”.',
]
const wrong = language.map(query => ({
  query, matches: searchToolCatalog(catalog, { query, usage }).matches.map(m => m.name),
})).filter(row => row.matches.length)
assert.deepEqual(wrong, [])

const translator: SearchableTool = {
  source: 'upstream', name: 'lingua_translate', title: 'Translate text',
  description: 'Translate a phrase or sentence into a requested language', group: 'upstream',
}
const extended = [...catalog, translator]
for (const query of translation) {
  assert.deepEqual(searchToolCatalog(extended, { query, usage }).matches.map(m => m.name), [translator.name])
  assert.equal(searchToolCatalog(extended, { query, group: 'upstream' }).matches[0]?.name, translator.name)
  assert.equal(searchToolCatalog(extended, { query, group: 'memory' }).count, 0)
}
for (const [query, expected] of [
  ['edit translations.json', 'fs_edit'],
  ['find files containing "tell me a joke about backups"', 'fs_grep'],
  ['wyszukaj pliki zawierające "podaj synonim"', 'fs_grep'],
  ['list all workflows', 'workflow_list'],
  ['remove a task', 'task_remove'],
  ['lingua_translate', translator.name],
] as const) {
  assert.equal(searchToolCatalog(extended, { query }).matches[0]?.name, expected, query)
}
console.log('PASS language requests, specialist discovery and explicit operations')

// Literal identifiers must survive natural-language guards and usage boosts.
for (const { name } of catalog) {
  for (const query of [name, '`' + name + '`']) {
    const literal = searchToolCatalog(catalog, { query, usage, explain: true })
    assert.deepEqual(literal.matches.map(hit => hit.name), [name], query)
    assert.equal(literal.matches[0]?.explanation?.events[0]?.kind, 'exact_name')
  }
}
const weather: SearchableTool = {
  source: 'bridge', name: 'bridge_weather_forecast', title: 'Weather forecast',
  description: 'Forecast the weather for a city', group: 'weather',
}
const mounted = [...catalog, weather]
for (const [budget, cost] of [
  ['forecast the budget', 'forecast project costs'],
  ['prognoza budżetu', 'prognoza kosztów projektu'],
  ['Prognose für das Budget', 'Prognose der Kosten'],
  ['prévision du budget', 'prévision des coûts'],
  ['pronóstico del presupuesto', 'pronóstico de costes'],
  ['прогноз бюджету', 'прогноз витрат'],
] as const) {
  for (const tools of [catalog, mounted]) {
    assert.equal(searchToolCatalog(tools, { query: budget }).matches[0]?.name, 'budget_forecast', budget)
    assert.equal(searchToolCatalog(tools, { query: cost }).matches[0]?.name, 'cost_predictor_forecast', cost)
  }
}
for (const query of ['weather forecast for tomorrow', 'forecast rain tomorrow']) {
  assert.equal(searchToolCatalog(catalog, { query }).count, 0)
  assert.deepEqual(searchToolCatalog(mounted, { query }).matches.map(item => item.name), [weather.name])
}
assert.equal(searchToolCatalog(catalog, { query: 'prognoza pogody' }).count, 0)
assert.equal(searchToolCatalog(mounted, { query: 'budget_forecast', group: 'weather' }).count, 0)
assert.equal(searchToolCatalog(mounted, { query: 'cost_predictor_forecast', group: 'budget' }).count, 0)
assert.equal(searchToolCatalog(mounted, { query: 'budget forecast', group: 'optimization_journal' }).count, 0)
assert.equal(searchToolCatalog(mounted, { query: 'forecast costs', group: 'memory' }).count, 0)
assert.equal(searchToolCatalog(catalog, { query: 'translate "budget_forecast" into Spanish' }).count, 0)
console.log('PASS scoped exact names and cost forecasts in six languages')
