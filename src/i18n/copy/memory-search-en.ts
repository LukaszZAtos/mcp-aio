export type MemorySearchCopy = {
  eyebrow: string
  title: string
  sub: (toolCount: number, profileCount: number, totalProfiles: number, group: string) => string
  demo: {
    title: string
    questionBadge: string
    question: string
    queryLabel: string
    query: string
    hitBadge: string
    noteKey: string
    noteValue: string
    caption: string
  }
  cards: {
    saveTitle: string
    saveBody: (keyMax: string, valueMax: string, tagsMax: string, tagMax: string) => string
    searchTitle: string
    searchBody: (excerptChars: string, excerptBefore: string, defaultLimit: string, maxLimit: string) => string
    recallTitle: string
    recallBody: (dim: string, cosine: string, questions: string, paraphrase: string, ragProfiles: string, ragGroup: string) => string
    recallLimit: string
  }
  isolation: {
    title: string
    body: string
    keysLabel: string
    gatewayKey: string
    codingKey: string
    sameFact: string
    profilesLabel: string
    gateway: (reachTools: string) => string
    listPrefix: string
  }
  statsTitle: string
  stats: {
    tools: string
    profiles: string
    keyMax: string
    valueMax: string
    tags: string
    duplicate: string
    searchLimit: string
    listLimit: string
    ragChunks: string
    ragBytes: string
    vectorDim: string
    vectorCosine: string
    frozenSet: string
    gate: string
    latency: string
  }
  statsNote: (version: string, reachTools: string) => string
  sourceLabel: string
}

export const memorySearchEn: MemorySearchCopy = {
  eyebrow: 'Memory and search',
  title: 'Notes that come back when you need them',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} tools in group ${group} save, find, list and consolidate notes. ${profileCount} of ${totalProfiles} client profiles list them directly; the gateway profile reaches them through tool_search and tool_dispatch.`,
  demo: {
    title: 'A question goes in. A remembered fact comes back.',
    questionBadge: 'question',
    question: 'Where does the backup runbook live?',
    queryLabel: 'search',
    query: 'memory_search("where backup runbook")',
    hitBadge: 'memory_search hit → memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'The stored note comes from the R461 namespace test in console/tests/state.test.ts; the question and the search path are illustrative.',
  },
  cards: {
    saveTitle: 'Save a note',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set stores a note under a hierarchical key (up to ${keyMax} characters) with a value up to ${valueMax} characters and up to ${tagsMax} tags of ${tagMax} characters each. mode is overwrite or append; memory_get returns one note whole by key.`,
    searchTitle: 'Find a note by its words',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search checks keys, tags and values without case sensitivity. An exact full-query match scores 10 in a key, 6 in tags and 5 in the value; each word adds 4, 3 or 2. A hit returns a ${excerptChars}-character excerpt starting up to ${excerptBefore} characters before the match, ${defaultLimit} hits per page by default and up to ${maxLimit}; superseded notes stay hidden unless includeSuperseded is true.`,
    recallTitle: 'Recall without the exact words',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search needs a shared word. rag_search (group ${ragGroup}, listed by ${ragProfiles}) adds a local vector path: a ${dim}-dimension int8 embedder hashes words, character trigrams, word bigrams and a Polish–English glossary, then blends lexical score with vector cosine. A vector-only hit needs cosine at least ${cosine} and a shared trigram. A frozen set of ${questions} questions gates recall@1 and recall@5; a second frozen set adds ${paraphrase} paraphrase questions.`,
    recallLimit: 'It is not a language model: a hit needs a shared word, character n-gram or glossary term. The local embedder runs offline with no network call.',
  },
  isolation: {
    title: 'One profile keeps its own notes',
    body: 'The parent path before the last slash is the note namespace. Dedupe and supersession compare notes only inside the same namespace, so a note under one profile path never overwrites or retires a note under another. Listing with a prefix shows one profile only.',
    keysLabel: 'Same fact, two profile paths',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Saving the same sentence under both keys creates two notes and leaves the first one untouched.',
    profilesLabel: 'Profiles that list memory tools',
    gateway: (reachTools) => `gateway has no direct memory tool; it reaches them through ${reachTools}.`,
    listPrefix: 'memory_list with prefix "r344/profile-coding" returns only that profile\'s notes.',
  },
  statsTitle: 'Numbers from the server code',
  stats: {
    tools: 'Memory tools · group',
    profiles: 'Profiles listing them directly',
    keyMax: 'Key length max (chars)',
    valueMax: 'Note value max (chars)',
    tags: 'Tags per note · chars each',
    duplicate: 'Near-duplicate threshold (Jaccard)',
    searchLimit: 'Search hits default / max',
    listLimit: 'List rows default / max',
    ragChunks: 'RAG index chunks max',
    ragBytes: 'RAG text / vector bytes max',
    vectorDim: 'Local vector dimensions (int8)',
    vectorCosine: 'Minimum cosine, vector-only hit',
    frozenSet: 'Frozen recall questions + paraphrases',
    gate: 'Recall@1 / recall@5 minimum',
    latency: 'Recall median / p95 max (ms)',
  },
  statsNote: (version, reachTools) =>
    `Read from the tool schemas, stores and recall gate config at v${version} by scripts/memory-data.mjs. The gateway profile has no direct memory tool; it reaches them through ${reachTools}.`,
  sourceLabel: 'Sources',
}
