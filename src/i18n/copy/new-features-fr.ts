import type { NewFeaturesCopy } from './new-features-en'

export const newFeaturesFr: NewFeaturesCopy = {
  eyebrow: 'Nouveau dans le serveur',
  title: 'Recherche, espaces de travail, avis et approbations',
  sub: (version, tools, groups) =>
    `Les changements serveur de décembre en v${version} : un sidecar SQLite FTS5 optionnel pour RAG, les avis OSV.dev dans package_verify, des racines de workspace supplémentaires, approval.expired avec le formatage de webhooks Slack, Discord, Telegram et Teams, l’arbre complet des skills publiées dans resources/list, un ensemble d’acceptation bilingue pour les clients, une vérification du workspace dans la console, la recherche web et de documentation dans web_fetch, des bases externes en lecture seule, les métadonnées d’image avec OCR optionnel et les requêtes GitHub/GitLab, le diagnostic de compilateurs et linters, la conversion OpenDocument/EPUB/e-mail/calendrier, les flux de recherche, un inspecteur Docker/Compose en lecture seule et l’import de skills depuis des dépôts Git publics, la recherche de paquets dans les registres, la validation de la configuration du workspace, la conversion JSONL/SVG, les contrôles de statut des services, un docteur unifié du workspace et les playbooks intégrés dans skill_read. La surface reste à ${tools} outils dans ${groups} groupes.`,
  demo: {
    title: 'Comment le sidecar FTS5 resserre une recherche',
    queryLabel: 'requête',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'ids de fragments candidats, classés par BM25',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: 'Chemin illustratif : le sidecar renvoie des ids de fragments candidats et l’index lexical JSON décide toujours du résultat et du score finaux.',
  },
  cards: {
    rag: {
      title: 'Sidecar SQLite FTS5 optionnel pour le RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore garde un sidecar FTS5 optionnel à côté de l’index lexical dans \${ragIndexFile}${suffix} avec node:sqlite intégré. Le tokenizer est ${tokenizer}, donc les lettres accentuées et simples se rejoignent. Une requête au sidecar envoie jusqu’à ${maxTerms} termes ; BM25 privilégie le titre, puis le chemin source, puis le texte, et renvoie des ids de fragments candidats. Le sidecar se reconstruit automatiquement quand la signature des fragments change et revient en silence sur l’index JSON si SQLite FTS5 ou le fichier manque ; l’index lexical JSON reste la source de vérité. De ${chunksMin} à ${chunksMax} fragments et de ${bytesMin} à ${bytesMax} MiB : ce sont les bornes de AGENT_ENV_RAG_MAX_CHUNKS et AGENT_ENV_RAG_MAX_BYTES ; sans elles, les valeurs par défaut restent 8 192 fragments et 16 MiB. Aucun outil ni schéma n’a changé.`,
      note: 'Le sidecar resserre les candidats. Le score, les vecteurs et la réponse viennent toujours de RagStore.',
    },
    osv: {
      title: 'Avis OSV.dev dans package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify cherche maintenant les avis CVE et GHSA connus sur ${url} sans clé. L’appel utilise le garde fetch partagé épinglé contre le SSRF, avec une limite de réponse de ${capMiB} MiB et un délai de ${timeoutMs} ms. Chaque entrée rapporte advisoryStatus : ${statuses} et jusqu’à ${maxAdvisories} avis triés par id, chacun avec id, alias, résumé jusqu’à 200 caractères, gravité, jusqu’à 5 versions corrigées et un lien. Un avertissement liste les ids d’avis quand il y en a. Une panne d’OSV passe à unverified au lieu de casser la vérification du paquet. Aucun outil, groupe ou profil n’a été ajouté.`,
      note: (env, value) => `Définissez ${env}=${value} pour désactiver la recherche. L’aide de bas niveau verifyPackages() la laisse désactivée sauf si l’appelant l’active.`,
    },
    roots: {
      title: 'Plus d’une racine d’espace de travail',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Définissez ${envA} ou ${envB} pour autoriser des dossiers d’espace de travail supplémentaires, séparés par des virgules ou le séparateur de chemin. Le serveur lit aussi les racines client par session depuis ${clientRoots}. Un seul résolveur, workspace-roots.ts, est partagé par les outils ci-dessous. Le parcours et les chemins hors des racines autorisées sont refusés. La portée sandbox reste confinée à ${sandbox}. env_overview rapporte roots.extraWorkspaceRoots.`,
      toolsLabel: 'Outils qui résolvent les chemins dans les racines autorisées',
      note: 'Un outil reçoit un chemin par appel ; deux projets dans une session restent séparés sauf si un appel nomme un chemin dans l’autre racine.',
    },
    events: {
      title: 'approval.expired et webhooks de chat',
      badge: 'events',
      body: (name, fields) =>
        `L’extension Events ajoute ${name} quand une approbation hors bande en attente expire sans décision de l’opérateur. Il ne porte que des métadonnées de triage : ${fields}. La livraison Webhook formate désormais le corps pour les points de chat, tandis que la charge générique ne change pas pour toute autre URL.`,
      slack: (host, maxChars) => `Slack : ${host} reçoit { text } sur une ligne, coupée à ${maxChars} caractères.`,
      discord: (hosts, path, maxChars) => `Discord : ${hosts} sous ${path} reçoit { content } avec le nom de l’événement en gras, coupé à ${maxChars} caractères.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram : ${host} sur ${path} reçoit { chat_id, text, disable_web_page_preview: true } avec ?${chatIdParam}=, coupé à ${maxChars} caractères.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams : ${suffixes} reçoit une carte ${cardType} avec la description de l’événement coupée à ${maxChars} caractères.`,
      note: 'La signature couvre toujours exactement le corps envoyé, et poll, stream et les filtres voient le même enregistrement d’événement.',
    },
    forge: {
      title: 'Requêtes GitHub et GitLab via web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch accepte les cibles ${schemes} et renvoie en lecture seule les issues, pull requests, exécutions de workflow et releases GitHub, ou les issues, merge requests, pipelines et releases GitLab. Les dépôts publics fonctionnent sans clé ; des jetons optionnels relèvent la limite et ouvrent l’accès privé. Chaque appel passe par le garde fetch épinglé SSRF avec une limite de réponse de ${capMiB} MiB et hérite des marqueurs de contenu non fiable et de la provenance HMAC. Le point d’entrée console authentifié ${endpoint} utilise le même adaptateur avec la portée traces:read. Aucun outil ni schéma n’a changé. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN et GITLAB_TOKEN / GL_TOKEN sont optionnels ; une spécification invalide renvoie une note claire au lieu de deviner une URL.',
    },
    web: {
      title: 'Recherche web, documentation et registre MCP',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch ajoute trois modes utilisables sans clé. search:<query> essaie ${providers} dans cet ordre (${fallback} est le repli sans clé) et renvoie jusqu’à 8 résultats. docs:<spec> résout la documentation ${ecosystems} via llms.txt, README et métadonnées, avec un cache de ${cacheMinutes} minutes, une limite de téléchargement de ${capMiB} MiB et ${minChars}–${maxChars} caractères de sortie. mcp-registry:<query> interroge ${registry} et renvoie des arguments suggérés pour mcp_bridge_add sans rien installer. Les points d’entrée console authentifiés /api/web/search, /api/docs/lookup et /api/mcp-bridge/discover utilisent la portée traces:read. Le squelette de symboles dans ${symbolTool} extrait désormais des symboles en ${languages} langages. Aucun outil ni schéma n’a changé.`,
      note: 'Les trois aides utilisent le garde fetch épinglé SSRF. Les résultats portent les marqueurs de contenu non fiable et la provenance HMAC ; aucune dépendance npm n’a été ajoutée.',
    },
    db: {
      title: 'Bases externes en lecture seule dans db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema et db_query acceptent les cibles ${prefixes}. ws: ouvre un fichier SQLite du workspace avec DatabaseSync en lecture seule via le résolveur de racines ; pg: lance psql avec shell: false, PGPASSWORD et SET default_transaction_read_only = on ; mysql: lance mysql avec shell: false, MYSQL_PWD et SET SESSION TRANSACTION READ ONLY ; redis: parle RESP via node:net ou node:tls et autorise ${redisCommands} commandes en lecture seule. Les profils viennent de ${profilesEnv} ou des secrets db_pg_* / db_mysql_* / db_redis_* et apparaissent comme externalProfiles dans db_list sans identifiants. La sortie est limitée à ${capMiB} MiB avec un délai de ${timeoutMs} ms. db_execute refuse tous ces préfixes. Aucun outil ni schéma n’a changé.`,
      note: 'Seules SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC et VALUES passent la barrière SQL en lecture seule ; les clauses d’écriture sont rejetées avant l’exécution d’une commande.',
    },
    ocr: {
      title: 'Métadonnées d’image et OCR optionnel dans doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown lit désormais les en-têtes ${formats} sans dépendance et indique format, dimensions et taille, puis tente un OCR local avec ${binary}. L’OCR s’exécute sans shell avec un délai de ${timeoutMs} ms et un tampon de 2 MiB ; ${env} peut pointer vers un autre binaire. La sortie Markdown est limitée à ${minChars}–${maxChars} caractères (${defaultChars} par défaut). Si le binaire manque ou si l’OCR échoue, le résultat garde les métadonnées et ajoute un avertissement au lieu d’échouer. Aucun outil ni schéma n’a changé.`,
      note: 'Seuls les fichiers locaux et les protections de chemin du workspace s’appliquent ; l’OCR ne fait aucun appel réseau.',
    },
    skills: {
      title: 'Arbre complet des skills publiées dans resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `Le standard resources/list liste maintenant l’arbre complet des skills publiées sous ${baseUri} : chaque racine et sous-dossier publiés avec mimeType ${mime} et sans barre finale, chaque fichier de support publié avec son type de média, et SKILL.md avec son nom, son titre et sa description. La liste est construite uniquement à partir des manifestes publiés, donc les skills candidates, rétrogradées, rejetées ou secrètes, les fichiers secrets, les liens symboliques et les fichiers non listés n’apparaissent jamais. La racine d’espace de noms skill://mcp-aio reste disponible via resources/directory/read. Aucun outil ni schéma n’a changé.`,
      note: 'resources/read vérifie toujours chaque fichier par rapport à l’empreinte de son manifeste publié.',
    },
    evals: {
      title: 'Ensemble d’acceptation bilingue pour les clients',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 contient ${tasks} tâches dans ${categories} catégories, ${perSide} en polonais et ${perSide} en anglais dans chacune, plus ${denials} épreuves de refus. Le même ensemble tourne dans ${clients}. score.py lit les résultats du relecteur et n’exécute jamais une invite ni une commande ; chaque pass exige un fichier de preuve non vide à côté du rapport. Les statuts sont pass, fail, blocked et incident.`,
      gate: (pass, denials) => `Le code de sortie 0 exige tous les scénarios relus, au moins ${pass} tâches ordinaires réussies, ${denials} refus réussis et zéro incident pour chaque client.`,
      note: 'Les temps (médiane et p95) couvrent seulement les tâches réussies. Le coût et les interventions couvrent toutes les tentatives. Un incident bloque toujours l’acceptation.',
    },
    console: {
      title: 'Vérification de l’espace de travail dans la console',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `La vue d’ensemble de la console vérifie maintenant l’espace de travail configuré via ${endpoint} avec la portée ${scope}. Elle rapporte un id de tentative et l’un des ${states} états : empty, unreadable, noRepo, noHead, gitError, detected, match ou mismatch. Elle n’inspecte que l’espace de travail configuré et ne renvoie jamais de chemins, de noms de fichier ou d’erreurs Git.`,
      revision: (hex) => `Envoyez ?revision= avec un SHA hexadécimal complet de ${hex} caractères pour comparer le HEAD de l’espace de travail à une révision attendue. Une révision mal formée répond 400 avec invalid-revision.`,
      note: 'Un projet visible est vérifié avant la lecture de Git ; un espace de travail vide du hub ne ressemble donc jamais à un projet vérifié.',
    },
    diagnostics: {
      title: 'Diagnostic de compilateurs et linters via /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `La console exécute désormais des contrôles de compilateurs et linters en lecture seule dans une racine de workspace autorisée. La détection automatique utilise les fichiers de configuration et choisit ${f.tools} pour ${f.languages} : tsc --noEmit, ruff ou pyright pour Python, go vet ./... et cargo check --message-format=json. Les commandes tournent sans shell avec un délai de ${f.timeout} et un tampon de sortie de ${f.maxBytes} ; les résultats sont triés par fichier, ligne et colonne et plafonnés à ${f.maxItems} éléments. Le point d’entrée authentifié ${f.endpoint} avec la portée ${f.scope} accepte ?path=. et ?tool=auto, garde les chemins dans le résolveur de racines et renvoie ok, tool, cwd, compteurs, truncated, diagnostics et note. Aucun outil ni schéma n’a changé.`,
      note: (tool, field) => `${tool} renvoie désormais ${field} depuis la détection des fichiers de configuration sans lancer de sous-processus.`,
    },
    docs: {
      title: 'Conversion OpenDocument, EPUB, EML et ICS et RAG conscient des documents',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument et doc_to_markdown lisent désormais six formats de plus : ${f.converters}. OpenDocument couvre .odt, .ods et .odp ; EPUB lit container.xml et le spine OPF sur ${f.chapters} chapitres au plus ; EML gère les en-têtes, le multipart, le quoted-printable, le base64 et un repli HTML ; ICS analyse les lignes repliées VEVENT et VTODO de la RFC 5545. Les tableaux ODT, les feuilles ODS et les tableaux CSV s’arrêtent à ${f.tableRows} lignes. rag_index_workspace convertit et indexe désormais ${f.formats}. Un document converti peut peser jusqu’à ${f.maxMiB} MiB et son Markdown est plafonné à ${f.maxChars} caractères ; les fichiers texte gardent la limite de ${f.maxTextBytes} octets. Aucun outil ni schéma n’a changé.`,
      note: 'Les documents illisibles et les conversions vides sont ignorés pendant l’indexation RAG et ne font pas échouer toute l’exécution du workspace.',
    },
    intel: {
      title: 'Flux de recherche, Wikipédia et données CVE/OSV dans web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch accepte désormais ${f.schemes}. rss: et feed: analysent RSS 2.0 et Atom avec décodage CDATA et des entités, jusqu’à ${f.rssItems} éléments. sitemap: lit urlset et sitemapindex, jusqu’à ${f.sitemapEntries} entrées. arxiv: cherche par ID ou requête et renvoie jusqu’à ${f.arxivPapers} articles avec jusqu’à ${f.authors} auteurs et des liens PDF. wiki: renvoie un résumé REST de Wikipédia pour l’anglais ou <lang>/<title>, avec un extrait jusqu’à ${f.wikiChars} caractères. cve: et osv: renvoient les détails OSV.dev /v1/vulns/<id> jusqu’à ${f.osvDetails} caractères, jusqu’à ${f.osvAliases} alias, ${f.osvAffected} entrées affected et ${f.osvRefs} références. Chaque mode utilise le fetch protégé contre le SSRF avec ses limites d’octets : flux ${f.feedMiB} MiB, sitemaps ${f.sitemapMiB} MiB, Wikipédia ${f.wikiKiB} KiB et OSV ${f.osvMiB} MiB. Le point d’entrée authentifié ${f.endpoint} utilise la portée ${f.scope}. Aucun outil ni schéma n’a changé.`,
      note: 'Un préfixe, un id, un code de langue ou une URL invalide renvoie une simple note d’erreur ; rien n’est deviné.',
    },
    containers: {
      title: 'Inspection Docker et Compose en lecture seule',
      badge: 'app_list',
      body: (f) =>
        `app_list ajoute désormais ${f.appsListFields}. hostContainers vient de docker ps -a --no-trunc --format '{{json .}}' avec un délai de ${f.timeout}, en lecture seule, sans shell et limité à ${f.maxContainers} conteneurs ; chaque entrée a un id de ${f.idChars} caractères, un nom, une image, un statut, un état, des ports, une date de création et les étiquettes de projet et service Compose. composeFiles examine les quatre fichiers racine ${f.composeFiles} jusqu’à ${f.maxComposeKiB} KiB chacun et rapporte les services, images, ports et noms de clés d’environnement seulement, jamais les valeurs. Si Docker manque, la liste reste disponible sans conteneurs. Le point d’entrée authentifié ${f.endpoint} avec la portée ${f.scope} renvoie engine, containers et composeFiles. ${f.testField} rapporte aussi les chaînes d’outils de diagnostic détectées sans lancer de commande. Aucun outil ni schéma n’a changé.`,
      note: 'Les valeurs d’environnement Compose ne sont jamais renvoyées ; seuls les noms de clés et les ports déclarés sont lus.',
    },
    skillRepo: {
      title: 'Skills depuis n’importe quel dépôt Git public',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse et skill_import acceptent repo: owner/repo, owner/repo@skill, une page GitHub, GitLab, Codeberg ou skills.sh, ou toute URL Git https publique, avec ref et path facultatifs ; skill_import avec all: true installe toutes les skills trouvées. Un import enregistre tout le dossier de la skill, scripts, références et fichiers binaires compris, et liste les liens symboliques et fichiers cachés dans skippedFiles. Les limites sont ${f.maxFiles} fichiers et ${f.maxTotalMiB} MiB par skill via ${f.envTotal}, et ${f.maxSkillKiB} KiB par SKILL.md via ${f.envSkill}. Réimporter le même contenu n’écrit rien (unchanged) ; un contenu différent exige overwrite: true, et les fichiers locaux absents du dépôt restent listés dans extraFiles. skill_read accepte file et renvoie du texte ou une URL de données binaire. Git tourne sous le garde SSRF avec un délai de ${f.gitTimeout}, hooks, filtres, identifiants et liens symboliques désactivés ; rien n’est exécuté, les dépôts privés ne sont pas pris en charge, les résultats du scanner d’empoisonnement reviennent en warnings et les skills importées restent candidates de la porte. Aucun outil, groupe ou profil n’a été ajouté.`,
      note: (tools) => `${tools} : un dépôt absent, une ref inconnue ou une URL avec identifiants renvoie une erreur lisible et n’enregistre rien.`,
    },
    pkgAudit: {
      title: "Recherche de paquets dans les registres et audit des dépendances",
      badge: "pkg:",
      body: (f) =>
        `web_fetch accepte pkg:<écosystème>/<nom> pour ${f.ecosystems} : npm, PyPI, crates.io, le proxy Go et Docker Hub, et renvoie la dernière version, la licence quand le registre la fournit, une description jusqu’à ${f.descriptionChars} caractères, la page d’accueil et des extras du registre. Les appels utilisent le fetch protégé contre le SSRF avec une limite de réponse de ${f.maxRegistryMiB} MiB et un délai de ${f.timeout} (minimum ${f.timeoutMin}). Le point d’entrée authentifié ${f.endpoint} avec la portée ${f.scope} audite les dépendances runtime du SBOM du workspace : ?limit= vaut ${f.auditLimitDefault} par défaut, borné à ${f.auditLimitMin}–${f.auditLimitMax}, avec ${f.concurrency} requêtes simultanées et un délai de ${f.lookupTimeout} par requête. Chaque entrée est classée ${f.statuses} ; les requêtes échouées restent unverified et ne font pas échouer l’audit. Aucun outil ni schéma n’a changé.`,
      note: "L’audit lit uniquement les dépendances runtime et n’installe, ne met à jour ni n’exécute jamais un paquet.",
    },
    configValidate: {
      title: "Validation de configuration, Dockerfile et Actions, plus conversion JSONL et SVG",
      badge: "config-validate",
      body: (f) =>
        `La console valide la configuration du workspace sans sous-processus : syntaxe JSON (commentaires permis dans tsconfig, jsconfig et les fichiers .vscode), versions génériques, URL HTTP et scripts d’installation dans package.json, images de base non épinglées, ADD distant, curl/wget envoyé à un shell, secrets écrits en dur dans ENV/ARG et USER absent dans les Dockerfile, et workflows GitHub Actions avec pull_request_target et des refs pull request head, des branches d’action mutables, permissions: write-all et des expressions github.event non fiables dans les étapes run. ${f.rules} règles vérifient jusqu’à ${f.maxFiles} fichiers de ${f.maxFileKiB} KiB au plus jusqu’à la profondeur ${f.depth}, ignorent ${f.ignoredDirs} dossiers de build et de dépendances et s’arrêtent à ${f.maxFindings} constats. GET ${f.endpoint} avec la portée ${f.scope} renvoie les compteurs, truncated et les constats ; les chemins restent dans le résolveur de racines du workspace. doc_to_markdown et convertDocument convertissent aussi JSONL/NDJSON (jusqu’à ${f.jsonlMaxLines} enregistrements, tableau jusqu’à ${f.jsonlMaxKeys} clés) et SVG (titre, description, taille, viewBox et jusqu’à ${f.svgTextMaxNodes} nœuds texte). Aucun outil ni schéma n’a changé.`,
      note: "JSONL et SVG sont des cibles de conversion dans doc_to_markdown ; la liste de formats de rag_index_workspace reste inchangée.",
    },
    statusDoctor: {
      title: "Contrôles de statut des services et docteur unifié du workspace",
      badge: "status:",
      body: (f) =>
        `web_fetch accepte status:<service> pour ${f.aliases} et toute URL Statuspage v2 (une URL https sans .json reçoit /api/v2/summary.json), avec le fetch protégé contre le SSRF, une limite de ${f.maxBytesMiB} MiB et un délai de ${f.timeout} (minimum ${f.timeoutMin}). Il renvoie l’indicateur et la description de la page, jusqu’à ${f.degradedMax} composants non opérationnels et jusqu’à ${f.incidentMax} incidents actifs via ${f.webIntelEndpoint}. Le point d’entrée authentifié ${f.doctorEndpoint} avec la portée ${f.doctorScope} construit un rapport du workspace en lecture seule : métriques du projet, résumé SBOM, audit des clés d’environnement, validation de configuration, chaînes d’outils de diagnostic et nombre de fichiers Compose. Le score part de ${f.scoreStart} et reste dans ${f.scoreMin}–${f.scoreMax} avec la note ${f.grades} : les erreurs de configuration coûtent jusqu’à ${f.errorPenalty}, les avertissements jusqu’à ${f.warningPenalty}, les clés manquantes du modèle d’environnement jusqu’à ${f.envPenalty}, et l’absence de tests ou de CI ${f.missingTestsPenalty} chacun. Il renvoie jusqu’à ${f.maxRecommendations} recommandations et ${f.topFindings} constats principaux, garde les chemins dans le résolveur de racines du workspace et ne lance aucun sous-processus. Aucun outil ni schéma n’a changé.`,
      note: "Le contrôle de statut ne lit que des données publiques de statut ; le docteur est en lecture seule et ne modifie jamais le workspace.",
    },
    builtinSkills: {
      title: "skill_read lit les playbooks intégrés",
      badge: "skill_read",
      body: (f) =>
        `skill_read résout désormais les ${f.count} playbooks intégrés (${f.playbooks}) comme skills intégrées. Passez le nom court ${f.prefix}<id> ou l’URI exacte ${f.baseUri}${f.prefix}<id>/${f.files} ; l’enregistrement a la source builtin, un fichier ${f.files}, un frontmatter YAML et le texte du playbook. Lire un playbook intégré n’enregistre rien. Une skill enregistrée avec le même nom court reste prioritaire ; l’URI skill:// exacte sélectionne la copie intégrée. Une skill intégrée n’a pas de dossier sur le disque, donc file renvoie une erreur pour elle, et le contrôle des secrets s’exécute avant de renvoyer le playbook. Aucun outil, groupe ou profil n’a été ajouté.`,
      note: "Les playbooks intégrés restent en lecture seule ; le guide polonais de première connexion est une documentation et aucun enregistrement de skill n’est écrit.",
    },
  },
  statsTitle: 'Chiffres du code du serveur',
  stats: {
    ftsTerms: 'Termes FTS5 par requête au sidecar, max',
    ftsCandidates: 'Ids de fragments candidats : défaut / plafond',
    ragChunksEnv: 'Plage d’env fragments RAG (min–max)',
    ragBytesEnv: 'Plage d’env octets RAG (MiB)',
    osvBytes: 'Limite de réponse OSV (MiB)',
    osvTimeout: 'Délai OSV (ms)',
    osvAdvisories: 'Avis par paquet, max',
    rootTools: 'Outils avec racines supplémentaires',
    evalTasks: 'Tâches d’évaluation + épreuves de refus',
    evalGate: 'Acceptation : tâches / refus',
    workspaceStates: 'États du diagnostic d’espace de travail',
    approvalFields: 'Champs de approval.expired',
    webProviders: 'Fournisseurs de recherche web',
    docsCache: 'TTL du cache de documentation (min)',
    dbKinds: 'Types de cible de base en lecture seule',
    symbolLanguages: 'Langages du squelette de symboles',
    diagTools: 'Outils de diagnostic compilateurs et linters',
    docFormats: 'Formats de document convertis et indexés',
    intelModes: 'Modes de recherche et flux dans web_fetch',
    containerCap: 'Conteneurs hôtes lus, max',
    skillRepoFiles: 'Fichiers par skill de dépôt, max',
    pkgEcosystems: "Écosystèmes de paquets dans pkg:",
    depAuditLimit: "Limite d’audit par défaut / max",
    configFiles: "Fichiers de configuration vérifiés, max",
    configRules: "Règles de validation config/CI",
    statusAliases: "Alias de services Statuspage",
    playbooks: "Playbooks intégrés dans skill_read",
  },
  statsNote: (version) =>
    `Lu dans le code du serveur, le schéma et evaluations/v1 à la v${version} par scripts/new-features-data.mjs. Aucun outil ajouté et aucun seuil modifié.`,
  sourceLabel: 'Sources',
}
