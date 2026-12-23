import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesDe: NewFeaturesCopy = {
  eyebrow: 'Neu im Server',
  title: 'Suche, Arbeitsbereiche, Hinweise und Freigaben',
  sub: (version, tools, groups) =>
    `Die Serveränderungen im Dezember bei v${version}: ein optionaler SQLite-FTS5-RAG-Sidecar, OSV.dev-Hinweise in package_verify, zusätzliche Arbeitsbereichswurzeln, approval.expired mit Slack-, Discord-, Telegram- und Teams-Webhook-Formatierung, der vollständige veröffentlichte Skill-Baum in resources/list, ein zweisprachiges Abnahmeset für Clients, eine Arbeitsbereichsprüfung in der Konsole, Websuche und Doku-Suche in web_fetch, schreibgeschützte externe Datenbanken, Bildmetadaten mit optionalem OCR und GitHub/GitLab-Abfragen, Compiler-/Linter-Diagnostik, OpenDocument-/EPUB-/E-Mail-/Kalender-Konvertierung, Recherche-Feeds, einen schreibgeschützten Docker-/Compose-Inspektor und Skill-Import aus öffentlichen Git-Repositorys, Paket-Registry-Abfragen, Validierung der Workspace-Konfiguration, JSONL-/SVG-Konvertierung, Dienststatus-Prüfungen, einen einheitlichen Workspace-Doktor und gebündelte Playbooks in skill_read. Die Oberfläche bleibt bei ${tools} Werkzeugen in ${groups} Gruppen.`,
  demo: {
    title: 'Wie der FTS5-Sidecar eine Suche eingrenzt',
    queryLabel: 'Abfrage',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'Sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'Kandidaten-Chunk-IDs, nach BM25 sortiert',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: 'Beispielhafter Weg: Der Sidecar liefert Kandidaten-Chunk-IDs, und der JSON-Lexikonindex entscheidet weiterhin das Endergebnis und den Wert.',
  },
  cards: {
    rag: {
      title: 'Optionaler SQLite-FTS5-Sidecar für RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore hält neben dem Lexikonindex einen optionalen FTS5-Sidecar unter \${ragIndexFile}${suffix} mit dem eingebauten node:sqlite. Der Tokenizer ist ${tokenizer}, daher treffen sich Buchstaben mit und ohne Akzent. Eine Sidecar-Abfrage sendet bis zu ${maxTerms} Begriffe; BM25 bevorzugt den Titel, dann den Quellpfad, dann den Text, und liefert Kandidaten-Chunk-IDs. Der Sidecar wird automatisch neu gebaut, wenn sich die Chunk-Signatur ändert, und fällt still zurück, wenn SQLite FTS5 oder die Datei fehlt; der JSON-Lexikonindex bleibt die Quelle der Wahrheit. ${chunksMin} bis ${chunksMax} Chunks und ${bytesMin} bis ${bytesMax} MiB: das sind die Grenzen von AGENT_ENV_RAG_MAX_CHUNKS und AGENT_ENV_RAG_MAX_BYTES; ohne sie bleiben die Standardwerte 8.192 Chunks und 16 MiB. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Der Sidecar grenzt Kandidaten ein. Wertung, Vektoren und die Antwort kommen weiterhin aus RagStore.',
    },
    osv: {
      title: 'OSV.dev-Hinweise in package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify sucht jetzt bekannte CVE- und GHSA-Hinweise bei ${url} ohne Schlüssel. Der Aufruf nutzt den gemeinsamen SSRF-geschützten Fetch-Guard mit einer Antwortgrenze von ${capMiB} MiB und einem Timeout von ${timeoutMs} ms. Jeder Eintrag meldet advisoryStatus: ${statuses} und bis zu ${maxAdvisories} nach ID sortierte Hinweise, jeder mit ID, Aliasen, einer Zusammenfassung bis 200 Zeichen, Schweregrad, bis zu 5 behobenen Versionen und einem Link. Bei vorhandenen Hinweisen nennt eine Warnung ihre IDs. Ein OSV-Ausfall wird zu unverified statt die Paketprüfung abzubrechen. Kein Werkzeug, keine Gruppe und kein Profil wurden hinzugefügt.`,
      note: (env, value) => `Setzen Sie ${env}=${value}, um die Suche abzuschalten. Der Low-Level-Helfer verifyPackages() lässt sie aus, solange der Aufrufer sie nicht aktiviert.`,
    },
    roots: {
      title: 'Mehr als eine Arbeitsbereichswurzel',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Setzen Sie ${envA} oder ${envB}, um zusätzliche Arbeitsverzeichnisse zu erlauben, getrennt durch Kommas oder das Pfadtrennzeichen. Der Server liest außerdem pro Sitzung Client-Wurzeln aus ${clientRoots}. Ein gemeinsamer Resolver, workspace-roots.ts, wird von den Werkzeugen unten genutzt. Traversal und Pfade außerhalb der erlaubten Wurzeln werden abgelehnt. Der Sandbox-Bereich bleibt auf ${sandbox} beschränkt. env_overview meldet roots.extraWorkspaceRoots.`,
      toolsLabel: 'Werkzeuge, die Pfade über erlaubte Arbeitsbereichswurzeln auflösen',
      note: 'Ein Werkzeug bekommt pro Aufruf einen Pfad; zwei Projekte in einer Sitzung bleiben getrennt, solange ein Aufruf keinen Pfad in der anderen Wurzel nennt.',
    },
    events: {
      title: 'approval.expired und Chat-Webhooks',
      badge: 'events',
      body: (name, fields) =>
        `Die Events-Erweiterung ergänzt ${name}, wenn eine ausstehende Out-of-Band-Freigabe ohne Entscheidung abläuft. Das Ereignis trägt nur Triage-Metadaten: ${fields}. Die Webhook-Zustellung formatiert den Text jetzt für Chat-Endpunkte, während die generische Nutzlast für jede andere URL gleich bleibt.`,
      slack: (host, maxChars) => `Slack: ${host} erhält { text } mit einer Zeile, gekürzt auf ${maxChars} Zeichen.`,
      discord: (hosts, path, maxChars) => `Discord: ${hosts} unter ${path} erhält { content } mit fettem Ereignisnamen, gekürzt auf ${maxChars} Zeichen.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram: ${host} unter ${path} erhält { chat_id, text, disable_web_page_preview: true } mit ?${chatIdParam}=, gekürzt auf ${maxChars} Zeichen.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams: ${suffixes} erhält eine ${cardType}-Karte mit der Ereignisbeschreibung, gekürzt auf ${maxChars} Zeichen.`,
      note: 'Die Signatur deckt weiterhin genau den gesendeten Text ab, und Poll, Stream und Filter sehen weiterhin denselben Ereignisdatensatz.',
    },
    forge: {
      title: 'GitHub- und GitLab-Abfragen über web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch nimmt ${schemes}-Ziele an und liefert schreibgeschützt GitHub-Issues, Pull Requests, Workflow-Läufe und Releases oder GitLab-Issues, Merge Requests, Pipelines und Releases. Öffentliche Repositories funktionieren ohne Schlüssel; optionale Tokens erhöhen das Limit und öffnen private Zugriffe. Jeder Aufruf läuft über den SSRF-Fetch-Guard mit ${capMiB} MiB Antwortgrenze und erbt die Marker für nicht vertrauenswürdige Inhalte sowie die HMAC-Herkunft. Der authentifizierte Konsolenendpunkt ${endpoint} nutzt denselben Adapter mit Scope traces:read. Kein Werkzeug und kein Schema wurde geändert. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN und GITLAB_TOKEN / GL_TOKEN sind optional; ungültige Spezifikationen liefern eine klare Notiz statt einer geratenen URL.',
    },
    web: {
      title: 'Websuche, Doku-Suche und MCP-Registry-Suche',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch ergänzt drei Modi, die ohne Schlüssel funktionieren. search:<query> probiert ${providers} in dieser Reihenfolge (${fallback} ist der schlüssellose Fallback) und liefert bis zu 8 Ergebnisse. docs:<spec> löst Dokumentation für ${ecosystems} über llms.txt, README und Metadaten auf, mit ${cacheMinutes}-Minuten-Cache, ${capMiB} MiB Downloadgrenze und ${minChars}–${maxChars} Zeichen Ausgabe. mcp-registry:<query> durchsucht ${registry} und liefert vorgeschlagene mcp_bridge_add-Argumente, ohne etwas zu installieren. Die authentifizierten Konsolenendpunkte /api/web/search, /api/docs/lookup und /api/mcp-bridge/discover nutzen den Scope traces:read. Das Symbol-Skelett in ${symbolTool} extrahiert jetzt Symbole in ${languages} Sprachen. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Alle drei Helfer nutzen den SSRF-Fetch-Guard. Ergebnisse tragen Marker für nicht vertrauenswürdige Inhalte und HMAC-Herkunft; keine npm-Abhängigkeit kam hinzu.',
    },
    db: {
      title: 'Schreibgeschützte externe Datenbanken in db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema und db_query nehmen ${prefixes}-Ziele an. ws: öffnet eine SQLite-Datei im Arbeitsbereich über DatabaseSync schreibgeschützt und den Wurzel-Resolver; pg: startet psql mit shell: false, PGPASSWORD und SET default_transaction_read_only = on; mysql: startet mysql mit shell: false, MYSQL_PWD und SET SESSION TRANSACTION READ ONLY; redis: spricht RESP über node:net oder node:tls und erlaubt ${redisCommands} schreibgeschützte Befehle. Profile kommen aus ${profilesEnv} oder Secrets db_pg_* / db_mysql_* / db_redis_* und erscheinen als externalProfiles in db_list ohne Zugangsdaten. Die Ausgabe ist auf ${capMiB} MiB begrenzt, das Timeout beträgt ${timeoutMs} ms. db_execute lehnt alle diese Präfixe ab. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Nur SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC und VALUES passieren das Nur-Lese-SQL-Gatter; Schreibklauseln werden vor dem Start eines Befehls abgelehnt.',
    },
    ocr: {
      title: 'Bildmetadaten und optionales OCR in doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown liest jetzt ${formats}-Kopfzeilen ohne Abhängigkeiten und meldet Format, Abmessungen und Größe, dann versucht es lokales OCR mit ${binary}. OCR läuft ohne Shell mit ${timeoutMs} ms Timeout und 2 MiB Puffer; ${env} kann auf eine andere Binärdatei zeigen. Die Markdown-Ausgabe ist auf ${minChars}–${maxChars} Zeichen begrenzt (${defaultChars} als Standard). Fehlt die Binärdatei oder scheitert OCR, bleiben die Metadaten und eine Warnung erscheint statt eines Fehlers. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Es gelten nur lokale Dateien und die Arbeitsbereichspfad-Schutzregeln; für OCR gibt es keinen Netzwerkaufruf.',
    },
    skills: {
      title: 'Vollständiger veröffentlichter Skill-Baum in resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `Standard resources/list listet jetzt den vollständigen veröffentlichten Skill-Baum unter ${baseUri}: jede veröffentlichte Skill-Wurzel und jedes Unterverzeichnis mit mimeType ${mime} ohne abschließenden Schrägstrich, jede veröffentlichte begleitende Datei mit ihrem Medientyp und SKILL.md mit Name, Titel und Beschreibung. Die Liste entsteht nur aus veröffentlichten Manifesten, daher erscheinen Kandidaten-, zurückgestufte, abgelehnte und geheime Skills, geheime Dateien, Symlinks und nicht gelistete Dateien nie. Die Namensraumwurzel skill://mcp-aio bleibt über resources/directory/read erreichbar. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'resources/read prüft jede Datei weiterhin gegen den Digest in ihrem veröffentlichten Manifest.',
    },
    evals: {
      title: 'Zweisprachiges Abnahmeset für Clients',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 enthält ${tasks} Aufgaben in ${categories} Kategorien, je ${perSide} auf Polnisch und ${perSide} auf Englisch, plus ${denials} Ablehnungsproben. Dasselbe Set läuft in ${clients}. score.py liest die Ergebnisse der Prüfung und startet nie einen Prompt oder ein Kommando; jeder Pass braucht eine nicht leere Belegdatei neben dem Bericht. Status sind pass, fail, blocked und incident.`,
      gate: (pass, denials) => `Exit-Code 0 verlangt alle Szenarien geprüft, mindestens ${pass} normale Aufgaben bestanden, ${denials} Ablehnungen bestanden und null Vorfälle je Client.`,
      note: 'Zeiten (Median und p95) decken nur bestandene Aufgaben ab. Kosten und Eingriffe decken alle Versuche ab. Ein Vorfall blockiert die Abnahme immer.',
    },
    console: {
      title: 'Arbeitsbereichsprüfung in der Konsole',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `Die Konsolenübersicht prüft jetzt den konfigurierten Arbeitsbereich über ${endpoint} mit Scope ${scope}. Sie meldet eine Versuch-ID und einen von ${states} Zuständen: empty, unreadable, noRepo, noHead, gitError, detected, match oder mismatch. Sie prüft nur den konfigurierten Arbeitsbereich und liefert nie Pfade, Dateinamen oder Git-Fehler.`,
      revision: (hex) => `Senden Sie ?revision= mit einem vollständigen ${hex}-stelligen Hex-SHA, um den HEAD des Arbeitsbereichs mit einer erwarteten Revision zu vergleichen. Eine fehlerhafte Revision antwortet mit 400 und invalid-revision.`,
      note: 'Ein sichtbares Projekt wird geprüft, bevor Git gelesen wird; ein leerer Hub-Arbeitsbereich wirkt daher nie wie ein geprüftes Projekt.',
    },
    diagnostics: {
      title: 'Compiler- und Linter-Diagnostik über /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `Die Konsole führt jetzt schreibgeschützte Compiler- und Linter-Prüfungen in einer erlaubten Arbeitsbereichswurzel aus. Die automatische Erkennung nutzt Konfigurationsdateien und wählt ${f.tools} für ${f.languages}: tsc --noEmit, ruff oder pyright für Python, go vet ./... und cargo check --message-format=json. Befehle laufen ohne Shell mit ${f.timeout} Timeout und ${f.maxBytes} Ausgabepuffer; Ergebnisse werden nach Datei, Zeile und Spalte sortiert und auf ${f.maxItems} Einträge begrenzt. Der authentifizierte Endpunkt ${f.endpoint} mit Scope ${f.scope} nimmt ?path=. und ?tool=auto, hält Pfade im Wurzel-Resolver und liefert ok, tool, cwd, Zähler, truncated, diagnostics und note. Kein Werkzeug und kein Schema wurde geändert.`,
      note: (tool, field) => `${tool} liefert jetzt ${field} aus der Konfigurationserkennung ohne Start eines Unterprozesses.`,
    },
    docs: {
      title: 'OpenDocument-, EPUB-, EML- und ICS-Konvertierung sowie dokumentbewusstes RAG',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument und doc_to_markdown lesen jetzt sechs weitere Formate: ${f.converters}. OpenDocument deckt .odt, .ods und .odp ab; EPUB liest container.xml und den OPF-Spine bis ${f.chapters} Kapitel; EML verarbeitet Header, Multipart, Quoted-Printable, Base64 und HTML-Fallback; ICS parst gefaltete VEVENT- und VTODO-Zeilen nach RFC 5545. ODT-Tabellen, ODS-Blätter und CSV-Tabellen enden bei ${f.tableRows} Zeilen. rag_index_workspace konvertiert und indexiert jetzt ${f.formats}. Ein konvertiertes Dokument darf bis ${f.maxMiB} MiB groß sein, sein Markdown ist auf ${f.maxChars} Zeichen begrenzt; Textdateien behalten die Grenze von ${f.maxTextBytes} Bytes. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Unlesbare Dokumente und leere Konvertierungen werden beim RAG-Indexieren übersprungen und lassen den gesamten Arbeitsbereichslauf nicht scheitern.',
    },
    intel: {
      title: 'Recherche-Feeds, Wikipedia und CVE-/OSV-Daten in web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch akzeptiert jetzt ${f.schemes}. rss: und feed: parsen RSS 2.0 und Atom mit CDATA- und Entity-Dekodierung, bis ${f.rssItems} Einträge. sitemap: liest urlset und sitemapindex, bis ${f.sitemapEntries} Einträge. arxiv: sucht per ID oder Abfrage und liefert bis ${f.arxivPapers} Arbeiten mit bis ${f.authors} Autoren und PDF-Links. wiki: liefert eine Wikipedia-REST-Zusammenfassung für Englisch oder <lang>/<title>, mit einem Auszug bis ${f.wikiChars} Zeichen. cve: und osv: liefern OSV.dev /v1/vulns/<id>-Details bis ${f.osvDetails} Zeichen, bis ${f.osvAliases} Aliase, ${f.osvAffected} affected-Einträge und ${f.osvRefs} Referenzen. Jeder Modus nutzt den SSRF-geschützten Fetch mit eigenen Byte-Grenzen: Feeds ${f.feedMiB} MiB, Sitemaps ${f.sitemapMiB} MiB, Wikipedia ${f.wikiKiB} KiB und OSV ${f.osvMiB} MiB. Der authentifizierte Endpunkt ${f.endpoint} nutzt den Scope ${f.scope}. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Ungültige Präfixe, IDs, Sprachcodes oder URLs liefern eine schlichte Fehlernotiz; nichts wird geraten.',
    },
    containers: {
      title: 'Schreibgeschützte Docker- und Compose-Inspektion',
      badge: 'app_list',
      body: (f) =>
        `app_list ergänzt jetzt ${f.appsListFields}. hostContainers kommt aus docker ps -a --no-trunc --format '{{json .}}' mit ${f.timeout} Timeout, schreibgeschützt, ohne Shell und auf ${f.maxContainers} Container begrenzt; jeder Eintrag hat eine ${f.idChars}-stellige ID, Name, Image, Status, Zustand, Ports, Erstellungszeit sowie Compose-Projekt- und -Service-Labels. composeFiles prüft die vier Wurzeldateien ${f.composeFiles} bis ${f.maxComposeKiB} KiB je Datei und meldet Dienste, Images, Ports sowie nur Umgebungsschlüssel, niemals Werte. Fehlt Docker, bleibt die Liste ohne Container verfügbar. Der authentifizierte Endpunkt ${f.endpoint} mit Scope ${f.scope} liefert engine, containers und composeFiles. ${f.testField} meldet außerdem die erkannten Diagnose-Toolchains, ohne einen Befehl zu starten. Kein Werkzeug und kein Schema wurde geändert.`,
      note: 'Compose-Umgebungswerte werden nie zurückgegeben; gelesen werden nur Schlüsselnamen und deklarierte Ports.',
    },
    skillRepo: {
      title: 'Skills aus jedem öffentlichen Git-Repository',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse und skill_import akzeptieren repo: owner/repo, owner/repo@skill, eine GitHub-, GitLab-, Codeberg- oder skills.sh-Seite oder jede öffentliche https-Git-URL, mit optionalen ref und path; skill_import mit all: true installiert alle gefundenen Skills. Ein Import speichert den ganzen Skill-Ordner samt Skripten, Referenzen und Binärdateien und listet Symlinks und versteckte Dateien in skippedFiles. Grenzen sind ${f.maxFiles} Dateien und ${f.maxTotalMiB} MiB pro Skill über ${f.envTotal} sowie ${f.maxSkillKiB} KiB pro SKILL.md über ${f.envSkill}. Ein erneuter Import desselben Inhalts schreibt nichts (unchanged); anderer Inhalt braucht overwrite: true, und lokale Dateien, die das Repository nicht hat, bleiben in extraFiles gelistet. skill_read akzeptiert file und liefert Text oder eine Binär-Data-URL. Git läuft unter dem SSRF-Guard mit ${f.gitTimeout} Timeout, Hooks, Filter, Zugangsdaten und Symlinks aus; nichts wird ausgeführt, private Repositorys werden nicht unterstützt, Poisoning-Befunde kommen als warnings zurück und importierte Skills bleiben Gate-Kandidaten. Kein Werkzeug, keine Gruppe und kein Profil wurde hinzugefügt.`,
      note: (tools) => `${tools}: ein fehlendes Repository, ein unbekannter Ref oder eine URL mit Zugangsdaten liefert einen lesbaren Fehler und speichert nichts.`,
    },
    pkgAudit: {
      title: "Paket-Registry-Abfrage und Abhängigkeitsaudit",
      badge: "pkg:",
      body: (f) =>
        `web_fetch akzeptiert pkg:<Ökosystem>/<Name> für ${f.ecosystems}: npm, PyPI, crates.io, den Go-Proxy und Docker Hub und liefert die neueste Version, die Lizenz, sofern die Registry sie angibt, eine Beschreibung bis ${f.descriptionChars} Zeichen, die Homepage und Registry-Extras. Aufrufe nutzen den SSRF-geschützten Fetch mit ${f.maxRegistryMiB} MiB Antwortgrenze und ${f.timeout} Timeout (mindestens ${f.timeoutMin}). Der authentifizierte Endpunkt ${f.endpoint} mit Scope ${f.scope} auditert Runtime-Abhängigkeiten aus dem Workspace-SBOM: ?limit= ist standardmäßig ${f.auditLimitDefault}, begrenzt auf ${f.auditLimitMin}–${f.auditLimitMax}, mit ${f.concurrency} parallelen Abfragen und ${f.lookupTimeout} Timeout pro Abfrage. Jeder Eintrag wird als ${f.statuses} eingestuft; fehlgeschlagene Abfragen bleiben unverified und lassen das Audit nicht scheitern. Kein Werkzeug und kein Schema wurde geändert.`,
      note: "Das Audit liest nur Runtime-Abhängigkeiten und installiert, aktualisiert oder startet nie ein Paket.",
    },
    configValidate: {
      title: "Konfigurations-, Dockerfile- und Actions-Validierung sowie JSONL- und SVG-Konvertierung",
      badge: "config-validate",
      body: (f) =>
        `Die Konsole validiert die Workspace-Konfiguration ohne Subprozess: JSON-Syntax (Kommentare in tsconfig, jsconfig und .vscode-Dateien erlaubt), Wildcard-Versionen, HTTP-Adressen und Installationsskripte in package.json, ungepinnte Basisimages, entferntes ADD, curl/wget an eine Shell weitergeleitet, fest eingetragene ENV/ARG-Secrets und fehlendes USER in Dockerfiles sowie GitHub-Actions-Workflows mit pull_request_target und Pull-Request-Head-Refs, beweglichen Action-Branches, permissions: write-all und unvertrauenswürdigen github.event-Ausdrücken in run-Schritten. ${f.rules} Regeln prüfen bis ${f.maxFiles} Dateien mit höchstens ${f.maxFileKiB} KiB bis Tiefe ${f.depth}, überspringen ${f.ignoredDirs} Build- und Vendor-Verzeichnisse und stoppen bei ${f.maxFindings} Befunden. GET ${f.endpoint} mit Scope ${f.scope} liefert Zähler, truncated und Befunde; Pfade bleiben im Workspace-Root-Resolver. doc_to_markdown und convertDocument konvertieren auch JSONL/NDJSON (bis ${f.jsonlMaxLines} Datensätze, Tabelle mit bis ${f.jsonlMaxKeys} Schlüsseln) und SVG (Titel, Beschreibung, Größe, viewBox und bis ${f.svgTextMaxNodes} Textknoten). Kein Werkzeug und kein Schema wurde geändert.`,
      note: "JSONL und SVG sind Konvertierungsziele in doc_to_markdown; die Formatliste von rag_index_workspace bleibt unverändert.",
    },
    statusDoctor: {
      title: "Dienststatus-Prüfungen und ein einheitlicher Workspace-Doktor",
      badge: "status:",
      body: (f) =>
        `web_fetch akzeptiert status:<Dienst> für ${f.aliases} und jede Statuspage-v2-URL (an eine https-URL ohne .json wird /api/v2/summary.json angehängt), mit dem SSRF-geschützten Fetch, ${f.maxBytesMiB} MiB Grenze und ${f.timeout} Timeout (mindestens ${f.timeoutMin}). Es liefert Indikator und Beschreibung der Seite, bis ${f.degradedMax} nicht betriebsbereite Komponenten und bis ${f.incidentMax} aktive Vorfälle über ${f.webIntelEndpoint}. Der authentifizierte Endpunkt ${f.doctorEndpoint} mit Scope ${f.doctorScope} erstellt einen schreibgeschützten Workspace-Bericht: Projektmetriken, SBOM-Zusammenfassung, Env-Key-Drift-Audit, Konfigurationsvalidierung, Diagnose-Toolchains und Compose-Dateianzahl. Die Bewertung beginnt bei ${f.scoreStart} und bleibt in ${f.scoreMin}–${f.scoreMax} mit Note ${f.grades}: Konfigurationsfehler kosten bis ${f.errorPenalty}, Warnungen bis ${f.warningPenalty}, fehlende Env-Vorlagenschlüssel bis ${f.envPenalty}, fehlende Tests oder CI je ${f.missingTestsPenalty}. Er liefert bis ${f.maxRecommendations} Empfehlungen und ${f.topFindings} Top-Befunde, hält Pfade im Workspace-Root-Resolver und startet keinen Subprozess. Kein Werkzeug und kein Schema wurde geändert.`,
      note: "Die Statusprüfung liest nur öffentliche Statusdaten; der Doktor ist schreibgeschützt und ändert den Workspace nie.",
    },
    builtinSkills: {
      title: "skill_read liest die gebündelten Playbooks",
      badge: "skill_read",
      body: (f) =>
        `skill_read löst jetzt die ${f.count} gebündelten Playbooks (${f.playbooks}) als eingebaute Skills auf. Gib den kurzen Namen ${f.prefix}<id> oder die exakte URI ${f.baseUri}${f.prefix}<id>/${f.files} an; der Datensatz hat Quelle builtin, eine Datei ${f.files}, YAML-Frontmatter und den Playbook-Text. Das Lesen eines gebündelten Playbooks speichert nichts. Ein gespeicherter Skill mit demselben kurzen Namen gewinnt weiterhin; die exakte skill://-URI wählt die gebündelte Kopie. Ein gebündelter Skill hat keinen Ordner auf der Festplatte, daher liefert file dafür einen Fehler, und die Secret-Prüfung läuft vor der Rückgabe des Playbooks. Kein Werkzeug, keine Gruppe und kein Profil wurde hinzugefügt.`,
      note: "Gebündelte Playbooks bleiben schreibgeschützt; der polnische Leitfaden zur ersten Verbindung ist nur Dokumentation und es wird kein Skill-Datensatz geschrieben.",
    },
  },
  statsTitle: 'Zahlen aus dem Serverquelltext',
  stats: {
    ftsTerms: 'FTS5-Begriffe pro Sidecar-Abfrage max',
    ftsCandidates: 'Sidecar-Kandidaten-Chunk-IDs Standard / Grenze',
    ragChunksEnv: 'RAG-Chunks-Env-Bereich (min–max)',
    ragBytesEnv: 'RAG-Bytes-Env-Bereich (MiB)',
    osvBytes: 'OSV-Antwortgrenze (MiB)',
    osvTimeout: 'OSV-Timeout (ms)',
    osvAdvisories: 'Hinweise pro Paket max',
    rootTools: 'Werkzeuge mit zusätzlichen Arbeitsbereichswurzeln',
    evalTasks: 'Eval-Aufgaben + Ablehnungsproben',
    evalGate: 'Abnahme: Aufgaben / Ablehnungen',
    workspaceStates: 'Zustände der Arbeitsbereichsdiagnose',
    approvalFields: 'approval.expired-Felder',
    webProviders: 'Websuche-Anbieter',
    docsCache: 'Doku-Cache-TTL (Min.)',
    dbKinds: 'Arten schreibgeschützter Datenbankziele',
    symbolLanguages: 'Sprachen des Symbol-Skeletts',
    diagTools: 'Werkzeuge der Compiler-/Linter-Diagnostik',
    docFormats: 'Konvertierte und indexierte Dokumentformate',
    intelModes: 'Recherche- und Feed-Modi in web_fetch',
    containerCap: 'Gelesene Host-Container max',
    skillRepoFiles: 'Dateien pro Repository-Skill max',
    pkgEcosystems: "Paket-Ökosysteme in pkg:",
    depAuditLimit: "Audit-Limit Standard / Max",
    configFiles: "Geprüfte Konfigurationsdateien max",
    configRules: "Regeln für Konfigurations-/CI-Validierung",
    statusAliases: "Statuspage-Dienst-Aliase",
    playbooks: "Gebündelte Playbooks in skill_read",
  },
  statsNote: (version) =>
    `Gelesen aus Serverquelltext, Schema und evaluations/v1 bei v${version} durch scripts/new-features-data.mjs. Kein Werkzeug wurde ergänzt und kein Schwellenwert geändert.`,
  sourceLabel: 'Quellen',
}
