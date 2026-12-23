import type { MemorySearchCopy } from './memory-search-en'

export const memorySearchEs: MemorySearchCopy = {
  eyebrow: 'Memoria y búsqueda',
  title: 'Notas que vuelven cuando las necesitas',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} herramientas del grupo ${group} guardan, buscan, listan y consolidan notas. ${profileCount} de ${totalProfiles} perfiles de cliente las listan directamente; el perfil gateway las alcanza con tool_search y tool_dispatch.`,
  demo: {
    title: 'Entra una pregunta. Vuelve un hecho recordado.',
    questionBadge: 'pregunta',
    question: '¿Dónde está el runbook de copias de seguridad?',
    queryLabel: 'búsqueda',
    query: 'memory_search("donde runbook copias")',
    hitBadge: 'acierto de memory_search → memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'La nota guardada viene de la prueba de espacios de nombres R461 en console/tests/state.test.ts; la pregunta y la ruta de búsqueda son ilustrativas.',
  },
  cards: {
    saveTitle: 'Guardar una nota',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set guarda una nota bajo una clave jerárquica (hasta ${keyMax} caracteres) con un valor de hasta ${valueMax} caracteres y hasta ${tagsMax} etiquetas de ${tagMax} caracteres cada una. mode es overwrite o append; memory_get devuelve una nota completa por clave.`,
    searchTitle: 'Encontrar una nota por sus palabras',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search revisa claves, etiquetas y valores sin distinguir mayúsculas. Una coincidencia exacta de toda la consulta suma 10 en una clave, 6 en etiquetas y 5 en el valor; cada palabra suma 4, 3 o 2. Un acierto devuelve un extracto de ${excerptChars} caracteres que empieza hasta ${excerptBefore} caracteres antes de la coincidencia, ${defaultLimit} aciertos por página por defecto y hasta ${maxLimit}; las notas sustituidas siguen ocultas salvo que includeSuperseded sea true.`,
    recallTitle: 'Recordar sin las palabras exactas',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search necesita una palabra compartida. rag_search (grupo ${ragGroup}, listado por ${ragProfiles}) añade una ruta vectorial local: un integrador int8 de ${dim} dimensiones aplica hash a palabras, trigramas de caracteres, bigramas de palabras y un glosario polaco-inglés, y luego mezcla la puntuación léxica con el coseno vectorial. Un acierto solo vectorial necesita coseno al menos ${cosine} y un trigrama compartido. Un conjunto fijo de ${questions} preguntas controla recall@1 y recall@5; un segundo conjunto añade ${paraphrase} preguntas parafraseadas.`,
    recallLimit: 'No es un modelo de lenguaje: un acierto necesita una palabra, n-grama de caracteres o término del glosario compartido. El integrador local funciona sin conexión y sin llamada de red.',
  },
  isolation: {
    title: 'Un perfil conserva sus propias notas',
    body: 'La ruta padre antes de la última barra es el espacio de nombres de la nota. La deduplicación y la sustitución comparan notas solo dentro del mismo espacio de nombres, así que una nota de una ruta de perfil nunca sobrescribe ni retira una nota de otra. Listar con prefix muestra solo un perfil.',
    keysLabel: 'El mismo hecho, dos rutas de perfil',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Guardar la misma frase bajo ambas claves crea dos notas y deja intacta la primera.',
    profilesLabel: 'Perfiles que listan herramientas de memoria',
    gateway: (reachTools) => `gateway no tiene herramienta de memoria directa; las alcanza con ${reachTools}.`,
    listPrefix: 'memory_list con prefix "r344/profile-coding" devuelve solo las notas de ese perfil.',
  },
  statsTitle: 'Números del código del servidor',
  stats: {
    tools: 'Herramientas de memoria · grupo',
    profiles: 'Perfiles que las listan directamente',
    keyMax: 'Longitud máxima de clave (caracteres)',
    valueMax: 'Valor máximo de nota (caracteres)',
    tags: 'Etiquetas por nota · caracteres cada una',
    duplicate: 'Umbral de casi duplicados (Jaccard)',
    searchLimit: 'Aciertos de búsqueda por defecto / máx.',
    listLimit: 'Filas de lista por defecto / máx.',
    ragChunks: 'Fragmentos máximos del índice RAG',
    ragBytes: 'Bytes máximos RAG texto / vector',
    vectorDim: 'Dimensiones vectoriales locales (int8)',
    vectorCosine: 'Coseno mínimo, acierto solo vectorial',
    frozenSet: 'Preguntas fijas de recall + paráfrasis',
    gate: 'Recall@1 / recall@5 mínimo',
    latency: 'Recall mediana / p95 máx. (ms)',
  },
  statsNote: (version, reachTools) =>
    `Leído de los esquemas de herramientas, los almacenes y la configuración del control de recall en v${version} por scripts/memory-data.mjs. El perfil gateway no tiene herramienta de memoria directa; las alcanza con ${reachTools}.`,
  sourceLabel: 'Fuentes',
}
