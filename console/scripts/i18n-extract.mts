// @ts-nocheck — the TypeScript 5 compiler API is loaded at run time (see below), so this
// one-off tool has no static types for `ts`. The console itself is typechecked.
// Pulls Polish interface strings out of the console and into the catalog.
//
//   TS5_PARSER=/tmp/ts5/node_modules/typescript/lib/typescript.js \
//     npx tsx scripts/i18n-extract.mts <paths...>
//
// The repository pins TypeScript 7, which ships without the JavaScript compiler
// API, so this tool borrows the TypeScript 5 parser from a temporary install:
//
//   mkdir -p /tmp/ts5 && (cd /tmp/ts5 && npm i --no-save typescript@5.6.3)
//
// It reads the TypeScript AST, so a JSX text node, a template literal and a
// string that is really an identifier cannot be confused. What it never
// touches: class names, ids, roles, keys, comparison values, `switch`/`case`
// values, `includes`/`find`/`get`/`set` arguments, property names, imports and
// type positions. A bare lower-case token is an id (`dojo`) unless the
// dictionary knows it as a Polish word (`brak`).
//
// The emitted call is `__t()`: `t` and `tr` are common loop and row variables
// in this code, so the import is aliased and can never shadow anything.
//
// Keys from an earlier run are carried over, so a second batch only adds the
// strings the first batch left behind.

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const ts = (await import(process.env.TS5_PARSER ?? 'typescript')).default

const ROOT = join(process.cwd(), 'src')
const CATALOG_FILE = join(process.cwd(), 'scripts', 'i18n-catalog.json')

const PL_CHARS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/
const PL_WORDS = new Set(
  `aby albo ale anuluj aplikacja bezpieczenstwo blad bledy brak budzet celu co czas czasu czy danych data dodaj dodac dostep dzialanie dziennik edytuj ekran etykieta filtr filtruj flota godzina grupa harmonogram historia jesli jezyk kazdy katalog kiedy kolumna komenda konfiguracja konsola kontekst kopiuj liczba lista logi mapa menu metryki model motyw mozesz mozna mysz najpierw narzedzia narzedzie nazwa nazwy nic nie numer odswiez opis opcje oraz panel pamiec parametr plik pobierz podsumowanie pokaz pole pomoc ponow potwierdz powrot praca produkt projekt prosze przelacz przez przy przejdz przeglad przycisk raport raporty razem refleksje robocza roje rozlaczono sesja sesje skille skrzynka stan status strona strumien szukaj slad slady tabela tak teraz test tryb trwa tylko uruchom usun ustaw ustawienia uwaga wartosc wersja wiedza widok wynik wyniki wybierz wyczysc wyloguj wykonaj wprowadz wpisz wspolpraca wszystkie zaleznosc zamknij zapisz zapisano zadania zadanie zdarzenia zmien zmiany znacznik znaczniki znaleziono zweryfikuj zrodlo jest sa nie sie tego tym przy jako musi tylko bedzie zostal moze jesli gdy lub takze juz beda byc zostaly kazdy nalezy wywolaj zwroc podaj wskaz sprawdz uzyj koncu koniec poczatek nowy nowa nowe stary stara stare tej tego temu ktory ktora ktore ktorzy ich jego jej nas was swoj swoje swoja swojego dany dana dane kazda kazde kilka wiele wiecej mniej bardzo malo duzo troche potem teraz wczoraj dzis ostatni ostatnia ostatnie pierwszy pierwsza pierwsze kolejny kolejna kolejne nastepny nastepna nastepne poprzedni poprzednia poprzednie aktualny aktualna aktualne domyslny domyslna domyslne reczny reczna reczne automatyczny automatyczna automatyczne wymagany wymagana wymagane opcjonalny opcjonalna opcjonalne niedostepny niedostepna niedostepne dostepny dostepna dostepne zablokowany zablokowana zablokowane aktywny aktywna aktywne nieaktywny nieaktywna nieaktywne wlaczony wlaczona wlaczone wylaczony wylaczona wylaczone zapisany zapisana zapisane usuniety usunieta usuniete zmieniony zmieniona zmienione dodany dodana dodane wybrany wybrana wybrane brakujacy brakujaca brakujace bledny bledna bledne poprawny poprawna poprawne niepoprawny niepoprawna niepoprawne gotowy gotowa gotowe zakonczony zakonczona zakonczone uruchomiony uruchomiona uruchomione ukonczony ukonczona ukonczone oczekujacy oczekujaca oczekujace wstrzymany wstrzymana wstrzymane odrzucony odrzucona odrzucone zatwierdzony zatwierdzona zatwierdzone odrzuc zatwierdz akceptuj wstrzymaj wznow zawieszonych toku anulowane kolejce wolny dynamiczne skalowanie instancji odczyt scenariusze agentowe oczekujacych kolejka pamieci uruchomionych zarejestrowanych czysta przypietego wdrozenie wdrozenia funkcji funkcja granice granic plikow pliku pliki wymuszane wymuszony blokade blokada obowiazkowe obowiazkowy rola rol role potrzebujesz potrzebujesz innego inny agenta agentow pozostale pozostaly repozytorium zamiast krokow krok opis kazdy kierunek kierunki zgody zgoda bramka dni dzien wyliczono policzono promocje promocja rekordy rekord cel cele celu pomiar pomiary pomiaru wymaga wymagaja linii linia bazowej bazowy obserwacja poza sukcesem sukces paragonem paragon zakres zakresu wersji wersja kontrola kontroli repozytorium progiem progu sukcesu rekordow metryka metryki uciete wiersze wierszy`.split(
    /\s+/,
  ),
)

// Also treat every word the Polish catalog uses (and English does not) as Polish,
// so a string without a diacritic is extracted too.
for (const word of (
  JSON.parse(await readFile(join(process.cwd(), 'scripts', 'i18n-pl-words.json'), 'utf8')) as { words: string[] }
).words) PL_WORDS.add(word)

const catalog = new Map<string, { key: string; pl: string }>()

function deaccent(text: string): string {
  return text
    .replace(/[ąĄ]/g, (m) => (m === 'Ą' ? 'A' : 'a'))
    .replace(/[ćĆ]/g, (m) => (m === 'Ć' ? 'C' : 'c'))
    .replace(/[ęĘ]/g, (m) => (m === 'Ę' ? 'E' : 'e'))
    .replace(/[łŁ]/g, (m) => (m === 'Ł' ? 'L' : 'l'))
    .replace(/[ńŃ]/g, (m) => (m === 'Ń' ? 'N' : 'n'))
    .replace(/[óÓ]/g, (m) => (m === 'Ó' ? 'O' : 'o'))
    .replace(/[śŚ]/g, (m) => (m === 'Ś' ? 'S' : 's'))
    .replace(/[żźŻŹ]/g, (m) => (m === m.toUpperCase() ? 'Z' : 'z'))
    .toLowerCase()
}

function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36).padStart(6, '0').slice(-6)
}

function keyFor(pl: string): string {
  const slug = deaccent(pl)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .filter(Boolean)
    .slice(0, 5)
    .join('-')
    .slice(0, 48)
  let key = `${slug || 'text'}-${hash(pl)}`
  const existing = catalog.get(key)
  if (existing && existing.pl !== pl) key = `${slug || 'text'}-${hash(`${pl}#${existing.pl}`)}`
  catalog.set(key, { key, pl })
  return key
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&middot;/g, '·')
    .replace(/&hellip;/g, '…')
    .replace(/&times;/g, '×')
    .replace(/&rarr;/g, '→')
}

function isPolish(text: string): boolean {
  if (PL_CHARS.test(text)) return true
  const words = text.toLowerCase().match(/[a-ząćęłńóśźż]+/g) ?? []
  if (!/\s/.test(text.trim())) return words.length === 1 && PL_WORDS.has(deaccent(words[0]!))
  return words.some((word) => PL_WORDS.has(deaccent(word)))
}

const VALUE_ATTRIBUTES = new Set([
  'className','id','type','role','name','htmlFor','key','value','pattern','autoComplete','target','rel','href','src',
  'method','action','style','inputMode','tabIndex','form','encType','accept','min','max','step','lang','dir','slot',
  'ref','as','variant','size','tone','icon','stroke','fill','d','viewBox','xmlns','focusable',
])

const STRUCTURAL_KEYS = new Set([
  'id','key','slug','section','target','type','role','kind','domain','action','mode','variant','status','route','path',
  'href','url','name','param','metric',
])

const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
])

const LOOKUPS = new Set([
  'includes','indexOf','has','get','set','filter','find','some','every','startsWith','endsWith','test','match','split',
  'replace','querySelector','getElementById','toLowerCase',
])

function isValuePosition(node: ts.Node): boolean {
  const parent = node.parent
  if (parent && ts.isJsxAttribute(parent)) {
    const name = parent.name.getText()
    if (name.startsWith('data-') || name.startsWith('aria-')) {
      return !['aria-label', 'aria-description', 'aria-roledescription', 'aria-placeholder', 'aria-valuetext'].includes(name)
    }
    return VALUE_ATTRIBUTES.has(name)
  }
  if (!parent) return false
  if (ts.isBinaryExpression(parent) && COMPARISONS.has(parent.operatorToken.kind)) return true
  if (ts.isCaseClause(parent)) return true
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true
  if (ts.isElementAccessExpression(parent)) return true
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return true
  if (ts.isModuleDeclaration(parent) || ts.isExternalModuleReference(parent)) return true
  if (ts.isJSDoc(parent)) return true
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
    const name = parent.name.getText().replace(/['"]/g, '')
    if (STRUCTURAL_KEYS.has(name)) return true
  }
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression
    if (ts.isPropertyAccessExpression(callee) && LOOKUPS.has(callee.name.text)) return true
    if (ts.isIdentifier(callee) && ['require', 'fetch', 'RegExp'].includes(callee.text)) return true
  }
  for (let walk: ts.Node | undefined = parent; walk; walk = walk.parent) {
    if (
      ts.isTypeNode(walk as ts.Node) ||
      ts.isLiteralTypeNode(walk as ts.Node) ||
      ts.isUnionTypeNode(walk as ts.Node) ||
      ts.isIndexedAccessTypeNode(walk as ts.Node)
    )
      return true
    if (ts.isStatement(walk) || ts.isSourceFile(walk)) break
  }
  return false
}

interface Edit {
  file: string
  start: number
  end: number
  text: string
}

const edits: Edit[] = []

function replacementFor(node: ts.Node, source: ts.SourceFile): string | null {
  if (ts.isJsxText(node)) {
    const text = decodeEntities(node.getText(source))
    if (!text.trim() || !isPolish(text)) return null
    const siblings = (node.parent as ts.JsxElement | ts.JsxFragment | undefined)?.children ?? []
    const inline = siblings.some(
      (child) =>
        child !== node &&
        (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxExpression(child) || ts.isJsxFragment(child)),
    )
    const key = keyFor(text.replace(/\s+/g, ' ').trim())
    return [inline && /^\s/.test(text) ? "{' '}" : '', `{__t('${key}')}`, inline && /\s$/.test(text) ? "{' '}" : '']
      .filter(Boolean)
      .join('')
  }

  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (isValuePosition(node)) return null
    const text = node.text
    if (!text.trim() || !isPolish(text)) return null
    if (/^\s*(https?:|\/|#|\.\.?\/)/.test(text)) return null
    const key = keyFor(text)
    return ts.isJsxAttribute(node.parent) ? `{__t('${key}')}` : `__t('${key}')`
  }

  if (ts.isTemplateExpression(node)) {
    if (isValuePosition(node)) return null
    let pl = node.head.text
    const args: string[] = []
    node.templateSpans.forEach((span, index) => {
      args.push(`${index}: ${span.expression.getText(source)}`)
      pl += `{${index}}` + span.literal.text
    })
    if (!isPolish(pl)) return null
    return `__t('${keyFor(pl)}', { ${args.join(', ')} })`
  }

  return null
}

function collect(file: string, source: ts.SourceFile): void {
  const visit = (node: ts.Node): void => {
    const replacement = replacementFor(node, source)
    if (replacement) {
      edits.push({ file, start: node.getStart(source), end: node.getEnd(), text: replacement })
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(source, visit)
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'locales' || entry.name === 'node_modules') continue
      out.push(...(await walk(path)))
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') && entry.name !== 'i18n.ts') {
      out.push(path)
    }
  }
  return out
}

try {
  const previous = JSON.parse(await readFile(CATALOG_FILE, 'utf8')) as Array<{ key: string; pl: string }>
  for (const entry of previous) catalog.set(entry.key, entry)
} catch {
  // First batch: nothing to carry over.
}

const targets = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const files = targets.length > 0 ? targets.map((target) => join(process.cwd(), target)) : await walk(ROOT)
const before = catalog.size
const batchKeys = new Set<string>()

for (const file of files) {
  const text = await readFile(file, 'utf8')
  if (!isPolish(text)) continue
  const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind)
  const start = edits.length
  collect(file, source)
  for (const edit of edits.slice(start)) {
    for (const match of edit.text.matchAll(/__t\('([^']+)'/g)) batchKeys.add(match[1]!)
  }
}

const byFile = new Map<string, Edit[]>()
for (const edit of edits) {
  const list = byFile.get(edit.file) ?? []
  list.push(edit)
  byFile.set(edit.file, list)
}

for (const [file, list] of byFile) {
  const original = await readFile(file, 'utf8')
  list.sort((a, b) => b.start - a.start)
  let next = original
  let lastStart = Number.POSITIVE_INFINITY
  for (const edit of list) {
    if (edit.end > lastStart) continue
    next = next.slice(0, edit.start) + edit.text + next.slice(edit.end)
    lastStart = edit.start
  }
  if (!/from '[^']*i18n'/.test(next)) {
    const relativePath = relative(join(process.cwd(), 'src'), file)
    const depth = relativePath.split('/').length - 1
    const importPath = depth === 0 ? './lib/i18n' : `${'../'.repeat(depth)}lib/i18n`
    const importLine = `import { __t } from '${importPath}'\n`
    const firstImport = next.indexOf('import ')
    next = firstImport >= 0 ? next.slice(0, firstImport) + importLine + next.slice(firstImport) : importLine + next
  }
  await writeFile(file, next)
}

const entries = [...catalog.values()].sort((a, b) => a.key.localeCompare(b.key))
await writeFile(CATALOG_FILE, `${JSON.stringify(entries, null, 1)}\n`)

process.stdout.write(
  `i18n extract: ${edits.length} strings in ${byFile.size} files; catalog ${before} → ${entries.length} (+${entries.length - before}), ${batchKeys.size} new keys in this batch\n`,
)
