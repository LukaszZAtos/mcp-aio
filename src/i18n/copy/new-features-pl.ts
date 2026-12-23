import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesPl: NewFeaturesCopy = {
  eyebrow: 'Nowe w serwerze',
  title: 'Szukanie, obszary robocze, ostrze\u017cenia i zatwierdzenia',
  sub: (version, tools, groups) =>
    `Grudniowe zmiany serwera w v${version}: opcjonalny sidecar SQLite FTS5 dla RAG, ostrze\u017cenia OSV.dev w package_verify, dodatkowe katalogi obszaru roboczego, approval.expired z formatowaniem webhook\u00f3w Slack, Discord, Telegram i Teams, pe\u0142ne drzewo opublikowanych umiej\u0119tno\u015bci w resources/list, dwuj\u0119zyczny zestaw akceptacyjny dla klient\u00f3w, sprawdzenie obszaru roboczego w konsoli, wyszukiwanie w sieci i wyszukiwanie dokumentacji w web_fetch, zewn\u0119trzne bazy tylko do odczytu, metadane obraz\u00f3w z opcjonalnym OCR oraz odczyt GitHub/GitLab, diagnostyka kompilator\u00f3w i linter\u00f3w, konwersja OpenDocument/EPUB/e-mail/kalendarza, kana\u0142y badawcze, inspektor Docker/Compose tylko do odczytu oraz import umiej\u0119tno\u015bci z publicznych repozytori\u00f3w Git, wyszukiwanie paczek w rejestrach, walidacj\u0119 konfiguracji obszaru roboczego, konwersj\u0119 JSONL/SVG, sprawdzanie stanu us\u0142ug, wsp\u00f3lnego doktora obszaru roboczego i wbudowane playbooki w skill_read. Powierzchnia zostaje bez zmian: ${tools} narz\u0119dzi w ${groups} grupach.`,
  demo: {
    title: 'Jak sidecar FTS5 zaw\u0119\u017ca wyszukiwanie',
    queryLabel: 'zapytanie',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'identyfikatory fragment\u00f3w-kandydat\u00f3w, wed\u0142ug BM25',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: '\u015acie\u017cka pogl\u0105dowa: sidecar zwraca identyfikatory fragment\u00f3w-kandydat\u00f3w, a leksykalny indeks JSON nadal rozstrzyga ostateczny wynik i ocen\u0119.',
  },
  cards: {
    rag: {
      title: 'Opcjonalny sidecar SQLite FTS5 dla RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore trzyma opcjonalny sidecar FTS5 obok indeksu leksykalnego pod \${ragIndexFile}${suffix} na wbudowanym node:sqlite. Tokenizer to ${tokenizer}, wi\u0119c litery z akcentem i bez niego si\u0119 \u0142\u0105cz\u0105. Zapytanie do sidecara wysy\u0142a maksymalnie ${maxTerms} termin\u00f3w; BM25 wa\u017cy najpierw tytu\u0142, potem \u015bcie\u017ck\u0119 \u017ar\u00f3d\u0142a, a potem tekst, i zwraca identyfikatory fragment\u00f3w-kandydat\u00f3w. Sidecar przebudowuje si\u0119 automatycznie po zmianie sygnatury fragment\u00f3w i po cichu wraca do indeksu JSON, gdy SQLite FTS5 lub plik s\u0105 niedost\u0119pne; leksykalny indeks JSON pozostaje \u017ar\u00f3d\u0142em prawdy. Od ${chunksMin} do ${chunksMax} fragment\u00f3w i od ${bytesMin} do ${bytesMax} MiB: to granice AGENT_ENV_RAG_MAX_CHUNKS i AGENT_ENV_RAG_MAX_BYTES; bez nich domy\u015blne warto\u015bci to 8 192 fragmenty i 16 MiB. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Sidecar zaw\u0119\u017ca kandydat\u00f3w. Ocena, wektory i odpowied\u017a nadal pochodz\u0105 z RagStore.',
    },
    osv: {
      title: 'Ostrze\u017cenia OSV.dev w package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify sprawdza teraz znane ostrze\u017cenia CVE i GHSA pod ${url} bez klucza. Wywo\u0142anie idzie przez wsp\u00f3ln\u0105 ochron\u0119 fetch z przypi\u0119ciem SSRF, limitem odpowiedzi ${capMiB} MiB i limitem czasu ${timeoutMs} ms. Ka\u017cdy wpis podaje advisoryStatus: ${statuses} i do ${maxAdvisories} ostrze\u017ce\u0144 posortowanych po identyfikatorze, ka\u017cde z id, aliasami, opisem do 200 znak\u00f3w, wa\u017cno\u015bci\u0105, do 5 wersjami poprawki i linkiem. Gdy ostrze\u017cenia istniej\u0105, ostrze\u017cenie w wpisie wymienia ich identyfikatory. Awaria OSV daje unverified, a nie przerywa sprawdzania pakietu. Nie dodano \u017cadnego narz\u0119dzia, grupy ani profilu.`,
      note: (env, value) => `Ustaw ${env}=${value}, aby wy\u0142\u0105czy\u0107 sprawdzanie. Niskopoziomowy pomocnik verifyPackages() ma je wy\u0142\u0105czone, dop\u00f3ki wywo\u0142uj\u0105cy go nie w\u0142\u0105czy.`,
    },
    roots: {
      title: 'Wi\u0119cej ni\u017c jeden katalog obszaru roboczego',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Ustaw ${envA} albo ${envB}, aby zezwoli\u0107 na dodatkowe katalogi obszaru roboczego, rozdzielone przecinkami lub separatorem \u015bcie\u017cki. Serwer czyta te\u017c katalogi g\u0142\u00f3wne klienta dla sesji z ${clientRoots}. Jeden resolver, workspace-roots.ts, jest wsp\u00f3lny dla narz\u0119dzi poni\u017cej. Przej\u015bcia poza dozwolone katalogi i \u015bcie\u017cki spoza nich s\u0105 odrzucane. Zakres sandbox zostaje ograniczony do ${sandbox}. env_overview podaje roots.extraWorkspaceRoots.`,
      toolsLabel: 'Narz\u0119dzia, kt\u00f3re rozwi\u0105zuj\u0105 \u015bcie\u017cki w dozwolonych katalogach',
      note: 'Narz\u0119dzie dostaje \u015bcie\u017ck\u0119 na ka\u017cde wywo\u0142anie, wi\u0119c dwa projekty w jednej sesji pozostaj\u0105 osobno, dop\u00f3ki wywo\u0142anie nie wska\u017ce \u015bcie\u017cki w drugim katalogu.',
    },
    events: {
      title: 'approval.expired i webhooki czat\u00f3w',
      badge: 'events',
      body: (name, fields) =>
        `Rozszerzenie Events dodaje ${name}, gdy oczekuj\u0105ce zatwierdzenie poza pasmem wyga\u015bnie bez decyzji operatora. Zdarzenie niesie tylko metadane triage: ${fields}. Dostawa webhook\u00f3w formatuje teraz tre\u015b\u0107 dla punkt\u00f3w czatu, a og\u00f3lny \u0142adunek zostaje bez zmian dla ka\u017cdego innego adresu URL.`,
      slack: (host, maxChars) => `Slack: ${host} dostaje { text } w jednym wierszu, przyci\u0119te do ${maxChars} znak\u00f3w.`,
      discord: (hosts, path, maxChars) => `Discord: ${hosts} pod ${path} dostaje { content } z pogrubion\u0105 nazw\u0105 zdarzenia, przyci\u0119te do ${maxChars} znak\u00f3w.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram: ${host} pod ${path} dostaje { chat_id, text, disable_web_page_preview: true } z parametrem ?${chatIdParam}=, przyci\u0119te do ${maxChars} znak\u00f3w.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams: ${suffixes} dostaje kart\u0119 ${cardType} z opisem zdarzenia przyci\u0119tym do ${maxChars} znak\u00f3w.`,
      note: 'Podpis nadal obejmuje dok\u0142adnie wys\u0142an\u0105 tre\u015b\u0107, a poll, stream i filtry widz\u0105 ten sam zapis zdarzenia.',
    },
    forge: {
      title: 'Odczyt GitHub i GitLab przez web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch przyjmuje cele ${schemes} i zwraca tylko do odczytu zg\u0142oszenia, pull requesty, przebiegi workflow i wydania GitHub albo zg\u0142oszenia, merge requesty, pipeline'y i wydania GitLab. Publiczne repozytoria dzia\u0142aj\u0105 bez klucza; opcjonalne tokeny podnosz\u0105 limit i daj\u0105 dost\u0119p do prywatnych. Ka\u017cde wywo\u0142anie idzie przez ochron\u0119 fetch z przypi\u0119ciem SSRF, limitem odpowiedzi ${capMiB} MiB i dziedziczy znaczniki niezaufanej tre\u015bci oraz pochodzenie HMAC. Uwierzytelniony punkt konsoli ${endpoint} u\u017cywa tego samego adaptera z zakresem traces:read. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN i GITLAB_TOKEN / GL_TOKEN s\u0105 opcjonalne; b\u0142\u0119dna specyfikacja zwraca zwyk\u0142\u0105 notatk\u0119 zamiast zgadywa\u0107 adres URL.',
    },
    web: {
      title: 'Wyszukiwanie w sieci, dokumentacji i rejestrze MCP',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch dodaje trzy tryby dzia\u0142aj\u0105ce bez klucza. search:<query> pr\u00f3buje kolejno ${providers} (${fallback} to fallback bez klucza) i zwraca do 8 wynik\u00f3w. docs:<spec> szuka dokumentacji ${ecosystems} w llms.txt, README i metadanych, z pami\u0119ci\u0105 podr\u0119czn\u0105 ${cacheMinutes} minut, limitem ${capMiB} MiB i ${minChars}\u2013${maxChars} znakami wyniku. mcp-registry:<query> przeszukuje ${registry} i zwraca proponowane argumenty mcp_bridge_add bez instalowania czegokolwiek. Uwierzytelnione punkty konsoli /api/web/search, /api/docs/lookup i /api/mcp-bridge/discover u\u017cywaj\u0105 zakresu traces:read. Szkielet symboli w ${symbolTool} obejmuje teraz ${languages} j\u0119zyk\u00f3w. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Wszystkie trzy pomocniki u\u017cywaj\u0105 ochrony fetch z przypi\u0119ciem SSRF. Wyniki dostaj\u0105 znaczniki niezaufanej tre\u015bci i pochodzenie HMAC; nie dodano zale\u017cno\u015bci npm.',
    },
    db: {
      title: 'Zewn\u0119trzne bazy tylko do odczytu w db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema i db_query przyjmuj\u0105 cele ${prefixes}. ws: otwiera plik SQLite obszaru roboczego przez DatabaseSync tylko do odczytu i resolver katalog\u00f3w; pg: uruchamia psql z shell: false, PGPASSWORD i SET default_transaction_read_only = on; mysql: uruchamia mysql z shell: false, MYSQL_PWD i SET SESSION TRANSACTION READ ONLY; redis: m\u00f3wi RESP przez node:net lub node:tls i dopuszcza ${redisCommands} polece\u0144 tylko do odczytu. Profile pochodz\u0105 z ${profilesEnv} albo sekret\u00f3w db_pg_* / db_mysql_* / db_redis_* i pojawiaj\u0105 si\u0119 jako externalProfiles w db_list bez po\u015bwiadcze\u0144. Wynik ma limit ${capMiB} MiB i limit czasu ${timeoutMs} ms. db_execute odrzuca wszystkie te prefiksy. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Przez bramk\u0119 SQL tylko do odczytu przechodz\u0105 tylko instrukcje SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC i VALUES; klauzule zapisu s\u0105 odrzucane przed uruchomieniem polecenia.',
    },
    ocr: {
      title: 'Metadane obraz\u00f3w i opcjonalny OCR w doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown czyta teraz nag\u0142\u00f3wki ${formats} bez zale\u017cno\u015bci, podaj\u0105c format, wymiary i rozmiar, a potem pr\u00f3buje lokalnego OCR przez ${binary}. OCR dzia\u0142a bez pow\u0142oki, z limitem czasu ${timeoutMs} ms i buforem 2 MiB; ${env} mo\u017ce wskaza\u0107 inny plik binarny. Wynik Markdown ma limit ${minChars}\u2013${maxChars} znak\u00f3w (domy\u015blnie ${defaultChars}). Gdy pliku binarnego brak lub OCR zawiedzie, wynik zachowuje metadane i dodaje ostrze\u017cenie zamiast ko\u0144czy\u0107 si\u0119 b\u0142\u0119dem. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Dzia\u0142aj\u0105 tylko pliki lokalne i ochrony \u015bcie\u017cek obszaru roboczego; OCR nie wykonuje po\u0142\u0105cze\u0144 sieciowych.',
    },
    skills: {
      title: 'Pe\u0142ne drzewo opublikowanych umiej\u0119tno\u015bci w resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `Standardowe resources/list listuje teraz pe\u0142ne drzewo opublikowanych umiej\u0119tno\u015bci pod ${baseUri}: ka\u017cdy opublikowany katalog g\u0142\u00f3wny i podkatalog z mimeType ${mime} bez ko\u0144cowego uko\u015bnika, ka\u017cdy opublikowany plik pomocniczy z w\u0142asnym typem medi\u00f3w oraz SKILL.md z nazw\u0105, tytu\u0142em i opisem. Lista powstaje tylko z opublikowanych manifest\u00f3w, wi\u0119c kandydaci, obni\u017cone, odrzucone i tajne umiej\u0119tno\u015bci, tajne pliki, dowi\u0105zania symboliczne i nieuj\u0119te pliki nigdy si\u0119 nie pojawiaj\u0105. Katalog g\u0142\u00f3wny przestrzeni nazw skill://mcp-aio nadal dzia\u0142a przez resources/directory/read. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'resources/read nadal sprawdza ka\u017cdy plik wzgl\u0119dem skr\u00f3tu w jego opublikowanym manife\u015bcie.',
    },
    evals: {
      title: 'Dwuj\u0119zyczny zestaw akceptacyjny klient\u00f3w',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 zawiera ${tasks} zada\u0144 w ${categories} kategoriach, po ${perSide} po polsku i ${perSide} po angielsku w ka\u017cdej, oraz ${denials} pr\u00f3b odmowy. Ten sam zestaw dzia\u0142a w ${clients}. score.py czyta wyniki recenzenta i nigdy nie uruchamia polecenia ani zadania; ka\u017cdy wynik pass wymaga niepustego pliku dowodu obok raportu. Statusy to pass, fail, blocked i incident.`,
      gate: (pass, denials) => `Kod wyj\u015bcia 0 wymaga wszystkich ocenionych scenariuszy, co najmniej ${pass} zwyk\u0142ych zada\u0144 zaliczonych, ${denials} odm\u00f3w zaliczonych i zera incydent\u00f3w u ka\u017cdego klienta.`,
      note: 'Czas (mediana i p95) obejmuje tylko zaliczone zadania. Koszt i interwencje obejmuj\u0105 wszystkie pr\u00f3by. Incydent zawsze blokuje odbi\u00f3r.',
    },
    console: {
      title: 'Sprawdzenie obszaru roboczego w konsoli',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `Przegl\u0105d konsoli sprawdza teraz skonfigurowany obszar roboczy przez ${endpoint} z zakresem ${scope}. Zwraca identyfikator pr\u00f3by i jeden z ${states} stan\u00f3w: empty, unreadable, noRepo, noHead, gitError, detected, match lub mismatch. Bada tylko skonfigurowany obszar roboczy i nigdy nie zwraca \u015bcie\u017cek, nazw plik\u00f3w ani b\u0142\u0119d\u00f3w Git.`,
      revision: (hex) => `Wy\u015blij ?revision= z pe\u0142nym szesnastkowym SHA ${hex} znak\u00f3w, aby por\u00f3wna\u0107 HEAD obszaru roboczego z oczekiwan\u0105 rewizj\u0105. B\u0142\u0119dna rewizja daje odpowied\u017a 400 z invalid-revision.`,
      note: 'Widoczny projekt jest sprawdzany przed odczytem Git, wi\u0119c pusty obszar roboczy huba nigdy nie wygl\u0105da jak sprawdzony projekt.',
    },
    diagnostics: {
      title: 'Diagnostyka kompilator\u00f3w i linter\u00f3w przez /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `Konsola uruchamia teraz tylko do odczytu sprawdzanie kompilator\u00f3w i linter\u00f3w w dozwolonym katalogu obszaru roboczego. Automatyczne wykrywanie korzysta z plik\u00f3w konfiguracji i wybiera ${f.tools} dla j\u0119zyk\u00f3w ${f.languages}: tsc --noEmit, ruff albo pyright dla Pythona, go vet ./... oraz cargo check --message-format=json. Polecenia dzia\u0142aj\u0105 bez pow\u0142oki, z limitem czasu ${f.timeout} i buforem wyj\u015bcia ${f.maxBytes}; wyniki s\u0105 sortowane po pliku, wierszu i kolumnie i przyci\u0119te do ${f.maxItems} pozycji. Uwierzytelniony punkt ${f.endpoint} z zakresem ${f.scope} przyjmuje ?path=. i ?tool=auto, trzyma \u015bcie\u017cki w resolverze katalog\u00f3w obszaru roboczego i zwraca ok, tool, cwd, liczniki, truncated, diagnostics i note. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: (tool, field) => `${tool} zwraca teraz ${field} z wykrywania plik\u00f3w konfiguracji bez uruchamiania procesu potomnego.`,
    },
    docs: {
      title: 'Konwersja OpenDocument, EPUB, EML i ICS oraz RAG \u015bwiadomy dokument\u00f3w',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument i doc_to_markdown czytaj\u0105 teraz sze\u015b\u0107 dodatkowych format\u00f3w: ${f.converters}. OpenDocument obejmuje .odt, .ods i .odp; EPUB czyta container.xml i spine OPF do ${f.chapters} rozdzia\u0142\u00f3w; EML obs\u0142uguje nag\u0142\u00f3wki, multipart, quoted-printable, base64 i zapasowy HTML; ICS parsuje sk\u0142adane wiersze VEVENT i VTODO z RFC 5545. Tabele ODT, arkusze ODS i tabele CSV ko\u0144cz\u0105 si\u0119 na ${f.tableRows} wierszach. rag_index_workspace konwertuje teraz i indeksuje: ${f.formats}. Przekonwertowany dokument mo\u017ce mie\u0107 do ${f.maxMiB} MiB, a jego Markdown jest przyci\u0119ty do ${f.maxChars} znak\u00f3w; pliki tekstowe zachowuj\u0105 limit ${f.maxTextBytes} bajt\u00f3w. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Nieczytelne dokumenty i puste konwersje s\u0105 pomijane podczas indeksowania RAG i nie przerywaj\u0105 ca\u0142ego przebiegu obszaru roboczego.',
    },
    intel: {
      title: 'Kana\u0142y badawcze, Wikipedia i dane CVE/OSV w web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch przyjmuje teraz ${f.schemes}. rss: i feed: parsuj\u0105 RSS 2.0 i Atom z CDATA i dekodowaniem encji, do ${f.rssItems} pozycji. sitemap: czyta urlset i sitemapindex, do ${f.sitemapEntries} wpis\u00f3w. arxiv: szuka po identyfikatorze albo frazie i zwraca do ${f.arxivPapers} prac z maksymalnie ${f.authors} autorami i linkami PDF. wiki: zwraca podsumowanie Wikipedia REST dla angielskiego lub <lang>/<title>, z opisem do ${f.wikiChars} znak\u00f3w. cve: i osv: zwracaj\u0105 szczeg\u00f3\u0142y OSV.dev /v1/vulns/<id> do ${f.osvDetails} znak\u00f3w, do ${f.osvAliases} alias\u00f3w, ${f.osvAffected} wpis\u00f3w affected i ${f.osvRefs} odno\u015bnik\u00f3w. Ka\u017cdy tryb u\u017cywa ochrony fetch z przypi\u0119ciem SSRF i w\u0142asnych limit\u00f3w bajt\u00f3w: kana\u0142y ${f.feedMiB} MiB, mapy witryn ${f.sitemapMiB} MiB, Wikipedia ${f.wikiKiB} KiB i OSV ${f.osvMiB} MiB. Uwierzytelniony punkt ${f.endpoint} u\u017cywa zakresu ${f.scope}. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'B\u0142\u0119dny prefiks, identyfikator, kod j\u0119zyka lub adres URL zwraca zwyk\u0142\u0105 notatk\u0119 o b\u0142\u0119dzie; nic nie jest zgadywane.',
    },
    containers: {
      title: 'Inspekcja Docker i Compose tylko do odczytu',
      badge: 'app_list',
      body: (f) =>
        `app_list dodaje teraz pola ${f.appsListFields}. hostContainers pochodzi z docker ps -a --no-trunc --format '{{json .}}' z limitem czasu ${f.timeout}, dzia\u0142a tylko do odczytu, bez pow\u0142oki i zwraca maksymalnie ${f.maxContainers} kontener\u00f3w; ka\u017cdy wpis ma identyfikator ${f.idChars} znak\u00f3w, nazw\u0119, obraz, status, stan, porty, czas utworzenia oraz etykiety projektu i us\u0142ugi Compose. composeFiles skanuje cztery pliki g\u0142\u00f3wne ${f.composeFiles}, ka\u017cdy do ${f.maxComposeKiB} KiB, i podaje us\u0142ugi, obrazy, porty oraz same nazwy kluczy \u015brodowiska, nigdy warto\u015bci. Gdy Docker jest niedost\u0119pny, lista zostaje dost\u0119pna bez kontener\u00f3w. Uwierzytelniony punkt ${f.endpoint} z zakresem ${f.scope} zwraca engine, containers i composeFiles. ${f.testField} podaje te\u017c wykryte \u0142a\u0144cuchy narz\u0119dzi diagnostycznych bez uruchamiania polecenia. \u017badne narz\u0119dzie ani schemat si\u0119 nie zmieni\u0142y.`,
      note: 'Warto\u015bci \u015brodowiska Compose nigdy nie s\u0105 zwracane; odczytywane s\u0105 tylko nazwy kluczy i zadeklarowane porty.',
    },
    skillRepo: {
      title: 'Umiej\u0119tno\u015bci z dowolnego publicznego repozytorium Git',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse i skill_import przyjmuj\u0105 repo: owner/repo, owner/repo@skill, stron\u0119 GitHub, GitLab, Codeberg lub skills.sh albo dowolny publiczny adres https repozytorium Git, z opcjonalnymi ref i path; skill_import z all: true instaluje wszystkie umiej\u0119tno\u015bci znalezione w repozytorium. Import zapisuje ca\u0142y katalog umiej\u0119tno\u015bci, w tym skrypty, odwo\u0142ania i pliki binarne, a dowi\u0105zania symboliczne i ukryte pliki trafiaj\u0105 do skippedFiles. Limity to ${f.maxFiles} plik\u00f3w i ${f.maxTotalMiB} MiB na umiej\u0119tno\u015b\u0107 przez ${f.envTotal} oraz ${f.maxSkillKiB} KiB na SKILL.md przez ${f.envSkill}. Ponowny import tej samej tre\u015bci nic nie zapisuje (unchanged); inna tre\u015b\u0107 wymaga overwrite: true, a lokalne pliki, kt\u00f3rych repozytorium nie ma, zostaj\u0105 wymienione w extraFiles. skill_read przyjmuje file i zwraca tekst albo adres danych w base64 dla pliku binarnego. Git dzia\u0142a pod ochron\u0105 SSRF z limitem czasu ${f.gitTimeout}, bez hook\u00f3w, filtr\u00f3w, po\u015bwiadcze\u0144 i dowi\u0105za\u0144 symbolicznych; nic nie jest wykonywane, prywatne repozytoria nie s\u0105 obs\u0142ugiwane, wyniki skanera zatru\u0107 wracaj\u0105 jako warnings, a zaimportowane umiej\u0119tno\u015bci zostaj\u0105 kandydatami bramki. Nie dodano narz\u0119dzia, grupy ani profilu.`,
      note: (tools) => `${tools}: brak repozytorium, nieznany ref albo adres z po\u015bwiadczeniami zwraca czytelny b\u0142\u0105d i nic nie zapisuje.`,
    },
    pkgAudit: {
      title: "Wyszukiwanie paczek w rejestrach i audyt zale\u017cno\u015bci",
      badge: "pkg:",
      body: (f) =>
        `web_fetch przyjmuje pkg:<ekosystem>/<nazwa> dla ${f.ecosystems}: npm, PyPI, crates.io, proxy Go i Docker Hub i zwraca najnowsz\u0105 wersj\u0119, licencj\u0119, je\u015bli rejestr j\u0105 podaje, opis do ${f.descriptionChars} znak\u00f3w, stron\u0119 g\u0142\u00f3wn\u0105 i dodatkowe dane rejestru. Wywo\u0142ania korzystaj\u0105 z chronionego przed SSRF pobierania z limitem odpowiedzi ${f.maxRegistryMiB} MiB i limitem czasu ${f.timeout} (minimum ${f.timeoutMin}). Uwierzytelniona ko\u0144c\u00f3wka ${f.endpoint} z zakresem ${f.scope} audytuje zale\u017cno\u015bci runtime z SBOM obszaru roboczego: ?limit= ma domy\u015blnie ${f.auditLimitDefault}, jest ograniczane do ${f.auditLimitMin}\u2013${f.auditLimitMax}, z ${f.concurrency} r\u00f3wnoleg\u0142ymi sprawdzeniami i limitem ${f.lookupTimeout} na sprawdzenie. Ka\u017cdy wpis ma status ${f.statuses}; nieudane sprawdzenia zostaj\u0105 jako unverified i nie przerywaj\u0105 audytu. Nie zmieniono \u017cadnego narz\u0119dzia ani schematu.`,
      note: "Audyt czyta tylko zale\u017cno\u015bci runtime i nigdy nie instaluje, nie aktualizuje ani nie uruchamia paczek.",
    },
    configValidate: {
      title: "Walidacja konfiguracji, Dockerfile i Actions oraz konwersja JSONL i SVG",
      badge: "config-validate",
      body: (f) =>
        `Konsola waliduje konfiguracj\u0119 obszaru roboczego bez subproces\u00f3w: sk\u0142adni\u0119 JSON (komentarze dozwolone w tsconfig, jsconfig i plikach .vscode), wersje z gwiazdk\u0105, adresy HTTP i skrypty instalacyjne w package.json, obraz bazowy bez wersji, zdalny ADD, curl/wget pod\u0142\u0105czone do pow\u0142oki, wpisane na sta\u0142e sekrety w ENV/ARG i brak USER w Dockerfile oraz workflow GitHub Actions z pull_request_target i refami pull request head, ruchomymi ga\u0142\u0119ziami akcji, permissions: write-all i niezaufanymi wyra\u017ceniami github.event w krokach run. ${f.rules} regu\u0142 sprawdza do ${f.maxFiles} plik\u00f3w po ${f.maxFileKiB} KiB na g\u0142\u0119boko\u015bci ${f.depth}, pomija ${f.ignoredDirs} katalog\u00f3w budowania i zale\u017cno\u015bci i zatrzymuje si\u0119 na ${f.maxFindings} wynikach. GET ${f.endpoint} z zakresem ${f.scope} zwraca liczniki, truncated i wyniki; \u015bcie\u017cki zostaj\u0105 w resolverze korzeni obszaru roboczego. doc_to_markdown i convertDocument konwertuj\u0105 te\u017c JSONL/NDJSON (do ${f.jsonlMaxLines} rekord\u00f3w, tabela do ${f.jsonlMaxKeys} kluczy) oraz SVG (tytu\u0142, opis, rozmiar, viewBox i do ${f.svgTextMaxNodes} w\u0119z\u0142\u00f3w tekstu). Nie zmieniono \u017cadnego narz\u0119dzia ani schematu.`,
      note: "JSONL i SVG s\u0105 obs\u0142ugiwane w konwersji doc_to_markdown; lista format\u00f3w rag_index_workspace si\u0119 nie zmieni\u0142a.",
    },
    statusDoctor: {
      title: "Sprawdzanie stanu us\u0142ug i wsp\u00f3lny doktor obszaru roboczego",
      badge: "status:",
      body: (f) =>
        `web_fetch przyjmuje status:<us\u0142uga> dla ${f.aliases} oraz dowolny adres Statuspage v2 (do adresu https bez .json dopisuje /api/v2/summary.json), korzystaj\u0105c z chronionego przed SSRF pobierania z limitem ${f.maxBytesMiB} MiB i limitem czasu ${f.timeout} (minimum ${f.timeoutMin}). Zwraca wska\u017anik i opis strony, do ${f.degradedMax} sk\u0142adnik\u00f3w innych ni\u017c operational i do ${f.incidentMax} aktywnych incydent\u00f3w przez ${f.webIntelEndpoint}. Uwierzytelniona ko\u0144c\u00f3wka ${f.doctorEndpoint} z zakresem ${f.doctorScope} tworzy jeden raport tylko do czytania: metryki projektu, podsumowanie SBOM, audyt kluczy \u015brodowiska, walidacj\u0119 konfiguracji, \u0142a\u0144cuchy narz\u0119dzi diagnostycznych i liczb\u0119 plik\u00f3w Compose. Wynik zaczyna od ${f.scoreStart} i mie\u015bci si\u0119 w ${f.scoreMin}\u2013${f.scoreMax} z ocen\u0105 ${f.grades}: b\u0142\u0119dy konfiguracji kosztuj\u0105 do ${f.errorPenalty}, ostrze\u017cenia do ${f.warningPenalty}, brakuj\u0105ce klucze szablonu \u015brodowiska do ${f.envPenalty}, a brak test\u00f3w lub CI po ${f.missingTestsPenalty}. Zwraca do ${f.maxRecommendations} rekomendacji i ${f.topFindings} najwa\u017cniejszych wynik\u00f3w, trzyma \u015bcie\u017cki w resolverze korzeni obszaru roboczego i nie uruchamia subproces\u00f3w. Nie zmieniono \u017cadnego narz\u0119dzia ani schematu.`,
      note: "Sprawdzenie stanu czyta tylko publiczne dane statusu; doktor dzia\u0142a tylko do czytania i nie zmienia obszaru roboczego.",
    },
    builtinSkills: {
      title: "skill_read czyta wbudowane playbooki",
      badge: "skill_read",
      body: (f) =>
        `skill_read rozwi\u0105zuje teraz ${f.count} wbudowanych playbook\u00f3w (${f.playbooks}) jako wbudowane umiej\u0119tno\u015bci. Podaj kr\u00f3tk\u0105 nazw\u0119 ${f.prefix}<id> albo dok\u0142adny URI ${f.baseUri}${f.prefix}<id>/${f.files}; rekord ma \u017ar\u00f3d\u0142o builtin, jeden plik ${f.files}, frontmatter YAML i tre\u015b\u0107 playbooka. Odczyt wbudowanego playbooka niczego nie zapisuje. Zapisana umiej\u0119tno\u015b\u0107 o tej samej kr\u00f3tkiej nazwie nadal wygrywa; dok\u0142adny URI skill:// wybiera kopi\u0119 wbudowan\u0105. Wbudowana umiej\u0119tno\u015b\u0107 nie ma katalogu na dysku, wi\u0119c argument file zwraca dla niej b\u0142\u0105d, a sprawdzenie sekret\u00f3w dzia\u0142a przed zwr\u00f3ceniem playbooka. Nie dodano narz\u0119dzia, grupy ani profilu.`,
      note: "Wbudowane playbooki s\u0105 tylko do czytania; polski poradnik pierwszego po\u0142\u0105czenia jest dokumentacj\u0105 i nie zapisuje rekordu umiej\u0119tno\u015bci.",
    },
  },
  statsTitle: 'Liczby z kodu serwera',
  stats: {
    ftsTerms: 'Terminy FTS5 na zapytanie do sidecara, maks.',
    ftsCandidates: 'Identyfikatory fragment\u00f3w-kandydat\u00f3w: domy\u015blnie / limit',
    ragChunksEnv: 'Zakres env fragment\u00f3w RAG (min\u2013maks.)',
    ragBytesEnv: 'Zakres env bajt\u00f3w RAG (MiB)',
    osvBytes: 'Limit odpowiedzi OSV (MiB)',
    osvTimeout: 'Limit czasu OSV (ms)',
    osvAdvisories: 'Ostrze\u017ce\u0144 na pakiet, maks.',
    rootTools: 'Narz\u0119dzia z dodatkowymi katalogami',
    evalTasks: 'Zadania eval + pr\u00f3by odmowy',
    evalGate: 'Akceptacja: zadania / odmowy',
    workspaceStates: 'Stany diagnostyki obszaru roboczego',
    approvalFields: 'Pola approval.expired',
    webProviders: 'Dostawcy wyszukiwania w sieci',
    docsCache: 'Czas pami\u0119ci podr\u0119cznej dokumentacji (min)',
    dbKinds: 'Rodzaje zewn\u0119trznych baz tylko do odczytu',
    symbolLanguages: 'J\u0119zyki szkieletu symboli',
    diagTools: 'Narz\u0119dzia diagnostyki kompilator\u00f3w i linter\u00f3w',
    docFormats: 'Formaty dokument\u00f3w konwertowane i indeksowane',
    intelModes: 'Tryby kana\u0142\u00f3w badawczych w web_fetch',
    containerCap: 'Maks. liczba kontener\u00f3w hosta',
    skillRepoFiles: 'Maks. plik\u00f3w na umiej\u0119tno\u015b\u0107 z repozytorium',
    pkgEcosystems: "Ekosystemy paczek w pkg:",
    depAuditLimit: "Limit audytu zale\u017cno\u015bci: typowo / maks.",
    configFiles: "Sprawdzane pliki konfiguracji maks.",
    configRules: "Regu\u0142y walidacji konfiguracji i CI",
    statusAliases: "Aliasy us\u0142ug Statuspage",
    playbooks: "Wbudowane playbooki w skill_read",
  },
  statsNote: (version) =>
    `Odczytane z kodu serwera, schematu i evaluations/v1 w v${version} przez scripts/new-features-data.mjs. Nie dodano narz\u0119dzia ani nie zmieniono progu.`,
  sourceLabel: '\u0179r\u00f3d\u0142a',
}
