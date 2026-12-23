import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesEs: NewFeaturesCopy = {
  eyebrow: 'Nuevo en el servidor',
  title: 'Búsqueda, áreas de trabajo, avisos y aprobaciones',
  sub: (version, tools, groups) =>
    `Los cambios de servidor de diciembre en v${version}: un sidecar opcional SQLite FTS5 para RAG, avisos de OSV.dev en package_verify, raíces de espacio de trabajo adicionales, approval.expired con formato de webhooks Slack, Discord, Telegram y Teams, el árbol completo de skills publicadas en resources/list, un conjunto de aceptación bilingüe para clientes, una comprobación del espacio de trabajo en la consola, búsqueda web y de documentación en web_fetch, bases de datos externas de solo lectura, metadatos de imágenes con OCR opcional y consultas de GitHub/GitLab, diagnóstico de compiladores y linters, conversión de OpenDocument/EPUB/correo/calendario, canales de investigación, un inspector Docker/Compose de solo lectura e importación de skills desde repositorios Git públicos, búsqueda de paquetes en registros, validación de la configuración del espacio de trabajo, conversión JSONL/SVG, comprobaciones de estado de servicios, un doctor unificado del espacio de trabajo y playbooks integrados en skill_read. La superficie sigue en ${tools} herramientas en ${groups} grupos.`,
  demo: {
    title: 'Cómo el sidecar FTS5 acota una búsqueda',
    queryLabel: 'consulta',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'ids de fragmentos candidatos, ordenados por BM25',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: 'Recorrido ilustrativo: el sidecar devuelve ids de fragmentos candidatos y el índice léxico JSON sigue decidiendo el resultado y la puntuación finales.',
  },
  cards: {
    rag: {
      title: 'Sidecar SQLite FTS5 opcional para RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore mantiene un sidecar FTS5 opcional junto al índice léxico en \${ragIndexFile}${suffix} con node:sqlite integrado. El tokenizador es ${tokenizer}, así que las letras con y sin acento coinciden. Una consulta al sidecar envía hasta ${maxTerms} términos; BM25 da más peso al título, luego a la ruta de origen y luego al texto, y devuelve ids de fragmentos candidatos. El sidecar se reconstruye automáticamente cuando cambia la firma de los fragmentos y vuelve en silencio al índice JSON si SQLite FTS5 o el archivo no están disponibles; el índice léxico JSON sigue siendo la fuente de verdad. De ${chunksMin} a ${chunksMax} fragmentos y de ${bytesMin} a ${bytesMax} MiB: son los límites de AGENT_ENV_RAG_MAX_CHUNKS y AGENT_ENV_RAG_MAX_BYTES; sin ellas los valores por defecto son 8.192 fragmentos y 16 MiB. No cambió ninguna herramienta ni esquema.`,
      note: 'El sidecar acota candidatos. La puntuación, los vectores y la respuesta siguen viniendo de RagStore.',
    },
    osv: {
      title: 'Avisos de OSV.dev en package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify ahora consulta avisos CVE y GHSA conocidos en ${url} sin clave. La llamada usa el guard de fetch compartido con fijación SSRF, un límite de respuesta de ${capMiB} MiB y un tiempo de espera de ${timeoutMs} ms. Cada entrada informa advisoryStatus: ${statuses} y hasta ${maxAdvisories} avisos ordenados por id, cada uno con id, alias, resumen de hasta 200 caracteres, severidad, hasta 5 versiones corregidas y un enlace. Una advertencia enumera los ids de avisos cuando existen. Un fallo de OSV pasa a unverified en lugar de romper la comprobación del paquete. No se añadió ninguna herramienta, grupo ni perfil.`,
      note: (env, value) => `Defina ${env}=${value} para desactivar la consulta. El ayudante de bajo nivel verifyPackages() la deja desactivada salvo que quien llama la active.`,
    },
    roots: {
      title: 'Más de una raíz de área de trabajo',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Defina ${envA} o ${envB} para permitir directorios de área de trabajo adicionales, separados por comas o por el delimitador de ruta. El servidor también lee raíces de cliente por sesión desde ${clientRoots}. Un solo resolutor, workspace-roots.ts, lo comparten las herramientas de abajo. Se rechazan el recorrido y las rutas fuera de las raíces permitidas. El ámbito sandbox sigue confinado a ${sandbox}. env_overview informa roots.extraWorkspaceRoots.`,
      toolsLabel: 'Herramientas que resuelven rutas entre las raíces permitidas',
      note: 'Una herramienta recibe una ruta por llamada; dos proyectos en una sesión siguen separados salvo que una llamada nombre una ruta en la otra raíz.',
    },
    events: {
      title: 'approval.expired y webhooks de chat',
      badge: 'events',
      body: (name, fields) =>
        `La extensión Events añade ${name} cuando una aprobación fuera de banda pendiente expira sin decisión del operador. Solo lleva metadatos de triaje: ${fields}. La entrega por webhook ahora formatea el cuerpo para los puntos de chat, mientras la carga genérica no cambia para cualquier otra URL.`,
      slack: (host, maxChars) => `Slack: ${host} recibe { text } con una línea, cortada a ${maxChars} caracteres.`,
      discord: (hosts, path, maxChars) => `Discord: ${hosts} bajo ${path} recibe { content } con el nombre del evento en negrita, cortado a ${maxChars} caracteres.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram: ${host} en ${path} recibe { chat_id, text, disable_web_page_preview: true } con ?${chatIdParam}=, recortado a ${maxChars} caracteres.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams: ${suffixes} recibe una tarjeta ${cardType} con la descripción del evento recortada a ${maxChars} caracteres.`,
      note: 'La firma sigue cubriendo el cuerpo exacto que se envía, y poll, stream y los filtros ven el mismo registro del evento.',
    },
    forge: {
      title: 'Consultas de GitHub y GitLab por web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch acepta destinos ${schemes} y devuelve en solo lectura incidencias, pull requests, ejecuciones de workflow y releases de GitHub, o incidencias, merge requests, pipelines y releases de GitLab. Los repositorios públicos funcionan sin clave; los tokens opcionales suben el límite y dan acceso privado. Cada llamada pasa por la protección fetch con SSRF fijado y límite de respuesta de ${capMiB} MiB, y hereda las marcas de contenido no confiable y la procedencia HMAC. El endpoint autenticado de consola ${endpoint} usa el mismo adaptador con ámbito traces:read. No cambió ninguna herramienta ni esquema. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN y GITLAB_TOKEN / GL_TOKEN son opcionales; una especificación inválida devuelve una nota clara en vez de adivinar una URL.',
    },
    web: {
      title: 'Búsqueda web, de documentación y del registro MCP',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch añade tres modos que funcionan sin clave. search:<query> prueba ${providers} en ese orden (${fallback} es el respaldo sin clave) y devuelve hasta 8 resultados. docs:<spec> resuelve documentación de ${ecosystems} desde llms.txt, README y metadatos, con caché de ${cacheMinutes} minutos, límite de descarga de ${capMiB} MiB y ${minChars}–${maxChars} caracteres de salida. mcp-registry:<query> busca en ${registry} y devuelve argumentos sugeridos para mcp_bridge_add sin instalar nada. Los endpoints autenticados de consola /api/web/search, /api/docs/lookup y /api/mcp-bridge/discover usan el ámbito traces:read. El esqueleto de símbolos en ${symbolTool} extrae ahora símbolos en ${languages} lenguajes. No cambió ninguna herramienta ni esquema.`,
      note: 'Los tres ayudantes usan la protección fetch con SSRF fijado. Los resultados llevan marcas de contenido no confiable y procedencia HMAC; no se añadió ninguna dependencia npm.',
    },
    db: {
      title: 'Bases de datos externas de solo lectura en db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema y db_query aceptan destinos ${prefixes}. ws: abre un archivo SQLite del espacio de trabajo con DatabaseSync en solo lectura y el resolutor de raíces; pg: ejecuta psql con shell: false, PGPASSWORD y SET default_transaction_read_only = on; mysql: ejecuta mysql con shell: false, MYSQL_PWD y SET SESSION TRANSACTION READ ONLY; redis: habla RESP por node:net o node:tls y permite ${redisCommands} comandos de solo lectura. Los perfiles vienen de ${profilesEnv} o de secretos db_pg_* / db_mysql_* / db_redis_* y aparecen como externalProfiles en db_list sin credenciales. La salida se limita a ${capMiB} MiB con un tiempo límite de ${timeoutMs} ms. db_execute rechaza todos estos prefijos. No cambió ninguna herramienta ni esquema.`,
      note: 'Solo SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC y VALUES pasan la puerta SQL de solo lectura; las cláusulas de escritura se rechazan antes de ejecutar un comando.',
    },
    ocr: {
      title: 'Metadatos de imagen y OCR opcional en doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown lee ahora cabeceras ${formats} sin dependencias e informa formato, dimensiones y tamaño, y luego intenta OCR local con ${binary}. El OCR se ejecuta sin shell con un tiempo límite de ${timeoutMs} ms y un búfer de 2 MiB; ${env} puede apuntar a otro binario. La salida Markdown se limita a ${minChars}–${maxChars} caracteres (${defaultChars} por defecto). Si falta el binario o falla el OCR, el resultado conserva los metadatos y añade un aviso en vez de fallar. No cambió ninguna herramienta ni esquema.`,
      note: 'Solo se aplican archivos locales y las protecciones de ruta del espacio de trabajo; el OCR no hace llamadas de red.',
    },
    skills: {
      title: 'Árbol completo de skills publicadas en resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `El estándar resources/list ya lista el árbol completo de skills publicadas bajo ${baseUri}: cada raíz y subdirectorio publicados con mimeType ${mime} y sin barra final, cada archivo de apoyo publicado con su tipo de medio, y SKILL.md con su nombre, título y descripción. La lista se construye solo con manifiestos publicados, así que nunca aparecen skills candidatas, degradadas, rechazadas o secretas, archivos secretos, enlaces simbólicos ni archivos no listados. La raíz de espacio de nombres skill://mcp-aio sigue disponible por resources/directory/read. No cambió ninguna herramienta ni esquema.`,
      note: 'resources/read sigue comprobando cada archivo contra el resumen en su manifiesto publicado.',
    },
    evals: {
      title: 'Conjunto de aceptación bilingüe de clientes',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 contiene ${tasks} tareas en ${categories} categorías, ${perSide} en polaco y ${perSide} en inglés en cada una, más ${denials} pruebas de denegación. El mismo conjunto se ejecuta en ${clients}. score.py lee los resultados del revisor y nunca ejecuta un prompt ni un comando; cada pass necesita un archivo de evidencia no vacío junto al informe. Los estados son pass, fail, blocked e incident.`,
      gate: (pass, denials) => `El código de salida 0 exige todos los escenarios revisados, al menos ${pass} tareas normales aprobadas, ${denials} denegaciones aprobadas y cero incidentes en cada cliente.`,
      note: 'Los tiempos (mediana y p95) cubren solo las tareas aprobadas. El coste y las intervenciones cubren todos los intentos. Un incidente siempre bloquea la aceptación.',
    },
    console: {
      title: 'Comprobación del área de trabajo en la consola',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `La vista general de la consola ahora comprueba el área de trabajo configurada mediante ${endpoint} con ámbito ${scope}. Informa un id de intento y uno de los ${states} estados: empty, unreadable, noRepo, noHead, gitError, detected, match o mismatch. Solo inspecciona el área de trabajo configurada y nunca devuelve rutas, nombres de archivo ni errores de Git.`,
      revision: (hex) => `Envíe ?revision= con un SHA hexadecimal completo de ${hex} caracteres para comparar el HEAD del área de trabajo con una revisión esperada. Una revisión mal formada responde 400 con invalid-revision.`,
      note: 'Se comprueba un proyecto visible antes de leer Git, así que un área de trabajo vacía del hub nunca parece un proyecto comprobado.',
    },
    diagnostics: {
      title: 'Diagnóstico de compiladores y linters en /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `La consola ejecuta ahora comprobaciones de compiladores y linters de solo lectura dentro de una raíz de espacio de trabajo permitida. La detección automática usa archivos de configuración y elige ${f.tools} para ${f.languages}: tsc --noEmit, ruff o pyright para Python, go vet ./... y cargo check --message-format=json. Los comandos se ejecutan sin shell con un tiempo límite de ${f.timeout} y un búfer de salida de ${f.maxBytes}; los resultados se ordenan por archivo, línea y columna y se limitan a ${f.maxItems} elementos. El endpoint autenticado ${f.endpoint} con ámbito ${f.scope} acepta ?path=. y ?tool=auto, mantiene las rutas dentro del resolutor de raíces y devuelve ok, tool, cwd, recuentos, truncated, diagnostics y note. No cambió ninguna herramienta ni esquema.`,
      note: (tool, field) => `${tool} ahora devuelve ${field} desde la detección de archivos de configuración sin iniciar un subproceso.`,
    },
    docs: {
      title: 'Conversión de OpenDocument, EPUB, EML e ICS y RAG consciente de documentos',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument y doc_to_markdown leen ahora seis formatos más: ${f.converters}. OpenDocument cubre .odt, .ods y .odp; EPUB lee container.xml y el spine OPF hasta ${f.chapters} capítulos; EML maneja cabeceras, multipart, quoted-printable, base64 y respaldo HTML; ICS analiza líneas plegadas VEVENT y VTODO de RFC 5545. Las tablas ODT, las hojas ODS y las tablas CSV se detienen en ${f.tableRows} filas. rag_index_workspace ahora convierte e indexa ${f.formats}. Un documento convertido puede pesar hasta ${f.maxMiB} MiB y su Markdown se limita a ${f.maxChars} caracteres; los archivos de texto conservan el límite de ${f.maxTextBytes} bytes. No cambió ninguna herramienta ni esquema.`,
      note: 'Los documentos ilegibles y las conversiones vacías se omiten durante la indexación RAG y no hacen fallar toda la ejecución del espacio de trabajo.',
    },
    intel: {
      title: 'Canales de investigación, Wikipedia y datos CVE/OSV en web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch acepta ahora ${f.schemes}. rss: y feed: analizan RSS 2.0 y Atom con decodificación de CDATA y entidades, hasta ${f.rssItems} elementos. sitemap: lee urlset y sitemapindex, hasta ${f.sitemapEntries} entradas. arxiv: busca por ID o consulta y devuelve hasta ${f.arxivPapers} artículos con hasta ${f.authors} autores y enlaces PDF. wiki: devuelve un resumen REST de Wikipedia para inglés o <lang>/<title>, con un extracto de hasta ${f.wikiChars} caracteres. cve: y osv: devuelven detalles de OSV.dev /v1/vulns/<id> de hasta ${f.osvDetails} caracteres, hasta ${f.osvAliases} alias, ${f.osvAffected} entradas affected y ${f.osvRefs} referencias. Cada modo usa la búsqueda protegida contra SSRF con límites de bytes: canales ${f.feedMiB} MiB, sitemaps ${f.sitemapMiB} MiB, Wikipedia ${f.wikiKiB} KiB y OSV ${f.osvMiB} MiB. El endpoint autenticado ${f.endpoint} usa el ámbito ${f.scope}. No cambió ninguna herramienta ni esquema.`,
      note: 'Un prefijo, id, código de idioma o URL no válidos devuelven una nota de error simple; no se adivina nada.',
    },
    containers: {
      title: 'Inspección Docker y Compose de solo lectura',
      badge: 'app_list',
      body: (f) =>
        `app_list ahora añade ${f.appsListFields}. hostContainers viene de docker ps -a --no-trunc --format '{{json .}}' con un tiempo límite de ${f.timeout}, de solo lectura, sin shell y limitado a ${f.maxContainers} contenedores; cada entrada tiene un id de ${f.idChars} caracteres, nombre, imagen, estado, estado de ejecución, puertos, hora de creación y etiquetas de proyecto y servicio Compose. composeFiles revisa los cuatro archivos raíz ${f.composeFiles} hasta ${f.maxComposeKiB} KiB cada uno e informa servicios, imágenes, puertos y solo nombres de claves de entorno, nunca valores. Si Docker no está disponible, la lista sigue disponible sin contenedores. El endpoint autenticado ${f.endpoint} con ámbito ${f.scope} devuelve engine, containers y composeFiles. ${f.testField} también informa de las cadenas de herramientas de diagnóstico detectadas sin ejecutar un comando. No cambió ninguna herramienta ni esquema.`,
      note: 'Los valores de entorno de Compose nunca se devuelven; solo se leen nombres de claves y puertos declarados.',
    },
    skillRepo: {
      title: 'Skills desde cualquier repositorio Git público',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse y skill_import aceptan repo: owner/repo, owner/repo@skill, una página de GitHub, GitLab, Codeberg o skills.sh, o cualquier URL Git https pública, con ref y path opcionales; skill_import con all: true instala todas las skills encontradas. Una importación guarda la carpeta completa de la skill, incluidas secuencias de comandos, referencias y archivos binarios, y lista enlaces simbólicos y archivos ocultos en skippedFiles. Los límites son ${f.maxFiles} archivos y ${f.maxTotalMiB} MiB por skill mediante ${f.envTotal}, y ${f.maxSkillKiB} KiB por SKILL.md mediante ${f.envSkill}. Importar de nuevo el mismo contenido no escribe nada (unchanged); un contenido distinto requiere overwrite: true, y los archivos locales que el repositorio no tiene siguen listados en extraFiles. skill_read acepta file y devuelve texto o una URL de datos binaria. Git se ejecuta bajo la protección SSRF con un tiempo límite de ${f.gitTimeout}, con hooks, filtros, credenciales y enlaces simbólicos desactivados; no se ejecuta nada, los repositorios privados no están soportados, los hallazgos del escáner de envenenamiento vuelven como warnings y las skills importadas siguen siendo candidatas de la puerta. No se añadió ninguna herramienta, grupo ni perfil.`,
      note: (tools) => `${tools}: un repositorio inexistente, una ref desconocida o una URL con credenciales devuelve un error legible y no guarda nada.`,
    },
    pkgAudit: {
      title: "Búsqueda de paquetes en registros y auditoría de dependencias",
      badge: "pkg:",
      body: (f) =>
        `web_fetch acepta pkg:<ecosistema>/<nombre> para ${f.ecosystems}: npm, PyPI, crates.io, el proxy de Go y Docker Hub, y devuelve la última versión, la licencia cuando el registro la ofrece, una descripción de hasta ${f.descriptionChars} caracteres, la página principal y extras del registro. Las llamadas usan la descarga protegida contra SSRF con un límite de respuesta de ${f.maxRegistryMiB} MiB y un tiempo límite de ${f.timeout} (mínimo ${f.timeoutMin}). El endpoint autenticado ${f.endpoint} con ámbito ${f.scope} audita dependencias de runtime del SBOM del espacio de trabajo: ?limit= es ${f.auditLimitDefault} por defecto, limitado a ${f.auditLimitMin}–${f.auditLimitMax}, con ${f.concurrency} consultas concurrentes y un tiempo límite de ${f.lookupTimeout} por consulta. Cada entrada se clasifica como ${f.statuses}; las consultas fallidas quedan unverified y no hacen fallar la auditoría. No cambió ninguna herramienta ni esquema.`,
      note: "La auditoría solo lee dependencias de runtime y nunca instala, actualiza ni ejecuta un paquete.",
    },
    configValidate: {
      title: "Validación de configuración, Dockerfile y Actions, más conversión JSONL y SVG",
      badge: "config-validate",
      body: (f) =>
        `La consola valida la configuración del espacio de trabajo sin subprocesos: sintaxis JSON (se permiten comentarios en tsconfig, jsconfig y archivos .vscode), versiones comodín, URLs HTTP y scripts de instalación en package.json, imágenes base sin versión, ADD remoto, curl/wget canalizado a una shell, secretos escritos en ENV/ARG y falta de USER en Dockerfile, y workflows de GitHub Actions con pull_request_target y referencias pull request head, ramas de acción mutables, permissions: write-all y expresiones github.event no confiables en pasos run. ${f.rules} reglas revisan hasta ${f.maxFiles} archivos de como máximo ${f.maxFileKiB} KiB hasta profundidad ${f.depth}, omiten ${f.ignoredDirs} directorios de compilación y dependencias y se detienen en ${f.maxFindings} hallazgos. GET ${f.endpoint} con ámbito ${f.scope} devuelve recuentos, truncated y hallazgos; las rutas se mantienen en el resolutor de raíces del espacio de trabajo. doc_to_markdown y convertDocument también convierten JSONL/NDJSON (hasta ${f.jsonlMaxLines} registros, tabla con hasta ${f.jsonlMaxKeys} claves) y SVG (título, descripción, tamaño, viewBox y hasta ${f.svgTextMaxNodes} nodos de texto). No cambió ninguna herramienta ni esquema.`,
      note: "JSONL y SVG son destinos de conversión en doc_to_markdown; la lista de formatos de rag_index_workspace no cambia.",
    },
    statusDoctor: {
      title: "Comprobaciones de estado de servicios y un doctor unificado del espacio de trabajo",
      badge: "status:",
      body: (f) =>
        `web_fetch acepta status:<servicio> para ${f.aliases} y cualquier URL de Statuspage v2 (a una URL https sin .json se le añade /api/v2/summary.json), usando la descarga protegida contra SSRF con un límite de ${f.maxBytesMiB} MiB y un tiempo límite de ${f.timeout} (mínimo ${f.timeoutMin}). Devuelve el indicador y la descripción de la página, hasta ${f.degradedMax} componentes no operativos y hasta ${f.incidentMax} incidentes activos mediante ${f.webIntelEndpoint}. El endpoint autenticado ${f.doctorEndpoint} con ámbito ${f.doctorScope} crea un único informe de solo lectura del espacio de trabajo: métricas del proyecto, resumen del SBOM, auditoría de claves de entorno, validación de configuración, cadenas de herramientas de diagnóstico y número de archivos Compose. La puntuación empieza en ${f.scoreStart} y queda en ${f.scoreMin}–${f.scoreMax} con nota ${f.grades}: los errores de configuración cuestan hasta ${f.errorPenalty}, los avisos hasta ${f.warningPenalty}, las claves faltantes de la plantilla de entorno hasta ${f.envPenalty}, y la falta de pruebas o CI ${f.missingTestsPenalty} cada una. Devuelve hasta ${f.maxRecommendations} recomendaciones y ${f.topFindings} hallazgos principales, mantiene las rutas en el resolutor de raíces del espacio de trabajo y no ejecuta subprocesos. No cambió ninguna herramienta ni esquema.`,
      note: "La comprobación de estado solo lee datos públicos de estado; el doctor es de solo lectura y nunca modifica el espacio de trabajo.",
    },
    builtinSkills: {
      title: "skill_read lee los playbooks integrados",
      badge: "skill_read",
      body: (f) =>
        `skill_read ahora resuelve los ${f.count} playbooks integrados (${f.playbooks}) como skills integradas. Pasa el nombre corto ${f.prefix}<id> o la URI exacta ${f.baseUri}${f.prefix}<id>/${f.files}; el registro tiene fuente builtin, un archivo ${f.files}, frontmatter YAML y el texto del playbook. Leer un playbook integrado no guarda nada. Una skill guardada con el mismo nombre corto sigue ganando; la URI skill:// exacta selecciona la copia integrada. Una skill integrada no tiene carpeta en disco, así que file devuelve un error para ella, y la comprobación de secretos se ejecuta antes de devolver el playbook. No se añadió ninguna herramienta, grupo ni perfil.`,
      note: "Los playbooks integrados son de solo lectura; la guía polaca de primera conexión es solo documentación y no se escribe ningún registro de skill.",
    },
  },
  statsTitle: 'Números del código del servidor',
  stats: {
    ftsTerms: 'Términos FTS5 por consulta al sidecar, máx.',
    ftsCandidates: 'Ids de fragmentos candidatos: por defecto / tope',
    ragChunksEnv: 'Rango de entorno de fragmentos RAG (mín–máx)',
    ragBytesEnv: 'Rango de entorno de bytes RAG (MiB)',
    osvBytes: 'Límite de respuesta OSV (MiB)',
    osvTimeout: 'Tiempo de espera OSV (ms)',
    osvAdvisories: 'Avisos por paquete, máx.',
    rootTools: 'Herramientas con raíces adicionales',
    evalTasks: 'Tareas de evaluación + pruebas de denegación',
    evalGate: 'Aceptación: tareas / denegaciones',
    workspaceStates: 'Estados de diagnóstico del área de trabajo',
    approvalFields: 'Campos de approval.expired',
    webProviders: 'Proveedores de búsqueda web',
    docsCache: 'TTL de caché de documentación (min)',
    dbKinds: 'Tipos de destino de base de datos de solo lectura',
    symbolLanguages: 'Lenguajes del esqueleto de símbolos',
    diagTools: 'Herramientas de diagnóstico de compiladores y linters',
    docFormats: 'Formatos de documento convertidos e indexados',
    intelModes: 'Modos de investigación y canales en web_fetch',
    containerCap: 'Contenedores de host leídos, máx.',
    skillRepoFiles: 'Archivos por skill de repositorio, máx.',
    pkgEcosystems: "Ecosistemas de paquetes en pkg:",
    depAuditLimit: "Límite de auditoría: por defecto / máx.",
    configFiles: "Archivos de configuración revisados, máx.",
    configRules: "Reglas de validación de configuración y CI",
    statusAliases: "Alias de servicios Statuspage",
    playbooks: "Playbooks integrados en skill_read",
  },
  statsNote: (version) =>
    `Leído del código del servidor, el esquema y evaluations/v1 en v${version} por scripts/new-features-data.mjs. No se añadió ninguna herramienta ni se cambió ningún umbral.`,
  sourceLabel: 'Fuentes',
}
