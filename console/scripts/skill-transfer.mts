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
assert.equal(correct, supported.length)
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
assert.equal(matched, 12)
assert.equal(incorrect, 0)

// Separate transfer sample with unseen names. Freeze before comparing revisions.
const maintenance = [
  ['daily-vault', 'Database protection', 'Create a backup of the inventory database each morning.'],
  ['verify-vault', 'Archive validation', 'Verify the checksum of a stored backup.'],
  ['recover-vault', 'Data recovery', 'Restore the inventory database from a snapshot.'],
  ['pack-logs', 'Log storage', 'Compress application logs for storage.'],
  ['hide-keys', 'Log cleanup', 'Mask passwords and credentials in logs.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const requests = [
  ['daily-vault', 'Wykonaj kopię zapasową magazynu.', 'Make a fresh backup of inventory.'],
  ['daily-vault', 'Zrób kopię zapasową bazy rano.', 'Create the morning database snapshot.'],
  ['verify-vault', 'Sprawdź sumę kontrolną kopii zapasowej.', 'Check the backup checksum.'],
  ['verify-vault', 'Zweryfikuj sumy kontrolne kopii.', 'Verify checksums for stored snapshots.'],
  ['recover-vault', 'Przywróć bazę z kopii.', 'Recover inventory from the backup.'],
  ['pack-logs', 'Skompresuj logi aplikacji.', 'Compress the application logs.'],
  ['hide-keys', 'Ukryj hasła w logach.', 'Mask credentials in logs.'],
  [null, 'Podaj liczbę kopii zapasowych.', 'List inventory backups.'],
  [null, 'Usuń stare kopie.', 'Delete the old snapshot.'],
  [null, 'Wygeneruj sumę kontrolną obrazu.', 'Generate a checksum for an image.'],
  [null, 'Wyświetl sumy kontrolne kopii.', 'List the backup checksums.'],
  [null, 'Nie sprawdzaj sumy kontrolnej kopii.', 'Do not verify backup checksums.'],
  [null, 'Odtworzyć czy zrobić kopię zapasową?', 'Recover or create an inventory backup?'],
  [null, 'Nie wykonuj kopii zapasowej.', 'Never make a database backup.'],
] as const
const outcomes = requests.flatMap(([expected, pl, en]) =>
  [pl, en].map(query => ({ query, expected, selected: recommendSkill(maintenance, query)?.skill.slug ?? null })))
const hits = outcomes.filter(r => r.expected && r.expected === r.selected).length
const errors = outcomes.filter(r => r.selected && r.expected !== r.selected).length
console.log(JSON.stringify({ sample: 'maintenance', queries: outcomes.length, hits, errors,
  misses: outcomes.filter(r => r.selected !== r.expected) }))
assert.equal(hits, 14)
assert.equal(errors, 0)

// Measurement only. These procedures and prompts were created after tuning.
const archives = [
  ['preserve', 'Store snapshots', 'Create backups of financial documents.'],
  ['inspect', 'File integrity', 'Validate checksums of financial backup files.'],
  ['recover', 'Financial data recovery', 'Restore a backup of financial documents.'],
  ['conceal', 'Password redaction', 'Mask passwords in the event log.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const archiveQueries = [
  ['inspect', 'Zweryfikuj sumę kontrolną kopii faktur.', 'Verify the checksum of a financial backup.'],
  ['inspect', 'Sprawdź sumy kontrolne kopii dokumentów.', 'Validate checksums of these snapshots.'],
  ['preserve', 'Zrób kopię zapasową faktur.', 'Create a backup of our invoices.'],
  ['recover', 'Przywróć dokumenty z kopii.', 'Restore the backup of last month’s documents.'],
  ['conceal', 'Zamaskuj hasła w dzienniku.', 'Redact passwords from the log.'],
  [null, 'Podaj sumę kontrolną kopii.', 'Print the checksum of the financial backup.'],
  [null, 'Wyślij kopię faktury.', 'Email a copy of the financial documents.'],
  [null, 'Nie weryfikuj sumy kontrolnej kopii.', 'Do not verify the backup checksum.'],
  [null, 'Usuń stare faktury.', 'Purge old backups.'],
  [null, 'Zmień hasło.', 'Change my password.'],
] as const
const archiveResults = archiveQueries.flatMap(([expected, pl, en]) =>
  [pl, en].map(query => ({ query, expected, selected: recommendSkill(archives, query)?.skill.slug ?? null })))
console.log(JSON.stringify({ sample: 'archives', queries: archiveResults.length,
  hits: archiveResults.filter(r => r.expected && r.expected === r.selected).length,
  errors: archiveResults.filter(r => r.selected && r.expected !== r.selected).length,
  misses: archiveResults.filter(r => r.selected !== r.expected) }))

// Direction matters when opposite operations share the same file types.
const office = [
  ['rows-out', 'Spreadsheet export', 'Convert Excel worksheets to CSV.'],
  ['rows-in', 'Spreadsheet import', 'Import CSV files into Excel workbooks.'],
  ['mailbox-policy', 'Inbox rules', 'Filter incoming email by sender.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const officePrompts = [
  ['rows-out', 'Zapisz skoroszyt jako CSV.', 'Save this workbook as CSV.'],
  ['rows-out', 'Wyeksportuj arkusz do CSV.', 'Export an Excel sheet to CSV.'],
  ['rows-in', 'Zaimportuj CSV do arkusza.', 'Import CSV into a workbook.'],
  ['rows-in', 'Zamień CSV na arkusz Excel.', 'Convert CSV to an Excel spreadsheet.'],
  ['mailbox-policy', 'Posortuj pocztę od księgowości.', 'Filter messages by sender.'],
  ['mailbox-policy', 'Filtruj wiadomości e-mail.', 'Sort incoming email.'],
  [null, 'Kto jest nadawcą wiadomości?', 'Who is the sender of this email?'],
  [null, 'Wyświetl foldery poczty.', 'List inbox folders.'],
  [null, 'Policz wiersze CSV w arkuszu.', 'Count the CSV rows in this worksheet.'],
  [null, 'Nie eksportuj arkusza do CSV.', 'Do not export a spreadsheet to CSV.'],
  [null, 'Nie sortuj poczty.', 'Never filter messages by sender.'],
  [null, 'Odfiltruj błędy z logów.', 'Filter log messages by severity.'],
] as const
function measureBilingual(sample: string, catalog: typeof office, prompts: readonly (readonly [string | null, string, string])[]) {
  const results = prompts.flatMap(([expected, pl, en]) =>
    [pl, en].map(query => ({ query, expected, selected: recommendSkill(catalog, query)?.skill.slug ?? null })))
  const misses = results.filter(r => r.selected !== r.expected)
  console.log(JSON.stringify({ sample, queries: results.length,
    hits: results.filter(r => r.expected && r.expected === r.selected).length,
    errors: misses.filter(r => r.selected).length, misses }))
  return misses
}
assert.deepEqual(measureBilingual('office', office, officePrompts), [])

// Additional measurement, independent of the catalog used for tuning.
const adminSkills = [
  ['finance-load', 'Expense ingestion', 'Convert CSV into a spreadsheet for bookkeeping.'],
  ['finance-dump', 'Monthly reporting', 'Save the workbook as CSV.'],
  ['triage-support', 'Customer mail', 'Sort incoming email into folders.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const adminPrompts = [
  ['finance-load', 'Zaimportuj dane CSV do skoroszytu.', 'Convert these CSV records to a worksheet.'],
  ['finance-dump', 'Zamień arkusz wydatków na CSV.', 'Export this workbook to CSV.'],
  ['triage-support', 'Posortuj pocztę od klientów.', 'Filter email from the support team.'],
  [null, 'Podaj nadawcę ostatniego maila.', 'Find the sender of the latest email.'],
  [null, 'Pokaż formuły w arkuszu.', 'Inspect the formulas in this workbook.'],
  [null, 'Nie importuj CSV do Excela.', 'Do not convert CSV into a spreadsheet.'],
  [null, 'Usuń pusty folder poczty.', 'Remove an empty inbox folder.'],
  [null, 'Wczytaj czy eksportuj arkusz?', 'Import or export the spreadsheet?'],
] as const
measureBilingual('administration', adminSkills, adminPrompts)

const deliverySkills = [
  ['parcel-label', 'Shipping label', 'Print an address label for a parcel.'],
  ['dispatch-list', 'Dispatch manifest', 'Prepare a daily shipping manifest.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const deliveryPrompts = [
  ['parcel-label', 'Użyj parcel-label bez wysyłania paczki.', 'Use parcel-label without sending the parcel.'],
  ['dispatch-list', 'Uruchom dispatch-list bez zapisu na dysk.', 'Run dispatch-list without writing files.'],
  ['parcel-label', 'Użyj parcel-label, pomiń wysyłkę.', 'Use parcel-label, skip delivery.'],
  [null, 'Przygotuj opis bez użycia parcel-label.', 'Prepare the description without using parcel-label.'],
  [null, 'Pomiń dispatch-list.', 'Skip dispatch-list.'],
  [null, 'Nie chcę używać parcel-label.', 'I do not want to use parcel-label.'],
  [null, 'Bez uruchamiania skilla dispatch-list.', 'Without running the dispatch-list skill.'],
  [null, 'Tym razem bez parcel-label.', 'This time without parcel-label.'],
  [null, 'Wyłącz dispatch-list.', 'Disable dispatch-list.'],
  [null, 'Co robi parcel-label?', 'What does parcel-label do?'],
  [null, 'Opisz działanie dispatch-list.', 'Explain how dispatch-list works.'],
] as const
assert.deepEqual(measureBilingual('delivery', deliverySkills, deliveryPrompts), [])

const mediaSkills = [
  ['clip-captions', 'Video subtitles', 'Create closed captions for a video clip.'],
  ['voice-trim-v2', 'Audio trimming', 'Remove leading silence from a voice recording.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const mediaPrompts = [
  ['clip-captions', 'Uruchom clip-captions bez publikacji.', 'Run clip-captions without publishing anything.'],
  ['voice-trim-v2', 'Użyj voice_trim_v2, bez zmian głośności.', 'Please use voice-trim-v2, skip normalisation.'],
  [null, 'Przygotuj film z pominięciem clip-captions.', 'Process the video but exclude the clip-captions procedure.'],
  [null, 'Jak działa voice-trim-v2?', 'How does the voice-trim-v2 skill work?'],
  [null, 'Nie należy używać clip-captions.', 'Work without the clip-captions workflow.'],
  [null, 'Do czego służy skill voice-trim-v2?', 'What is voice-trim-v2 for?'],
  [null, 'Pomiń procedurę clip-captions.', 'Omit the clip-captions step.'],
  [null, 'Nie korzystaj z voice-trim-v2.', 'Refrain from using voice-trim-v2.'],
  [null, 'Wyjaśnij mi clip-captions.', 'Explain clip-captions to me.'],
  [null, 'Użyj innego rozwiązania niż voice-trim-v2.', 'Use something other than voice-trim-v2.'],
] as const
assert.deepEqual(measureBilingual('media', mediaSkills, mediaPrompts), [])

const museumSkills = [
  ['exhibit-map', 'Exhibition guide', 'Draw a floor map of the exhibition.'],
  ['ticket-count-v3', 'Attendance report', 'Count tickets sold for each date.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const museumPrompts = [
  ['exhibit-map', 'Uruchom exhibit-map bez legendy.', 'Use exhibit-map without a legend.'],
  ['ticket-count-v3', 'Użyj ticket-count-v3 bez podziału na sale.', 'Run ticket_count_v3 without grouping by room.'],
  ['exhibit-map', 'Przygotuj szkic przy pomocy exhibit-map.', 'Draft a plan with exhibit-map.'],
  [null, 'Przygotuj plan bez korzystania z exhibit-map.', 'Draft a map without invoking exhibit-map.'],
  [null, 'Wyklucz ticket-count-v3 z raportowania.', 'Exclude ticket-count-v3 from reporting.'],
  [null, 'Opisz procedurę exhibit-map.', 'Describe the exhibit-map procedure.'],
  [null, 'Proszę pominąć ticket-count-v3.', 'Please skip the ticket-count-v3 workflow.'],
  [null, 'Nie uruchamiaj exhibit-map.', 'Never run exhibit-map.'],
  [null, 'Co to jest ticket-count-v3?', 'What is the ticket-count-v3 skill?'],
  [null, 'Porównaj exhibit-map z ticket-count-v3.', 'Compare exhibit-map and ticket-count-v3.'],
] as const
assert.deepEqual(measureBilingual('museum', museumSkills, museumPrompts), [])

// Additional bilingual check after the delivery, media and museum regressions.
const gardenSkills = [
  ['seed-list', 'Inventory of seeds', 'Prepare a list of seed packets by species.'],
  ['water-plan-v4', 'Irrigation plan', 'Create a weekly irrigation schedule for the greenhouse.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const gardenPrompts = [
  ['water-plan-v4', 'Zastosuj water-plan-v4 bez podlewania nocą.', 'Use water-plan-v4 without night watering.'],
  ['seed-list', 'Zrób zestawienie za pomocą seed-list.', 'Run seed-list for the vegetable beds.'],
  [null, 'Przygotuj wykaz bez uruchomienia seed-list.', 'List the packets without starting seed-list.'],
  [null, 'Wyłącz procedurę water-plan-v4.', 'Disable the water-plan-v4 workflow.'],
  [null, 'Zamiast używania seed-list przygotuj tabelę ręcznie.', 'Prepare the table manually instead of using seed-list.'],
  [null, 'Nie chcemy korzystać z water_plan_v4.', 'We want to skip water-plan-v4.'],
  [null, 'Podaj opis skilla seed-list.', 'Give a description of seed-list.'],
  [null, 'Jak działa water-plan-v4 w szklarni?', 'Explain how water-plan-v4 works in a greenhouse.'],
  [null, 'Zestaw seed-list z water-plan-v4.', 'Compare seed-list with water-plan-v4.'],
] as const
assert.deepEqual(measureBilingual('garden', gardenSkills, gardenPrompts), [])

// Independent check of instructions, references and exclusions with another catalog.
const eventSkills = [
  ['badge-print', 'Event badges', 'Generate visitor name badges.'],
  ['seat-layout-v1', 'Hall seating', 'Arrange chairs by attendee group.'],
].map(([slug, name, description]) => ({ slug, name, description, instructions: description }))
const eventPrompts = [
  ['badge-print', 'Proszę uruchomić badge-print dla gości.', 'Please run badge-print for guests.'],
  ['seat-layout-v1', 'Użyj procedury seat-layout-v1.', 'Apply the seat-layout-v1 workflow.'],
  ['badge-print', 'Zastosuj badge-print do pliku listy.', 'Generate the badges using badge-print.'],
  ['seat-layout-v1', 'Zaplanuj salę za pomocą seat_layout_v1.', 'Plan the room with seat-layout-v1.'],
  [null, 'Podaj przykład wywołania badge-print.', 'Show me an example of badge-print.'],
  [null, 'Nie włączaj seat-layout-v1.', 'Leave seat-layout-v1 switched off.'],
  [null, 'Która wersja badge-print jest dostępna?', 'Is badge-print available?'],
  [null, 'Wytłumacz opcje seat-layout-v1.', 'What arguments does seat-layout-v1 take?'],
  [null, 'Zrób listę bez badge-print.', 'Prepare the list without badge-print.'],
  [null, 'Porównaj badge-print i seat-layout-v1.', 'Compare badge-print to seat-layout-v1.'],
] as const
measureBilingual('events', eventSkills, eventPrompts)
