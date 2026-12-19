/**
 * From console/: node --import tsx scripts/skill-routing-eval.mts
 *
 * Offline regression test. Frozen, synthetic PL/EN requests share the same
 * English skill catalog. No model, network, production history or skill execution.
 * Browsing can return alternatives. Automatic routing should abstain when
 * a procedure is unavailable or the request does not select between candidates.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { recommendSkill, searchSkillsLocalVector } from '../agent-env-mcp-server/src/lib/skill-vectors.js'

// Keep related procedures together to test discrimination as well as recall.
const definitions = [
  ['query-plan', 'Postgres query performance', 'Diagnose slow SQL queries and missing indexes.', 'Read EXPLAIN ANALYZE. Compare estimated and actual rows before adding an index.'],
  ['restore-drill', 'Database backup recovery', 'Restore a Postgres backup to an isolated database.', 'Validate checksums and verify recovered table row counts.'],
  ['flaky-spec', 'Intermittent test failures', 'Reproduce flaky CI tests by controlling time and fixtures.', 'Repeat the failing test with a fixed seed and compare its logs.'],
  ['coverage-gap', 'Test coverage review', 'Identify untested branches and add regression tests.', 'Inspect branch coverage for changed lines and assert boundary conditions.'],
  ['contrast-check', 'Accessibility contrast review', 'Audit foreground and background colors in the browser.', 'Measure text contrast in dark mode against WCAG criteria.'],
  ['keyboard-path', 'Keyboard accessibility', 'Validate dialog focus order and keyboard navigation.', 'Tab through each component. Verify Escape returns focus to the trigger.'],
  ['incident-brief', 'Incident handover', 'Summarize service outages for the next on-call engineer.', 'List impact, timeline, mitigations and unresolved incident work.'],
  ['release-digest', 'Release notes', 'Draft a customer changelog from Git commits.', 'Group user-facing changes and omit internal refactoring.'],
  ['credential-sweep', 'Secret redaction', 'Remove exposed tokens and passwords from application logs.', 'Mask credential values and verify the sanitized log.'],
  ['role-matrix', 'Permission audit', 'Review workspace access by role and identify excessive permissions.', 'Compare assigned privileges with the approved access policy.'],
  ['cache-study', 'Cache performance', 'Analyze cache hit rates and tune expiration times.', 'Measure latency before and after changing TTL.'],
  ['replay-hook', 'Webhook delivery recovery', 'Retry failed webhook deliveries without duplicate events.', 'Inspect delivery status and check the idempotency key before replay.'],
] as const
const skills = definitions.map(([slug, name, description, instructions]) => ({ slug, name, description, instructions }))
type Slug = typeof definitions[number][0]
type Kind = 'supported' | 'ambiguous' | 'unsupported'
type Language = 'pl' | 'en'
type Prompt = { kind: Kind; lang: Language; query: string; expected: Slug | null }

const supported: [Slug, string, string][] = [
  ['query-plan', 'Wyjaśnij, czemu zapytanie SQL omija indeks.', 'Why does this SQL query ignore the index?'],
  ['query-plan', 'Przeanalizuj EXPLAIN ANALYZE dla powolnego raportu.', 'Interpret EXPLAIN ANALYZE for a slow report.'],
  ['restore-drill', 'Odtwórz bazę z kopii zapasowej w izolowanym środowisku.', 'Restore a database snapshot in isolation.'],
  ['restore-drill', 'Po przywróceniu kopii Postgres porównaj liczbę wierszy tabel.', 'Compare table counts after Postgres recovery.'],
  ['flaky-spec', 'Test w CI czasem nie przechodzi mimo braku zmian.', 'The same CI test fails intermittently without code changes.'],
  ['flaky-spec', 'Powtórz niestabilny test ze stałym ziarnem losowym.', 'Reproduce a flaky test using a fixed seed.'],
  ['coverage-gap', 'Pokaż gałęzie kodu bez pokrycia testami.', 'Find branches missing test coverage.'],
  ['coverage-gap', 'Dodaj testy regresji dla nieprzetestowanych przypadków brzegowych.', 'Add regression tests for untested boundary conditions.'],
  ['contrast-check', 'Zmierz kontrast tekstu w trybie nocnym.', 'Measure text contrast in dark mode.'],
  ['contrast-check', 'Czy kolory przycisku spełniają normy WCAG?', 'Do the button colors meet WCAG contrast rules?'],
  ['keyboard-path', 'Sprawdź nawigację klawiaturą w oknie dialogowym.', 'Check keyboard navigation inside the dialog.'],
  ['keyboard-path', 'Po Escape fokus powinien wrócić na przycisk.', 'Verify Escape restores focus to the trigger.'],
  ['incident-brief', 'Podsumuj incydent dla kolejnej zmiany dyżurnych.', 'Summarize the incident for the next shift.'],
  ['incident-brief', 'Przygotuj chronologię awarii oraz wpływ na klientów.', 'Prepare the outage timeline and customer impact.'],
  ['release-digest', 'Przygotuj opis wydania z commitów Git.', 'Generate notes for this release from Git commits.'],
  ['release-digest', 'Sporządź changelog dla klientów bez zmian wewnętrznych.', 'Write a customer changelog without internal changes.'],
  ['credential-sweep', 'Ukryj hasła i tokeny w logach aplikacji.', 'Mask passwords and tokens in application logs.'],
  ['credential-sweep', 'Zanonimizuj ujawnione sekrety w dzienniku.', 'Redact leaked secrets from the log.'],
  ['role-matrix', 'Porównaj uprawnienia ról z polityką dostępu.', 'Compare role permissions against access policy.'],
  ['role-matrix', 'Znajdź nadmiarowe uprawnienia w przestrzeni roboczej.', 'Identify excessive privileges in this workspace.'],
  ['cache-study', 'Zbadaj wpływ TTL na opóźnienia pamięci podręcznej.', 'Study the effect of TTL on cache latency.'],
  ['cache-study', 'Czemu spada odsetek trafień w cache?', 'Why is the cache hit rate falling?'],
  ['replay-hook', 'Ponów niedostarczony webhook bez duplikatów.', 'Retry a failed webhook without duplicates.'],
  ['replay-hook', 'Przed powtórzeniem dostawy sprawdź klucz idempotencji.', 'Check the idempotency key before replaying delivery.'],
]
const abstain: [Exclude<Kind, 'supported'>, string, string][] = [
  ['ambiguous', 'Potrzebuję pomocy z testami.', 'I need help with tests.'],
  ['ambiguous', 'Co sprawdzić w dostępności interfejsu?', 'Which accessibility check should I start with?'],
  ['ambiguous', 'Zajmij się bazą Postgres.', 'Work on the Postgres database.'],
  ['ambiguous', 'Czy użyć role-matrix czy credential-sweep?', 'Should I use role-matrix or credential-sweep?'],
  ['ambiguous', 'Wybierz między cache-study a query-plan.', 'Help me choose between cache-study and query-plan.'],
  ['ambiguous', 'Kontrast czy nawigacja klawiaturą?', 'Contrast or keyboard navigation?'],
  ['unsupported', 'Oblicz ratę kredytu mieszkaniowego.', 'Calculate the mortgage installment.'],
  ['unsupported', 'Przetłumacz menu na włoski.', 'Translate the menu into Italian.'],
  ['unsupported', 'Przytnij zdjęcie do kwadratu.', 'Crop this photo to a square.'],
  ['unsupported', 'Zamów taksówkę na lotnisko.', 'Book a taxi to the airport.'],
  ['unsupported', 'Zmień hasło do poczty.', 'Change my email password.'],
  ['unsupported', 'Narysuj wykres temperatury w maju.', 'Plot the temperature in May.'],
]

const prompts: Prompt[] = []
for (const [expected, pl, en] of supported) {
  prompts.push({ kind: 'supported', lang: 'pl', query: pl, expected }, { kind: 'supported', lang: 'en', query: en, expected })
}
for (const [kind, pl, en] of abstain) {
  prompts.push({ kind, lang: 'pl', query: pl, expected: null }, { kind, lang: 'en', query: en, expected: null })
}
assert.equal(new Set(prompts.map(p => p.query)).size, prompts.length)
assert.equal(new Set(skills.map(s => s.slug)).size, skills.length)
for (const skill of skills) assert(supported.some(([slug]) => slug === skill.slug))
const fingerprint = createHash('sha256').update(JSON.stringify({ skills, prompts })).digest('hex')

// Version the benchmark when changing inputs so scores cannot silently drift.
assert.equal(fingerprint, 'afb6c2db90fd9e2e083a4ff4c8fd17e7ef779e254d4d5cfcdf1cdf7482a675a1',
  'Skill routing fixtures changed. Record a new benchmark version before comparing results.')

const results = prompts.map(prompt => {
  const top = searchSkillsLocalVector(skills, prompt.query, 3).map(hit => hit.skill.slug)
  const selected = recommendSkill(skills, prompt.query)?.skill.slug ?? null
  assert(selected === null || selected === top[0])
  return { ...prompt, top, selected }
})

function summarize(rows: typeof results) {
  const tasks = rows.filter(r => r.expected !== null)
  const abstention = (kind: Exclude<Kind, 'supported'>) => {
    const cases = rows.filter(r => r.kind === kind)
    return { queries: cases.length, abstained: cases.filter(r => !r.selected).length, falseSelections: cases.filter(r => r.selected).length }
  }
  return {
    supported: {
      queries: tasks.length,
      top1: tasks.filter(r => r.top[0] === r.expected).length,
      top3: tasks.filter(r => r.expected && r.top.includes(r.expected)).length,
      correctSelections: tasks.filter(r => r.selected === r.expected).length,
      wrongSelections: tasks.filter(r => r.selected && r.selected !== r.expected).length,
      abstained: tasks.filter(r => !r.selected).length,
    },
    ambiguous: abstention('ambiguous'),
    unsupported: abstention('unsupported'),
  }
}

console.log(JSON.stringify({
  mode: 'regression', version: 1, fingerprint, catalogSize: skills.length, queries: prompts.length,
  overall: summarize(results),
  pl: summarize(results.filter(r => r.lang === 'pl')),
  en: summarize(results.filter(r => r.lang === 'en')),
  misses: results.filter(r => r.selected !== r.expected),
}, null, 2))

const scores = summarize(results)
assert(scores.supported.correctSelections >= 42)
assert.equal(scores.supported.wrongSelections, 0)
assert.equal(scores.unsupported.falseSelections, 0)
assert(scores.ambiguous.falseSelections <= 2)
for (const lang of ['pl', 'en']) {
  assert(summarize(results.filter(r => r.lang === lang)).supported.correctSelections >= 20, lang)
}
