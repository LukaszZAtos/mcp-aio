import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesDe: NewFeaturesCopy = {
  eyebrow: 'Neu im Server',
  title: 'Suche, Arbeitsbereiche, Hinweise und Freigaben',
  sub: (version, tools, groups) =>
    `Die Serveränderungen im Dezember bei v${version}: ein optionaler SQLite-FTS5-RAG-Sidecar, OSV.dev-Hinweise in package_verify, zusätzliche Arbeitsbereichswurzeln, approval.expired mit Slack-, Discord-, Telegram- und Teams-Webhook-Formatierung, der vollständige veröffentlichte Skill-Baum in resources/list, ein zweisprachiges Abnahmeset für Clients, eine Arbeitsbereichsprüfung in der Konsole, Websuche und Doku-Suche in web_fetch, schreibgeschützte externe Datenbanken, Bildmetadaten mit optionalem OCR und GitHub/GitLab-Abfragen. Die Oberfläche bleibt bei ${tools} Werkzeugen in ${groups} Gruppen.`,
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
  },
  statsNote: (version) =>
    `Gelesen aus Serverquelltext, Schema und evaluations/v1 bei v${version} durch scripts/new-features-data.mjs. Kein Werkzeug wurde ergänzt und kein Schwellenwert geändert.`,
  sourceLabel: 'Quellen',
}
