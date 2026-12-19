/** Separate synthetic catalog and requests. Report transfer without tuning the router here. */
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

for (const lang of ['pl', 'en'] as const) {
  const results = cases.map(([expected, pl, en]) => {
    const query = lang === 'pl' ? pl : en
    const first = searchSkillsLocalVector(skills, query, 3)[0]?.skill.slug ?? null
    const selected = recommendSkill(skills, query)?.skill.slug ?? null
    return { expected, first, selected }
  })
  const supported = results.filter(r => r.expected)
  console.log(JSON.stringify({
    lang, supported: supported.length, unsupported: results.length - supported.length,
    top1: supported.filter(r => r.first === r.expected).length,
    correct: supported.filter(r => r.selected === r.expected).length,
    wrong: results.filter(r => r.selected && r.selected !== r.expected).length,
    misses: results.filter(r => r.selected !== r.expected),
  }))
}
