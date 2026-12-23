/*
  Die deutsche Fassung des englischen Katalogs. Gleiche Form, per `Copy`
  geprüft und nur geladen, wenn Deutsch gewählt ist.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import type { Copy } from './en'
import { shellDe } from './shell/de'
/* Nav copy lives in ./shell/de.ts so the first load stays small; its entries keep the same shape, e.g. { id: 'start', label: ... }. */

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const pct = (value: number, digits = 1) => `${fmt(value, digits)} %`
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = '15. Dez. 2026'
export const de: Copy = {
  ...shellDe,
  cost: {
    heading: {
      eyebrow: 'Warum es sich lohnt',
      title: 'Die meiste Agentenzeit geht für vier Kostenarten verloren',
      sub: 'Zeit, Geld, Kontext und Risiko: jedes gemessen, keines bloß behauptet.',
    },
    cards: [
      {
        kicker: 'Zeit',
        title: 'Wissen, das nie bei null beginnt',
        body: 'Gedächtnis, Skills, Ziele, der gemeinsame Plan und Übergaben liegen in einem Ordner. Eine neue Sitzung liest das Briefing und macht dort weiter, wo die letzte aufgehört hat, statt das Projekt neu zu entdecken.',
        points: [
          'Ein Briefing eröffnet eine Sitzung mit Wurzeln, Plan, Geheimnisnamen, den neuesten Übergaben und den zum Ziel passenden Erinnerungen.',
          'Skills sind einmal gespeicherte Verfahren mit Versionen, Diffs und Rollback: Der nächste Agent liest die Schritte, statt sie herzuleiten.',
          'Zwei Agenten im selben Ordner teilen dasselbe Wissen, mit Zuordnung je Schreibvorgang und Pfad-Leases statt Kollisionen.',
          'Eine Übergabe mit erledigt, weiter und Blockern ist die günstigste Fortsetzung, die es gibt.',
        ],
      },
      {
        kicker: 'Geld',
        title: 'Weniger Modellkosten pro erledigter Aufgabe',
        body: `Jeder Aufruf wird mit seiner Größe und den geschätzten Kosten verfolgt, ein Budget-Werkzeug prognostiziert die nächsten 14 Tage, und ${FACTS.profiles} Client-Profile zeigen nur die Gruppen, die eine Sitzung braucht. Die Assistenzwerkzeuge erledigen fünf Aufgaben ganz ohne Schlüssel und ohne Netzwerk.`,
        points: [
          `Das Gateway-Profil hält ${MEASURED.manifest.gateway.tools} Werkzeuge im Kontext: ${fmt(MEASURED.manifest.gateway.tokens)} Tokens gegenüber ${fmt(MEASURED.manifest.full.tokens)} für full, ${gatewaySavedPct} % weniger Schema-Tokens pro Zug.`,
          'Profilgetrimmte Kataloge von gateway bis full: Eine Coding-Sitzung bezahlt keine Gruppen, die sie nicht aufrufen kann.',
          'Fünf lokale Assistenzwerkzeuge — Zusammenfassung, Diff-Review, Commit-Nachricht, Fehlererklärung, Changelog — versenden nichts und kosten nichts.',
          'Ein Prozess auf Ihrem Rechner ersetzt einen bezahlten Platz für Gedächtnis, Hosting, Vorschauen und eine Statusseite.',
        ],
      },
      {
        kicker: 'Ressourcen',
        title: 'Das strengste Kontextbudget, das Sie durchsetzen können',
        body: 'Ein Kontextfenster ist das Seltenste, was ein Agent ausgibt, und jedes Ergebnis wird in jedem späteren Zug erneut bezahlt. Werkzeuge deckeln jede Ausgabe, das Trace-Log erfasst die Kosten, und die Budget-Werkzeuge machen aus Ausgaben eine Prognose.',
        points: [
          'Jedes Werkzeugergebnis wird gedeckelt, Anfang und Ende bleiben erhalten, damit ein unkontrolliertes Log kein Fenster füllt.',
          'usage_report und trace_analyze nennen die schwersten Aufrufe, die wiederholten Aufrufe und die Tokens, die sie verschwendet haben.',
          'Prozesslogs sind ein Ring mit Versatzcursor, sodass ein zweiter Lesevorgang anhängt statt zu wiederholen.',
          'Hintergrundarbeit ist begrenzt: Prozesse, Logzeichen und beendete Einträge haben alle ein Limit.',
        ],
      },
      {
        kicker: 'Risiko',
        title: 'Weniger Schlüssel, weniger Kopien, weniger Unfälle',
        body: 'Schlüssel bleiben verschlüsselt und erreichen das Modell nie. Dateien bleiben im Arbeitsbereich. Schreibvorgänge sind atomar. Ein gefilterter Ausgang redigiert gespeicherte Werte aus Ergebnissen, Prompts, Traces, Logs und API-Antworten gleichermaßen.',
        points: [
          'AES-256-GCM im Ruhezustand; secret_list antwortet nur mit Namen und Längen.',
          '{{secret:name}} wird im Prozess ausgetauscht, sodass ein API-Schlüssel nie in einem Prompt steht.',
          'Pfade werden innerhalb ihrer Wurzel aufgelöst: absolute Pfade, ..-Ausbrüche und Symlinks werden abgelehnt.',
          'Richtlinienregeln und das Zustimmungsgate stellen eine menschliche Entscheidung vor einen riskanten Aufruf.',
        ],
      },
    ],
    stats: [
      { value: `${FACTS.groups}`, label: 'Gruppen, die Sie ausblenden können', note: 'Ein Profil zeigt nur die Gruppen, die eine Sitzung braucht.' },
      { value: `${FACTS.profiles}`, label: 'Client-Profile', note: 'gateway, minimal, coding, orchestrator, research, ops und full.' },
      { value: pct(gatewaySavedPct, 0), label: 'weniger Schema pro Zug', note: 'Das Gateway-Profil hält seinen Gateway-Werkzeugsatz im Kontext statt des Katalogs.' },
    ],
    filter: {
      title: 'Den Katalog vor dem ersten Zug kürzen',
      body: 'Werkzeugdefinitionen werden bei jeder Verbindung bezahlt, bevor das Modell die Aufgabe liest. Ein Profil wählt die Gruppen, die ein Client braucht: Cursor und Claude Code können das Coding-Profil nutzen, ein Research-Agent das Research-Profil, und das Gateway-Profil stellt vier Meta-Werkzeuge (tool_search, tool_describe, tool_dispatch, code_mode_exec) plus submit_feedback vor den Rest.',
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'Eine Coding-Sitzung bezahlt Coding-Gruppen, nicht den ganzen Katalog.',
    },
    advice: {
      title: 'Was die Budget-Werkzeuge dem Agenten sagen',
      items: [
        'budget_status zeigt Ausgaben gegen das Limit, und budget_forecast prognostiziert die nächsten 14 Tage aus Verlauf und geplanten Aufgaben.',
        'usage_report nennt die schwersten Aufrufe, die wiederholten Aufrufe und die Tokens, die sie verschwendet haben.',
        'trace_analyze macht aus Latenz, Fehlern und Tokenverbrauch eine Tabelle pro Werkzeug.',
        'route_report zeigt, welches Modell welche Aufgabe bearbeitet hat und was die günstigere Route gekostet hätte.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Gateway', blurb: `${MEASURED.manifest.gateway.tools} Gateway-Werkzeuge im Kontext, der ganze Katalog hinter tool_search.` },
    minimal: { label: 'Minimal', blurb: 'Gedächtnis, Skills, Umgebung und Quellen. Das kleinste Schema, das sich lohnt.' },
    coding: { label: 'Coding', blurb: `Dateien, Git, Test, Sandbox, Gedächtnis, Skills und Artefakte: ${fmt(MEASURED.manifest.coding.tools)} Werkzeuge.` },
    orchestrator: { label: 'Orchestrator', blurb: 'Pfad-Leases, Verträge, Ziele und Übergaben für mehrere Agenten in einem Ordner.' },
    research: { label: 'Research', blurb: 'RAG, Wissensgraph, Web, HTTP, Prompts und Quellen, schreibgeschützt.' },
    ops: { label: 'Ops', blurb: 'Traces, Budget, Workflows, Automatisierungen, SQLite und die MCP-Brücke.' },
    full: { label: 'Full', blurb: 'Jede Gruppe in der Registry, ohne Filter.' },
  },
  catalogue: {
    head: {
      eyebrow: 'Der Katalog',
      title: `${FACTS.tools} Werkzeuge in ${FACTS.groups} Gruppen`,
      sub: 'Jede Gruppe, jede Zahl, jedes Client-Profil und was jedes davon vor der Aufgabe bezahlt.',
      note: `Die Registry listet ${entries} Einträge, weil drei Werkzeuge in zwei Gruppen stehen; ${FACTS.tools} ist die Zahl der verschiedenen Werkzeuge.`,
    },
    compare: {
      title: 'Derselbe Server in sieben Größen',
      sub: 'Jedes Client-Profil entscheidet, wie viel vom Katalog eine Sitzung bezahlt, bevor sie die Aufgabe liest.',
      note: `Gemessen an einer Live-tools/list auf ${MEASURED.ref}, ${date}, mit dem Server-Tokenizer gpt-tokenizer r50k_base (leichtes, lazy geladenes BPE), demselben Tokenizer wie im Trace-Log. Alle ${FACTS.profiles} Profile werden mit dem Server ausgeliefert; ein Profil filtert den Katalog, es startet keinen zweiten Server. Gateway, coding, orchestrator, ops und full dürfen schreiben; minimal und research öffnen schreibgeschützt.`,
      chartTitle: 'tools/list-Gewicht pro Profil, in geschätzten Tokens',
      logNote: 'logarithmische Skala · eine tools/list-Antwort · Quelle ·',
      tableCaption: `Werkzeuge, Gruppen und geschätzte tools/list-Tokens pro Zug für alle sieben Client-Profile, gemessen am ${date}.`,
      columns: { profile: 'Profil', tools: 'Werkzeuge', groups: 'Gruppen', tokens: 'Tokens', saved: 'Gespart' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Werkzeuggruppen durchsuchen',
    searchPlaceholder: `${FACTS.groups} Gruppen durchsuchen`,
    profileFilterAria: 'Nach Client-Profil filtern',
    all: 'Alle',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${shown} von ${groups} Gruppen · ${count} Gruppeneinträge${meta ? ` · Profil ${meta.label.toLowerCase()}, ${meta.access === 'read' ? 'schreibgeschützt' : 'Schreibzugriff'}` : ''}`,
    showAll: (groups: number) => `Alle ${groups} anzeigen`,
    noMatch: (query: string) => `Keine Gruppe passt zu „${query}“. Versuchen Sie Gedächtnis, Git, Hosting oder Audit.`,
    selection: {
      heading: 'Das richtige Werkzeug wählen',
      intro: `tool_search mit ${MEASURED.selection.queries} realistischen Befehlen (30 Polnisch, 30 Englisch), gemessen im Gateway-Profil.`,
      chartTitle: `Qualität der Werkzeugauswahl über ${MEASURED.selection.queries} Abfragen`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: pct(MEASURED.selection.top1), tone: 'brand' },
        { label: 'top-3', value: MEASURED.selection.top3, display: pct(MEASURED.selection.top3), tone: 'proof' },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: fmt(MEASURED.selection.mrr, 3), tone: 'amber' },
      ],
      note: 'MRR ist der mittlere reziproke Rang auf einer Skala von 0–1; sein Balken teilt die Achse 0–100. Quelle ·',
      tableCaption: `tool_search-Genauigkeit bei ${MEASURED.selection.queries} Abfragen, R2-Bericht, gemessen am ${date}.`,
      columns: { measure: 'Messgröße', result: 'Ergebnis' },
      rows: [
        { label: 'Top-1-Genauigkeit', value: `${pct(MEASURED.selection.top1)} (${MEASURED.selection.hitsTop1} von ${MEASURED.selection.queries})` },
        { label: 'Top-3-Genauigkeit', value: `${pct(MEASURED.selection.top3)} (${MEASURED.selection.hitsTop3} von ${MEASURED.selection.queries})` },
        { label: 'MRR', value: `${fmt(MEASURED.selection.mrr, 3)} (${fmt(MEASURED.selection.rawMrr, 4)} roh)` },
        { label: 'Abfragen ohne Ergebnis', value: String(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Zwei Grenzen, die halten',
      charsLabel: 'Zeichen pro Ergebnis',
      charsNote: `Etwa ${fmt(MEASURED.resultCap.tokens)} Tokens, ${Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100)} % eines 200k-Fensters. Anfang und Ende bleiben erhalten.`,
      groupsLabel: 'Gruppen im Coding-Profil',
      groupsNote: 'Jedes Werkzeug, das eine Coding-Sitzung nutzt, und nichts, was sie nicht aufrufen kann.',
    },
    reference: {
      linkLabel: 'Die Katalogreferenz',
      suffix: 'beschreibt jedes Werkzeug, jedes Argument und jedes Ergebnis.',
    },
    results: {
      eyebrow: 'Ergebnisse und Fehler · 0.1.64',
      title: 'Kompakte Ergebnisse, klarere Fehler',
      sub: `${RESULTS.tools} häufig genutzte Lese- und Listenwerkzeuge liefern standardmäßig kompakte Entscheidungszeilen. Die Ergebnis-Tokens sinken um ${pct(RESULTS.reductionPct)}, von ${fmt(RESULTS.fullTokens)} auf ${fmt(RESULTS.compactTokens)}, und detail: "full" liefert weiterhin die vollständige Nutzlast.`,
      statValue: pct(RESULTS.reductionPct),
      statLabel: 'weniger Ergebnis-Tokens',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} Tokens über ${RESULTS.tools} Lese-/Listenwerkzeuge.`,
      points: [
        {
          title: 'Kompakte Zeilen standardmäßig, vollständig auf Anfrage',
          body: 'Elf Lese-/Listenwerkzeuge behalten stabile IDs sowie Name/Titel und Status in jeder Zeile; detail: "full" liefert die bisherige vollständige Nutzlast.',
        },
        {
          title: 'Fehler tragen einen Hinweis',
          body: 'Jeder Fehler behält seinen Code und ergänzt einen Hinweis mit dem Reparaturschritt; die Schemavalidierung nennt Feld, Typ und erlaubte Werte.',
        },
        {
          title: 'Elicitation fragt nach einem fehlenden Parameter',
          body: 'Ein Client mit der Elicitation-Fähigkeit, der einen erforderlichen Leseparameter auslässt, erhält ein input_required-Formular (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name); andere Clients behalten den INVALID_ARGUMENTS-Fehler mit Hinweis.',
        },
        {
          title: 'Cursor-Paginierung',
          body: 'Listenwerkzeuge akzeptieren cursor und limit und liefern ein nextCursor auf oberster Ebene (null auf der letzten Seite) plus ein gemeinsames pagination-Objekt; das alte offset und limit funktionieren weiter.',
        },
      ],
      chartTitle: `Ergebnis-Tokens über ${RESULTS.tools} Lese-/Listenwerkzeuge: vollständige Nutzlast vs. kompakter Standard`,
      chartNote: `geschätzte Tokens, ceil(chars / 4) · Quelle · console/docs/proof-agent-ux/results.md · results.json · ${date}`,
      bars: [
        { label: 'Vollständig', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' },
        { label: 'Kompakt', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' },
      ],
      tableCaption: `Ergebnis-Tokens für die ${RESULTS.tools} gemessenen Lese-/Listenwerkzeuge, vollständige Nutzlast vs. kompakter Standard, gemessen am ${date}.`,
      rows: [
        { label: 'Gemessene Lese-/Listenwerkzeuge', value: String(RESULTS.tools) },
        { label: 'Tokens der vollständigen Nutzlast', value: fmt(RESULTS.fullTokens) },
        { label: 'Tokens im kompakten Standard', value: fmt(RESULTS.compactTokens) },
        { label: 'Gesparte Tokens', value: `${pct(RESULTS.reductionPct)} (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'Quelle ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Werkzeuge pro Gruppe',
      intro: `Alle ${FACTS.groups} Gruppen in der Registry, größte zuerst. Drei Werkzeuge stehen in zwei Gruppen, daher summieren sich die Balken auf ${entries} Einträge für ${FACTS.tools} verschiedene Werkzeuge.`,
      chartTitle: `Anzahl der Werkzeuge in jeder der ${FACTS.groups} Gruppen`,
    },
    groups: [
      { id: 'environment', name: 'Umgebung' },
      { id: 'memory', name: 'Gedächtnis' },
      { id: 'skills', name: 'Skills' },
      { id: 'evolution', name: 'Evolution' },
      { id: 'graph', name: 'Graph' },
      { id: 'governance', name: 'Governance' },
      { id: 'audit', name: 'Audit' },
      { id: 'product', name: 'Produkt' },
      { id: 'sources', name: 'Quellen' },
      { id: 'tasks', name: 'Aufgaben' },
      { id: 'agent_self', name: 'Agent selbst' },
      { id: 'agents', name: 'Agenten' },
      { id: 'secrets', name: 'Geheimnisse' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Web' },
      { id: 'files', name: 'Dateien' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Deployment' },
      { id: 'test', name: 'Test' },
      { id: 'outcomes', name: 'Ergebnisse' },
      { id: 'reflections', name: 'Reflexionen' },
      { id: 'promotion', name: 'Promotion' },
      { id: 'trajectory', name: 'Trajektorie' },
      { id: 'evaluation', name: 'Evaluation' },
      { id: 'routing', name: 'Routing' },
      { id: 'budget', name: 'Budget' },
      { id: 'optimization_advice', name: 'Optimierungsberatung' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'MCP-Brücke' },
      { id: 'inference', name: 'Inferenz' },
      { id: 'automations', name: 'Automatisierungen' },
      { id: 'sandbox', name: 'Sandbox' },
      { id: 'traces', name: 'Traces' },
      { id: 'handovers', name: 'Übergaben' },
      { id: 'tokens', name: 'Tokens' },
      { id: 'apps', name: 'Apps' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Browser' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Workflows' },
      { id: 'prompts', name: 'Prompts' },
      { id: 'processes', name: 'Prozesse' },
      { id: 'orchestrator', name: 'Orchestrator' },
      { id: 'dojo_scheduler', name: 'Dojo-Scheduler' },
      { id: 'gateway', name: 'Gateway' },
      { id: 'goals', name: 'Ziele' },
      { id: 'optimization_journal', name: 'Optimierungsjournal' },
      { id: 'mcp_apps', name: 'MCP Apps' },
      { id: 'artifacts', name: 'Artefakte' },
      { id: 'discovery', name: 'Entdeckung' },
      { id: 'feedback', name: 'Feedback' },
      { id: 'instincts', name: 'Projekt-Instinkte' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Sieben Client-Profile, ein Server',
      desc: `Gateway, minimal, coding, orchestrator, research, ops und full sind Profilnamen an einer Verbindung. Jedes Profil wählt die Gruppen, die eine Sitzung aufrufen darf. Alle sieben enden am selben Server, der mit ${FACTS.tools} Werkzeugen in ${FACTS.groups} Gruppen antwortet.`,
      server: 'Ein Server',
      tools: `${FACTS.tools} Werkzeuge`,
      groups: `${FACTS.groups} Gruppen`,
      folder: 'ein Ordner',
      caption: `Profilnamen und Zugriff aus \`src/profile-data.ts\`; die Zahlen aus \`src/facts.ts\`, bei ${FACTS.version} gegen die Registry geprüft. Ein Profil filtert den Katalog; es startet nie einen zweiten Server.`,
    },
  },
  inside: {
    heading: {
      eyebrow: 'In der Konsole',
      title: 'Acht Themes, sechs Sprachen, ein Token-Satz',
      sub: 'Keine Konsolenansicht nennt eine Farbe oder ein Wort; beides kommt aus einem Store.',
    },
    themes: {
      title: 'Ein Theme ist ein Satz Farben, kein Anstrich',
      sub: 'Acht Paletten, vier Kontrastpaare, und Suite 81 schlägt unterhalb der Untergrenze fehl.',
      foldTitle: 'Theme-Tabelle · 8 Zeilen',
      required: 'Text auf Hintergrund 4,5:1 · gedämpfter Text auf Fläche 4,5:1 · Akzent auf Hintergrund 4,5:1 · Akzent auf Fläche 3:1',
      columns: { theme: 'Theme', accent: 'Akzent', contrast: 'Kontrast' },
      defaultLabel: 'Standard',
      looks: {
        phosphor: 'Retro-Terminal: schwarzes Glas, orangefarbener Phosphor, Scanlines',
        paper: 'Hell und minimal: weiße Karten, Tintentext',
        graphite: 'Dunkelgrau mit kühlem blauem Akzent',
        sand: 'Warmes Beige und Braun, angenehm bei Tageslicht',
        nord: 'Kaltes Blau-Grau im nordischen Stil',
        contrast: 'Schwarz und Weiß mit kräftigen Signalen, für schwache Augen',
        solarized: 'Solarized Light: cremefarbenes Papier, Petrol-Tinte',
        pastel: 'Sanftes Rosé und Violett, gedämpfter Kontrast',
      },
      note: 'Suite 82 scannt danach jede Zeile unter console/src und schlägt fehl bei einer dark:-Variante, einem Palettenton, einer willkürlichen Farbklasse oder einer fest codierten Diagrammfarbe. Eine Ausnahme gibt es: die Vorschau-Swatches, die ein anderes Theme zeigen müssen, bevor es gewählt ist.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Polnisch als Standard, sechs Sprachen in der Konsole',
      subInline: 'Ein Katalog je Sprache, 7 950 Schlüssel, gewechselt ohne Neuladen.',
      stats: [
        { value: '7 950', label: 'Schlüssel je Katalog', note: 'pl.ts ist die Schlüsselliste; en.ts, de.ts, es.ts, uk.ts und fr.ts tragen jeweils dieselben 7 950 Schlüssel.' },
        { value: '6', label: 'aktive Sprachen', note: 'pl, en, de, es, uk und fr sind in console/src/lib/i18n.ts verdrahtet.' },
        { value: '53', label: 'Konsolenrouten', note: 'Die Konsole hat heute 53 Routen und 52 Ansichten; die Prüfung am 18. Dezember 2026 deckte 50 davon bei 375/768/1024/1440 px in sechs Sprachen ab: 0 Überläufe, 0 polnischer Text auf Englisch und 0 Layout-Befunde.' },
        { value: '14', label: 'polnische Buchstaben im Code', note: 'Eine Datei, src/server/trace-prompt-optimizer.ts. Der Backlog lässt die Zahl fallen, nie steigen.' },
      ],
      keysHeading: 'Schlüssel in jedem aktiven Katalog',
      keysChartTitle: 'Übersetzungsschlüssel in jedem aktiven Katalog',
      keysFoldTitle: 'Schlüsseltabelle · 9 Zeilen',
      keysTableCaption: 'Schlüssel je aktivem Katalog und die Routen, die sie lesen',
      keysTableHeaders: { measure: 'Messgröße', value: 'Wert' },
      keysIn: (id: string) => `Schlüssel in ${id}.ts`,
      consoleRoutes: 'Konsolenrouten',
      consoleViews: 'Konsolenansichten',
      polishLetters: 'polnische Buchstaben im Code',
      points: [
        { title: 'Ohne Neuladen', body: 'Einstellungen → Sprache, eine Zeile in der Seitenleiste und der Anmeldebildschirm wechseln die Sprache. Die App setzt sie, bevor der Baum rendert, und rendert jede Ansicht neu.' },
        { title: 'Servertexte folgen mit', body: 'console/src/server/i18n-server.ts löst zuerst ?lang, dann Accept-Language, dann Polnisch auf, für pl, en, de, es, uk und fr. Eingespielte Demo-Datensätze und Servertexte antworten in dieser Sprache.' },
        { title: 'Plural und Datum per Intl', body: 'plural() wählt die Form mit Intl.PluralRules, und formatNumber, formatDate und formatRelative nutzen pl-PL, en-GB, de-DE, es-ES, uk-UA oder fr-FR, sodass Tabellenfuß und Diagrammachse übereinstimmen.' },
        { title: 'Französisch mit der höflichen Form', body: 'Französisch („vous“) kommt als sechster Katalog in console/src/lib/locales/fr.ts, mit Sprachwechsel, ?lang=fr und der Prüfung von 50 Routen vom 18. Dezember 2026 in console/docs/proof-i18n/widths.md.' },
      ],
      sources: [
        { label: 'console/src/lib/i18n.ts', href: `${REPO}/blob/main/console/src/lib/i18n.ts` },
        { label: 'console/docs/proof-i18n/uk/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/uk/audit.md` },
        { label: 'console/docs/proof-i18n/fr/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/fr/audit.md` },
        { label: 'console/docs/proof-i18n/widths.md', href: `${REPO}/blob/main/console/docs/proof-i18n/widths.md` },
        { label: 'console/docs/i18n-backlog.json', href: `${REPO}/blob/main/console/docs/i18n-backlog.json` },
      ],
    },
  },
  faq: {
    heading: {
      eyebrow: 'Fragen',
      title: 'Gefragt vor der ersten Installation',
      sub: 'Schlüssel, Kosten, Daten, Hosts und Grenzen, so beantwortet, wie das Repository sie beantwortet.',
    },
    items: [
      {
        q: 'Brauche ich einen API-Schlüssel zum Start?',
        a: 'Nein. Installieren Sie das Paket, registrieren Sie es bei Ihrem Host, und jedes lokale Werkzeug funktioniert: Dateien, Gedächtnis, Skills, Git, Tests, SQLite und die Sandbox. Die fünf Assistenzwerkzeuge — Zusammenfassung, Diff-Review, Commit-Nachricht, Fehlererklärung und Changelog — antworten aus dem Text, den Sie ihnen geben, ohne Schlüssel und ohne Netzwerk. Ein Schlüssel ist nur für Inferenz und die Funktionen nötig, die ein Modell aufrufen.',
      },
      {
        q: 'Ist das Paket auf npm?',
        a: 'Noch nicht. Bauen Sie es im Repository mit npm pack und installieren Sie das Tarball, wie die drei Schritte oben zeigen. Die installierte Kopie läuft aus ihrem eigenen node_modules und greift nie auf diesen Checkout zurück.',
      },
      {
        q: 'Welche Hosts funktionieren damit?',
        a: 'Alle zwanzig Hosts aus console/docs/hosts funktionieren, darunter Claude Code, Cursor, VS Code und Kiro.',
      },
      {
        q: 'Wo liegen meine Daten?',
        a: 'In einem Ordner, AGENT_ENV_HOME. Der Zustand ist JSON und SQLite, Skills sind Ordner mit einer SKILL.md, Geheimnisse sind verschlüsselte Dateien mit Rechten 0600. Nichts versteckt sich in einer Datenbank, die Sie nicht lesen können: ls, diff, tar und rm funktionieren darauf.',
      },
      {
        q: 'Was kostet der Betrieb?',
        a: 'Die Lizenz ist MIT, ohne Platz, Abonnement oder gehosteten Tarif. Sie bezahlen das Modell, das Sie ohnehin nutzen, und die Budget-Werkzeuge messen, deckeln und prognostizieren diese Ausgaben, bevor sie Sie überraschen. Die lokalen Assistenzwerkzeuge kosten nichts.',
      },
      {
        q: 'Können zwei Agenten einen Ordner teilen?',
        a: 'Ja. Beide lesen dasselbe Gedächtnis, dieselben Skills, Ziele und Übergaben, und jeder Schreibvorgang erfasst Agent und Sitzung. Ein Pfad-Lease hält zwei Agenten von denselben Dateien fern, ein Vertrag legt die Schnittstelle fest, bevor einer Code schreibt, und eine Übergabe reicht die Arbeit mit erledigt, weiter und Blockern weiter.',
      },
      {
        q: 'Sind Docker oder ein Browser erforderlich?',
        a: 'Nein. Docker wird nur für die app_*-Hosting-Werkzeuge gebraucht, ein Browser aus der Chromium-Familie nur für browser_*, und ein Cloudflare-Token nur für Pages. Alles andere läuft allein mit Node.',
      },
      {
        q: 'Wie wird das getestet?',
        a: `${FACTS.suites} Test-Suiten führen Server und Konsole gegen ein temporäres Home aus, sodass echte Daten nie berührt werden. Getrennte Jobs nutzen echtes Docker und ein echtes Chromium. CI führt dieselben Suiten bei jedem Push auf main aus.`,
      },
      {
        q: 'Wie halte ich den Kontext klein?',
        a: `Wählen Sie ein Client-Profil: coding hält ${MEASURED.manifest.coding.tools} Werkzeuge aus ${MEASURED.manifest.coding.groups} Gruppen im Kontext, gateway hält ${MEASURED.manifest.gateway.tools} Werkzeuge statt ${MEASURED.manifest.full.tools}. Jedes Ergebnis ist zudem gedeckelt, sodass ein langes Log das Fenster nicht füllen kann.`,
      },
      {
        q: 'Wo liegen die Grenzen?',
        a: 'Klar benannt im Nachweis: Die Sandbox ist durch Richtlinien isoliert, nicht durch einen Hypervisor; die RAG-Suche nutzt einen lexikalischen Index mit codetauglicher Tokenisierung und misst einen Median von 67,38 ms über 393 Dateien und 5.367 Abschnitte beim eingefrorenen Satz von 40 Fragen; der Browser liest eine Seite pro Aufruf; Pages wurde gegen einen lokalen Stellvertreter getestet, nicht gegen ein Live-Konto.',
      },
    ],
    noAnswerPrefix: 'Keine Antwort gefunden?',
    issueLabel: 'Ein Issue öffnen',
    noAnswerSuffix: 'und die Antwort kommt in diese Liste.',
  },
  footer: {
    blurb: 'Ein MCP-Server und eine Konsole, die einem Coding-Agenten Gedächtnis, Skills, Dateien, eine Sandbox, Ziele, Hosting und einen Audit-Trail geben, mit einer Ansicht für den Menschen, der zusieht.',
    columns: [
      {
        title: 'Produkt',
        links: [
          { label: 'Warum es sich lohnt', href: '/#savings' },
          { label: `Die ${FACTS.tools} Werkzeuge`, href: '/#tools' },
          { label: 'Sicherheit', href: '/#security' },
          { label: 'Konsole', href: '/#console' },
          { label: 'Federation', href: '/#federation' },
          { label: 'Installation', href: '/#install' },
          { label: 'Fragen', href: '/#faq' },
        ],
      },
      {
        title: 'Innen',
        links: [
          { label: 'Agenten-Kontrolle', href: '/#agents' },
          { label: 'Themes und Sprachen', href: '/#inside' },
          { label: 'Nachweis', href: '/#proof' },
          { label: 'Versionen', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'Konsolen-README', href: TOOL_REF },
          { label: 'Architektur', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Changelog', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Fehlerbehebung', href: TOOL_REF },
        ],
      },
      {
        title: 'Repository',
        links: [
          { label: 'mcp-aio auf GitHub', href: REPO },
          { label: 'Issues', href: ISSUES },
          { label: 'MIT-Lizenz', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · MIT-Lizenz · Server, Konsole und diese Seite leben im Repository mcp-aio.',
    versionLine: (page: string, product: string) => `diese Seite beschreibt Version ${page} · Produkt: ${product}`,
  },
  catalogSearch: {
    eyebrow: 'Katalog durchsuchen',
    title: 'Werkzeug finden, ohne einen Server zu verbinden',
    sub: 'Der Browser liest den echten Snapshot aus dem Repository. Wählen Sie eine Gruppe oder tippen Sie, was Sie brauchen; Namen und Beschreibungen bleiben englisch, weil der Server sie so ausliefert.',
    open: 'Katalogsuche öffnen',
    openHint: 'Der Werkzeugindex wird erst bei einem Klick geladen.',
    loading: 'Werkzeugindex wird geladen…',
  },
  notFound: {
    eyebrow: 'Fehler 404',
    title: 'Dieses Werkzeug gibt es nicht',
    sub: 'Die Adresse passt zu keiner Seite. Vielleicht wurde sie verschoben, oder der Link enthält einen Tippfehler.',
    primaryLabel: 'Zur Startseite',
    secondaryLabel: 'Die Docs lesen',
    expectedLabel: 'erwartet',
    pageToken: 'eine Seite',
    gotLabel: 'erhalten',
    undefinedToken: 'undefined',
    lookingPrefix: 'Suchen Sie etwas auf der Seite? ',
    separator: ', ',
    conjunction: ' und ',
    suffix: ' sind einen Klick entfernt.',
    links: [
      { href: '/#tools', label: 'der Werkzeugkatalog' },
      { href: '/#install', label: 'die Installationsschritte' },
      { href: '/#faq', label: 'die Fragen' },
    ],
  },
}

