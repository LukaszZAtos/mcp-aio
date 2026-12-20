/** The original transfer sample is now a regression set. Report new probes separately. */
import assert from 'node:assert/strict'
import { recommendSkill, searchSkillsLocalVector } from '../agent-env-mcp-server/src/lib/skill-vectors.js'

const skills = [
  ['release-notes', 'Release notes', 'Summarize changes in the changelog for the next software version.'],
  ['cert-renewal', 'Certificate renewal', 'Renew expiring TLS certificates for a domain.'],
  ['mail-rules', 'Mail filtering', 'Organize incoming email by sender using inbox rules.'],
  ['image-size', 'Image compression', 'Reduce JPEG and PNG file sizes for the web.'],
  ['sheet-export', 'Spreadsheet export', 'Convert Excel worksheets to CSV files.'],
  ['audio-text', 'Meeting transcription', 'Transcribe a meeting recording to plain text.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))

const cases = [
  ['release-notes', 'Opisz zmiany w nowej wersji aplikacji', 'Draft the changelog for our upcoming release'],
  ['cert-renewal', 'Odnów certyfikat TLS dla domeny', 'Our TLS certificate expires tomorrow, replace it'],
  ['mail-rules', 'Sortuj wiadomości e-mail według nadawcy', 'Move incoming invoices to a separate inbox folder'],
  ['image-size', 'Zmniejsz rozmiar zdjęć JPEG', 'Compress these PNG assets for faster loading'],
  ['sheet-export', 'Zapisz arkusz Excel jako CSV', 'Save the first worksheet as comma separated values'],
  ['audio-text', 'Przepisz nagranie spotkania na tekst', 'Can you transcribe this audio from our meeting?'],
  [null, 'Podaj przepis na naleśniki', 'Find the nearest subway station'],
  [null, 'Zmień kolor przycisku na niebieski', 'Calculate the average monthly rent'],
] as const

const probes = [
  ['cert-renewal', 'Przedłuż ważność certyfikatu SSL', 'Renew the certificate for our staging site'],
  ['image-size', 'Skompresuj zdjęcia do galerii', 'Shrink the photos for the portfolio'],
  ['sheet-export', 'Wyeksportuj arkusze kalkulacyjne do CSV', 'Export a spreadsheet to CSV'],
  ['mail-rules', 'Utwórz filtry poczty przychodzącej', 'Filter email from the payroll sender'],
  ['audio-text', 'Spisz treść nagrania z konferencji', 'Prepare a transcript of the recording'],
  ['release-notes', 'Wypisz zmiany od ostatniego wydania', 'Summarize changes between software versions'],
  [null, 'Obróć zdjęcie w lewo', 'Rotate this image clockwise'],
  [null, 'Odczytaj datę wystawienia certyfikatu', 'Show the certificate issuer'],
  [null, 'Zmień format daty w arkuszu', 'Change the font in this spreadsheet'],
  [null, 'Przetłumacz wiadomość na francuski', 'Translate this email into Spanish'],
  [null, 'Zaplanuj spotkanie na wtorek', 'Schedule a meeting for next Tuesday'],
  [null, 'Zainstaluj starszą wersję', 'Install an older software version'],
] as const

for (const [sample, rows] of [['regression', cases], ['probes', probes]] as const) {
  for (const lang of ['pl', 'en'] as const) {
    const results = rows.map(([expected, pl, en]) => {
      const query = lang === 'pl' ? pl : en
      const first = searchSkillsLocalVector(skills, query, 3)[0]?.skill.slug ?? null
      const selected = recommendSkill(skills, query)?.skill.slug ?? null
      return { expected, first, selected }
    })
    const supported = results.filter(r => r.expected)
    console.log(JSON.stringify({
      sample, lang, supported: supported.length, unsupported: results.length - supported.length,
      top1: supported.filter(r => r.first === r.expected).length,
      correct: supported.filter(r => r.selected === r.expected).length,
      wrong: results.filter(r => r.selected && r.selected !== r.expected).length,
      misses: results.filter(r => r.selected !== r.expected),
    }))
    assert.equal(supported.filter(r => r.selected === r.expected).length, supported.length)
    assert(!results.some(r => !r.expected && r.selected))
  }
}

// Separate catalog and wording, evaluated after the routing changes.
const unseen = [
  ['site-trust', 'TLS lifecycle', 'Renew certificates on web servers.'],
  ['tiny-pics', 'Optimize photos', 'Compress photos and images to save bandwidth.'],
  ['csv-out', 'CSV conversion', 'Export worksheet data to CSV.'],
  ['meeting-scribe', 'Call notes', 'Generate a transcript from an audio recording.'],
  ['inbox-organizer', 'Mailbox organizer', 'Filter incoming email according to sender.'],
  ['whats-new', 'What changed', 'Write a changelog based on release commits.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: '' }))
const holdout = [
  ['site-trust', 'Odnów TLS dla sklepu', 'Handle renewal of our domain certificate'],
  ['tiny-pics', 'Zmniejsz objętość obrazów w sklepie', 'Compress the photos in this article'],
  ['csv-out', 'Zamień ten arkusz na plik CSV', 'Save the workbook as CSV'],
  ['meeting-scribe', 'Zrób transkrypcję nagrania z dyktafonu', 'Turn the recording into a transcript'],
  ['inbox-organizer', 'Posortuj pocztę od działu obsługi', 'Filter messages from one sender'],
  ['whats-new', 'Zredaguj opis najnowszego wydania', 'Create a changelog for the latest patch'],
  [null, 'Usuń certyfikat z magazynu', 'Remove the certificate'],
  [null, 'Popraw jasność obrazu', 'Adjust photo brightness'],
  [null, 'Dodaj formułę w arkuszu', 'Compute totals in a worksheet'],
  [null, 'Wytnij ciszę z nagrania', 'Remove the background noise in this recording'],
  [null, 'Napisz odpowiedź na ten mail', 'Reply to an email'],
  [null, 'Cofnij ostatnią wersję', 'Undo the latest release'],
] as const
const predictions = holdout.flatMap(([expected, pl, en]) =>
  [pl, en].map(query => ({ expected, selected: recommendSkill(unseen, query)?.skill.slug ?? null })))
const supported = predictions.filter(r => r.expected)
const correct = supported.filter(r => r.expected === r.selected).length
const wrong = predictions.filter(r => r.selected && r.selected !== r.expected).length
console.log(JSON.stringify({ sample: 'holdout', queries: predictions.length, supported: supported.length, correct, wrong }))
assert(correct >= 9)
assert.equal(wrong, 0)

// Closely related operations share the same engine, object and vocabulary.
const related = [
  ['snapshot-create', 'Database backup creation', 'Create a snapshot of a Postgres database.'],
  ['snapshot-restore', 'Database recovery', 'Restore a Postgres database from a backup.'],
  ['plan-inspect', 'Database query analysis', 'Inspect slow queries and indexes in Postgres.'],
  ['log-clean', 'Credential redaction', 'Mask passwords in service logs.'],
  ['log-archive', 'Log compression', 'Compress older service logs to save disk space.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))

const adjacent = [
  ['snapshot-create', 'Zrób kopię zapasową bazy Postgres.', 'Create a new Postgres backup.'],
  ['snapshot-restore', 'Przywróć bazę Postgres z kopii.', 'Restore Postgres from yesterday’s snapshot.'],
  ['plan-inspect', 'Sprawdź powolne zapytania Postgres.', 'Inspect the slow queries in Postgres.'],
  ['log-clean', 'Zamaskuj hasła w logach usługi.', 'Redact passwords from the service logs.'],
  ['log-archive', 'Skompresuj starsze logi usługi.', 'Compress the older service logs.'],
  [null, 'Przejrzyj bazę danych Postgres.', 'Look at our Postgres database.'],
  [null, 'Co z kopią zapasową?', 'What about the database backup?'],
  [null, 'Sprawdź logi usługi.', 'Review service logs.'],
  [null, 'Usuń starą kopię bazy.', 'Delete the old database backup.'],
  [null, 'Nie używaj snapshot-restore.', 'Do not use snapshot-restore.'],
  [null, 'Nie przywracaj bazy Postgres.', 'Never restore the Postgres database.'],
  [null, 'Utworzyć czy przywrócić kopię zapasową Postgres?', 'Create or restore a Postgres backup?'],
  [null, 'Zmień hasło do bazy.', 'Change my database password.'],
] as const
const decisions = adjacent.flatMap(([expected, pl, en]) =>
  [pl, en].map(query => ({ query, expected, selected: recommendSkill(related, query)?.skill.slug ?? null })))
const misses = decisions.filter(r => r.expected !== r.selected)
console.log(JSON.stringify({ sample: 'related', queries: decisions.length, misses }))
assert.deepEqual(misses, [])
for (const query of ['Create or restore a Postgres backup?', 'Utworzyć czy przywrócić kopię zapasową Postgres?']) {
  for (const skill of related.slice(0, 2)) assert.equal(recommendSkill([skill], query), null)
}
assert.equal(recommendSkill(related, 'Use snapshot-restore')?.skill.slug, 'snapshot-restore')
assert.equal(recommendSkill(related.slice(1, 2), 'Work on the Postgres database.'), null)

// Separate post-change sample. Keep misses visible, including abstentions.
const neighbors = [
  ['nightly-copy', 'Scheduled snapshots', 'Create backups for the production database every night.'],
  ['rollback-data', 'Restore data', 'Recover a database using archived snapshots.'],
  ['audit-copy', 'Backup verification', 'Check the checksum of each database backup.'],
  ['sanitize', 'Password masking', 'Redact credentials before sharing a debug log.'],
  ['zip-records', 'Archive service logs', 'Compress logs using gzip.'],
  ['unstable-build', 'Flaky test analysis', 'Investigate intermittent test failures in CI.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const newPrompts = [
  ['nightly-copy', 'Utwórz nocną kopię zapasową.', 'Make a nightly database backup.'],
  ['rollback-data', 'Odtwórz dane z kopii zapasowej.', 'Recover our database using a snapshot.'],
  ['audit-copy', 'Zweryfikuj sumę kontrolną kopii.', 'Check the backup checksum.'],
  ['sanitize', 'Ukryj token przed wysłaniem dziennika.', 'Mask credentials before sharing.'],
  ['zip-records', 'Skompresuj logi przez gzip.', 'Compress the debug logs with gzip.'],
  ['unstable-build', 'Zbadaj sporadyczne błędy testów.', 'Investigate flaky tests.'],
  [null, 'Podaj liczbę kopii.', 'List nightly snapshots.'],
  [null, 'Usuń dane debugowania.', 'Delete debug logs.'],
  [null, 'Pokaż historię CI.', 'Show CI history.'],
  [null, 'Potrzebuję pomocy z bazą danych.', 'Help with the database.'],
  [null, 'Zmień harmonogram testów.', 'Reschedule tests.'],
  [null, 'Nie uruchamiaj rollback-data.', 'Do not run rollback-data.'],
] as const
const attempts = newPrompts.flatMap(([expected, pl, en]) =>
  [pl, en].map(query => ({ query, expected, selected: recommendSkill(neighbors, query)?.skill.slug ?? null })))
const matched = attempts.filter(r => r.expected && r.expected === r.selected).length
const incorrect = attempts.filter(r => r.selected && r.expected !== r.selected).length
console.log(JSON.stringify({ sample: 'neighbors', queries: attempts.length, matched, incorrect,
  misses: attempts.filter(r => r.selected !== r.expected) }))
assert(matched >= 10)
assert.equal(incorrect, 0)
