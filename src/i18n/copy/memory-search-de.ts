import type { MemorySearchCopy } from './memory-search-en'

export const memorySearchDe: MemorySearchCopy = {
  eyebrow: 'Gedächtnis und Suche',
  title: 'Notizen, die zurückkommen, wenn du sie brauchst',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} Werkzeuge in der Gruppe ${group} speichern, finden, listen und konsolidieren Notizen. ${profileCount} von ${totalProfiles} Client-Profilen listen sie direkt; das Profil gateway erreicht sie über tool_search und tool_dispatch.`,
  demo: {
    title: 'Eine Frage geht hinein. Eine gemerkte Tatsache kommt zurück.',
    questionBadge: 'Frage',
    question: 'Wo liegt das Backup-Runbook?',
    queryLabel: 'Suche',
    query: 'memory_search("wo backup runbook")',
    hitBadge: 'memory_search-Treffer → memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'Die gespeicherte Notiz stammt aus dem Namespace-Test R461 in console/tests/state.test.ts; Frage und Suchpfad sind illustrativ.',
  },
  cards: {
    saveTitle: 'Eine Notiz speichern',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set speichert eine Notiz unter einem hierarchischen Schlüssel (bis ${keyMax} Zeichen) mit einem Wert bis ${valueMax} Zeichen und bis zu ${tagsMax} Tags mit je ${tagMax} Zeichen. mode ist overwrite oder append; memory_get gibt eine Notiz vollständig per Schlüssel zurück.`,
    searchTitle: 'Eine Notiz über ihre Wörter finden',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search prüft Schlüssel, Tags und Werte ohne Groß-/Kleinschreibung. Ein exakter Volltreffer der Anfrage zählt 10 im Schlüssel, 6 in Tags und 5 im Wert; jedes Wort zählt 4, 3 oder 2. Ein Treffer liefert einen ${excerptChars}-Zeichen-Auszug, der bis ${excerptBefore} Zeichen vor dem Treffer beginnt, standardmäßig ${defaultLimit} Treffer pro Seite und höchstens ${maxLimit}; abgelöste Notizen bleiben verborgen, solange includeSuperseded nicht true ist.`,
    recallTitle: 'Erinnern ohne die genauen Wörter',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search braucht ein gemeinsames Wort. rag_search (Gruppe ${ragGroup}, gelistet von ${ragProfiles}) ergänzt einen lokalen Vektorpfad: ein ${dim}-dimensionaler int8-Embedder hasht Wörter, Zeichen-Trigramme, Wort-Bigramme und ein polnisch-englisches Glossar und mischt dann den lexikalischen Score mit dem Vektor-Cosinus. Ein reiner Vektor-Treffer braucht Cosinus mindestens ${cosine} und ein gemeinsames Trigramm. Ein fester Satz von ${questions} Fragen prüft recall@1 und recall@5; ein zweiter Satz ergänzt ${paraphrase} Paraphrase-Fragen.`,
    recallLimit: 'Es ist kein Sprachmodell: Ein Treffer braucht ein gemeinsames Wort, Zeichen-n-Gramm oder Glossarwort. Der lokale Embedder läuft offline ohne Netzwerkaufruf.',
  },
  isolation: {
    title: 'Ein Profil behält seine eigenen Notizen',
    body: 'Der übergeordnete Pfad vor dem letzten Schrägstrich ist der Namespace der Notiz. Dedupe und Supersession vergleichen Notizen nur innerhalb desselben Namespace, daher überschreibt oder ersetzt eine Notiz unter einem Profilpfad nie eine Notiz unter einem anderen. Eine Liste mit prefix zeigt nur ein Profil.',
    keysLabel: 'Dieselbe Tatsache, zwei Profilpfade',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Denselben Satz unter beiden Schlüsseln zu speichern erzeugt zwei Notizen und lässt die erste unberührt.',
    profilesLabel: 'Profile, die Gedächtniswerkzeuge listen',
    gateway: (reachTools) => `gateway hat kein direktes Gedächtniswerkzeug; es erreicht sie über ${reachTools}.`,
    listPrefix: 'memory_list mit prefix "r344/profile-coding" gibt nur die Notizen dieses Profils zurück.',
  },
  statsTitle: 'Zahlen aus dem Servercode',
  stats: {
    tools: 'Gedächtniswerkzeuge · Gruppe',
    profiles: 'Profile, die sie direkt listen',
    keyMax: 'Schlüssellänge max (Zeichen)',
    valueMax: 'Notizwert max (Zeichen)',
    tags: 'Tags pro Notiz · Zeichen je Tag',
    duplicate: 'Schwelle für Fast-Duplikate (Jaccard)',
    searchLimit: 'Suchtreffer Standard / max',
    listLimit: 'Listenzeilen Standard / max',
    ragChunks: 'RAG-Index-Chunks max',
    ragBytes: 'RAG-Text / Vektor-Bytes max',
    vectorDim: 'Lokale Vektordimensionen (int8)',
    vectorCosine: 'Minimaler Cosinus, reiner Vektortreffer',
    frozenSet: 'Eingefrorene Recall-Fragen + Paraphrasen',
    gate: 'Recall@1 / recall@5 Minimum',
    latency: 'Recall Median / p95 max (ms)',
  },
  statsNote: (version, reachTools) =>
    `Aus den Werkzeugschemas, Stores und der Recall-Gate-Konfiguration bei v${version} durch scripts/memory-data.mjs gelesen. Das Profil gateway hat kein direktes Gedächtniswerkzeug; es erreicht sie über ${reachTools}.`,
  sourceLabel: 'Quellen',
}
