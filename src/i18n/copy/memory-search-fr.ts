import type { MemorySearchCopy } from './memory-search-en'

export const memorySearchFr: MemorySearchCopy = {
  eyebrow: 'Mémoire et recherche',
  title: 'Des notes qui reviennent quand vous en avez besoin',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} outils du groupe ${group} enregistrent, cherchent, listent et consolident des notes. ${profileCount} des ${totalProfiles} profils client les listent directement ; le profil gateway les atteint avec tool_search et tool_dispatch.`,
  demo: {
    title: 'Une question entre. Un fait mémorisé revient.',
    questionBadge: 'question',
    question: 'Où se trouve le runbook de sauvegarde ?',
    queryLabel: 'recherche',
    query: 'memory_search("ou runbook sauvegarde")',
    hitBadge: 'résultat memory_search → memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'La note enregistrée vient du test d’espace de noms R461 dans console/tests/state.test.ts ; la question et le chemin de recherche sont illustratifs.',
  },
  cards: {
    saveTitle: 'Enregistrer une note',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set enregistre une note sous une clé hiérarchique (jusqu’à ${keyMax} caractères) avec une valeur jusqu’à ${valueMax} caractères et jusqu’à ${tagsMax} étiquettes de ${tagMax} caractères chacune. mode vaut overwrite ou append ; memory_get renvoie une note complète par clé.`,
    searchTitle: 'Trouver une note par ses mots',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search vérifie les clés, les étiquettes et les valeurs sans tenir compte de la casse. Une correspondance exacte de toute la requête compte 10 dans une clé, 6 dans les étiquettes et 5 dans la valeur ; chaque mot ajoute 4, 3 ou 2. Un résultat renvoie un extrait de ${excerptChars} caractères commençant jusqu’à ${excerptBefore} caractères avant la correspondance, ${defaultLimit} résultats par page par défaut et jusqu’à ${maxLimit} ; les notes remplacées restent cachées sauf si includeSuperseded vaut true.`,
    recallTitle: 'Se souvenir sans les mots exacts',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search a besoin d’un mot commun. rag_search (groupe ${ragGroup}, listé par ${ragProfiles}) ajoute une voie vectorielle locale : un intégrateur int8 de ${dim} dimensions hache des mots, des trigrammes de caractères, des bigrammes de mots et un glossaire polonais-anglais, puis mélange le score lexical avec le cosinus vectoriel. Un résultat purement vectoriel exige un cosinus d’au moins ${cosine} et un trigramme commun. Un ensemble figé de ${questions} questions vérifie recall@1 et recall@5 ; un second ensemble ajoute ${paraphrase} questions paraphrasées.`,
    recallLimit: 'Ce n’est pas un modèle de langage : un résultat exige un mot, un n-gramme de caractères ou un terme du glossaire en commun. L’intégrateur local fonctionne hors ligne sans appel réseau.',
  },
  isolation: {
    title: 'Un profil garde ses propres notes',
    body: 'Le chemin parent avant la dernière barre oblique est l’espace de noms de la note. La déduplication et le remplacement ne comparent les notes qu’au sein du même espace de noms : une note d’un chemin de profil n’écrase ni ne retire jamais la note d’un autre. Un listage avec prefix ne montre qu’un seul profil.',
    keysLabel: 'Le même fait, deux chemins de profil',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Enregistrer la même phrase sous les deux clés crée deux notes et laisse la première intacte.',
    profilesLabel: 'Profils qui listent les outils de mémoire',
    gateway: (reachTools) => `gateway n’a pas d’outil de mémoire direct ; il les atteint avec ${reachTools}.`,
    listPrefix: 'memory_list avec prefix "r344/profile-coding" ne renvoie que les notes de ce profil.',
  },
  statsTitle: 'Nombres issus du code du serveur',
  stats: {
    tools: 'Outils de mémoire · groupe',
    profiles: 'Profils qui les listent directement',
    keyMax: 'Longueur max de clé (caractères)',
    valueMax: 'Valeur max de note (caractères)',
    tags: 'Étiquettes par note · caractères chacune',
    duplicate: 'Seuil de quasi-doublon (Jaccard)',
    searchLimit: 'Résultats de recherche défaut / max',
    listLimit: 'Lignes de liste défaut / max',
    ragChunks: 'Fragments max de l’index RAG',
    ragBytes: 'Octets max RAG texte / vecteur',
    vectorDim: 'Dimensions vectorielles locales (int8)',
    vectorCosine: 'Cosinus minimum, résultat vectoriel seul',
    frozenSet: 'Questions figées de recall + paraphrases',
    gate: 'Recall@1 / recall@5 minimum',
    latency: 'Recall médiane / p95 max (ms)',
  },
  statsNote: (version, reachTools) =>
    `Lus dans les schémas d’outils, les stores et la configuration du contrôle de recall en v${version} par scripts/memory-data.mjs. Le profil gateway n’a pas d’outil de mémoire direct ; il les atteint avec ${reachTools}.`,
  sourceLabel: 'Sources',
}
