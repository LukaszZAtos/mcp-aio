/*
  La version française du catalogue anglais. Même forme, vérifiée par `Copy`
  et chargée uniquement quand le français est choisi.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import type { Copy } from './en'
import { shellFr } from './shell/fr'
/* Nav copy lives in ./shell/fr.ts so the first load stays small; its entries keep the same shape, e.g. { id: 'start', label: ... }. */

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })
const pct = (value: number, digits = 0) => `${fmt(value, digits)}\u00A0%`
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = '15 déc. 2026'
/* French has two plural forms: singular for 0 and 1, plural for everything else. */
const plural = (count: number, forms: { one: string; other: string }) =>
  Math.abs(count) < 2 ? forms.one : forms.other
export const fr: Copy = {
  ...shellFr,
  cost: {
    heading: {
      eyebrow: 'Pourquoi c’est rentable',
      title: 'Le temps d’un agent se perd en quatre coûts',
      sub: 'Temps, argent, contexte et risque\u00A0: chacun est mesuré, aucun n’est affirmé sans preuve.',
    },
    cards: [
      {
        kicker: 'Temps',
        title: 'Un savoir qui ne repart jamais de zéro',
        body: 'La mémoire, les compétences, les objectifs, le plan partagé et les passations vivent dans un seul dossier. Une nouvelle session lit le briefing et reprend là où la précédente s’est arrêtée, au lieu de redécouvrir le projet.',
        points: [
          'Un briefing ouvre une session avec les racines, le plan, les noms de secrets, les dernières passations et les mémoires qui correspondent à l’objectif.',
          'Les compétences sont des procédures stockées une fois, avec versions, diffs et retour arrière\u00A0: l’agent suivant lit les étapes au lieu de les redériver.',
          'Deux agents sur le même dossier partagent le même savoir, avec une attribution par écriture et des baux de chemin au lieu de collisions.',
          'Une passation avec fait, suite et blocages est la continuation la moins chère qui existe.',
        ],
      },
      {
        kicker: 'Argent',
        title: 'Moins de dépense de modèle par tâche terminée',
        body: `Chaque appel est tracé avec sa taille et son coût estimé, un outil de budget prévoit les 14 prochains jours et ${FACTS.profiles} profils clients n’exposent que les groupes dont une session a besoin. Les outils assistés accomplissent cinq tâches sans clé et sans réseau.`,
        points: [
          `Le profil passerelle garde ${MEASURED.manifest.gateway.tools} outils en contexte\u00A0: ${fmt(MEASURED.manifest.gateway.tokens)} jetons contre ${fmt(MEASURED.manifest.full.tokens)} pour le profil complet, soit ${pct(gatewaySavedPct, 0)} de jetons de schéma en moins par tour.`,
          'Des catalogues ajustés par profil, de la passerelle au profil complet\u00A0: une session de programmation ne paie jamais pour des groupes qu’elle ne peut pas appeler.',
          'Cinq outils assistés locaux — résumé, revue de diff, message de commit, explication d’erreur et journal des modifications — n’envoient rien et ne coûtent rien.',
          'Un processus sur votre machine remplace un siège payant pour la mémoire, l’hébergement, les aperçus et une page d’état.',
        ],
      },
      {
        kicker: 'Ressources',
        title: 'Le budget de contexte le plus strict que vous puissiez imposer',
        body: 'Une fenêtre de contexte est ce qu’un agent dépense le plus rarement, et chaque résultat est repayé à chaque tour suivant. Les outils plafonnent chaque sortie, le journal de traces enregistre le coût et les outils de budget transforment la dépense en prévision.',
        points: [
          'Chaque résultat d’outil est plafonné, début et fin conservés, pour qu’un journal emballé ne puisse pas remplir une fenêtre.',
          'usage_report et trace_analyze nomment les appels les plus lourds, les appels répétés et les jetons gaspillés.',
          'Les journaux de processus sont un anneau avec un curseur d’offset, pour qu’une seconde lecture ajoute au lieu de répéter.',
          'Le travail en arrière-plan est plafonné\u00A0: processus, caractères de journal et enregistrements terminés ont tous une limite.',
        ],
      },
      {
        kicker: 'Risque',
        title: 'Moins de clés, moins de copies, moins d’accidents',
        body: 'Les clés restent chiffrées et n’atteignent jamais le modèle. Les fichiers restent dans l’espace de travail. Les écritures sont atomiques. Une seule sortie filtrée masque les valeurs stockées dans les résultats, les invites, les traces, les journaux et les réponses d’API.',
        points: [
          'AES-256-GCM au repos\u00A0; secret_list ne répond qu’avec les noms et les longueurs.',
          '{{secret:name}} est remplacé dans le processus, pour qu’une clé d’API ne figure jamais dans une invite.',
          'Les chemins sont résolus dans leur racine\u00A0: chemins absolus, évasions par .. et liens symboliques sont refusés.',
          'Les règles de politique et le portail de consentement placent une décision humaine devant un appel risqué.',
        ],
      },
    ],
    stats: [
      { value: `${FACTS.groups}`, label: 'groupes que vous pouvez masquer', note: 'Un profil n’expose que les groupes dont une session a besoin.' },
      { value: `${FACTS.profiles}`, label: 'profils clients', note: 'passerelle, minimal, programmation, orchestrateur, recherche, ops et complet.' },
      { value: pct(gatewaySavedPct, 0), label: 'de schéma en moins par tour', note: 'Le profil passerelle garde l’ensemble d’outils passerelle en contexte au lieu du catalogue.' },
    ],
    filter: {
      title: 'Réduire le catalogue avant le premier tour',
      body: 'Les définitions d’outils sont payées à chaque connexion, avant que le modèle lise la tâche. Un profil choisit les groupes dont un client a besoin\u00A0: Cursor et Claude Code peuvent utiliser le profil programmation, un agent de recherche le profil recherche, et le profil passerelle place quatre méta-outils (tool_search, tool_describe, tool_dispatch, code_mode_exec) plus submit_feedback devant le reste.',
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'Une session de programmation paie pour les groupes de programmation, pas pour tout le catalogue.',
    },
    advice: {
      title: 'Ce que les outils de budget disent à l’agent',
      items: [
        'budget_status montre la dépense par rapport à la limite, et budget_forecast projette les 14 prochains jours à partir de l’historique et des tâches prévues.',
        'usage_report nomme les appels les plus lourds, les appels répétés et les jetons gaspillés.',
        'trace_analyze transforme la latence, les échecs et la dépense de jetons en un tableau par outil.',
        'route_report montre quel modèle a traité chaque tâche et ce qu’aurait coûté la route la moins chère.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Passerelle', blurb: `${MEASURED.manifest.gateway.tools} outils passerelle en contexte, tout le catalogue derrière tool_search.` },
    minimal: { label: 'Minimal', blurb: 'Mémoire, compétences, environnement et sources. Le plus petit schéma qui vaille la peine.' },
    coding: { label: 'Programmation', blurb: `Fichiers, git, tests, bac à sable, mémoire, compétences et artefacts\u00A0: ${fmt(MEASURED.manifest.coding.tools)} outils.` },
    orchestrator: { label: 'Orchestrateur', blurb: 'Baux de chemin, contrats, objectifs et passations pour plusieurs agents sur un dossier.' },
    research: { label: 'Recherche', blurb: 'RAG, graphe de connaissances, web, HTTP, invites et sources, en lecture seule.' },
    ops: { label: 'Ops', blurb: 'Traces, budget, flux de travail, automatisations, SQLite et pont MCP.' },
    full: { label: 'Complet', blurb: 'Tous les groupes du registre, sans aucun filtre.' },
  },
  catalogue: {
    head: {
      eyebrow: 'Le catalogue',
      title: `${FACTS.tools} outils dans ${FACTS.groups} groupes`,
      sub: 'Chaque groupe, chaque nombre, chaque profil client et ce que chacun paie avant la tâche.',
      note: `Le registre compte ${fmt(entries)} entrées car trois outils figurent dans deux groupes\u00A0; ${FACTS.tools} est le nombre d’outils distincts.`,
    },
    compare: {
      title: 'Le même serveur en sept tailles',
      sub: 'Chaque profil client décide de la part du catalogue qu’une session paie avant de lire la tâche.',
      note: `Mesuré sur un tools/list en direct de ${MEASURED.ref}, le ${date}, avec le tokenizer du serveur gpt-tokenizer r50k_base (BPE léger chargé à la demande), le même que la trace. Les ${FACTS.profiles} profils sont livrés avec le serveur\u00A0; un profil filtre le catalogue, il ne démarre pas un second serveur. Passerelle, programmation, orchestrateur, ops et complet peuvent écrire\u00A0; minimal et recherche s’ouvrent en lecture seule.`,
      chartTitle: 'Poids de tools/list par profil, en jetons estimés',
      logNote: 'échelle logarithmique · une réponse tools/list · source ·',
      tableCaption: `Outils, groupes et jetons estimés de tools/list par tour pour les sept profils clients, mesurés le ${date}.`,
      columns: { profile: 'Profil', tools: 'Outils', groups: 'Groupes', tokens: 'Jetons', saved: 'Économie' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Rechercher dans les groupes d’outils',
    searchPlaceholder: `Rechercher ${FACTS.groups} groupes`,
    profileFilterAria: 'Filtrer par profil client',
    all: 'Tous',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${fmt(shown)} sur ${fmt(groups)} ${plural(groups, { one: 'groupe', other: 'groupes' })} · ${fmt(count)} ${plural(count, { one: 'entrée de groupe', other: 'entrées de groupe' })}${meta ? ` · profil ${meta.label.toLowerCase()}, ${meta.access === 'read' ? 'lecture seule' : 'écriture'}` : ''}`,
    showAll: (groups: number) => `Afficher les ${fmt(groups)}`,
    noMatch: (query: string) => `Aucun groupe ne correspond à «\u00A0${query}\u00A0». Essayez mémoire, git, hébergement ou audit.`,
    selection: {
      heading: 'Choisir le bon outil',
      intro: `tool_search sur ${fmt(MEASURED.selection.queries)} commandes réalistes (30 en polonais, 30 en anglais), mesuré dans le profil passerelle.`,
      chartTitle: `Qualité de sélection des outils sur ${fmt(MEASURED.selection.queries)} requêtes`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: pct(MEASURED.selection.top1, 1), tone: 'brand' as const },
        { label: 'top-3', value: MEASURED.selection.top3, display: pct(MEASURED.selection.top3, 1), tone: 'proof' as const },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: fmt(MEASURED.selection.mrr, 3), tone: 'amber' as const },
      ],
      note: 'Le MRR est le rang réciproque moyen sur une échelle de 0 à 1\u00A0; sa barre partage l’axe de 0 à 100. source ·',
      tableCaption: `Précision de tool_search sur ${fmt(MEASURED.selection.queries)} requêtes, rapport R2, mesurée le ${date}.`,
      columns: { measure: 'Mesure', result: 'Résultat' },
      rows: [
        { label: 'précision top-1', value: `${pct(MEASURED.selection.top1, 1)} (${fmt(MEASURED.selection.hitsTop1)} sur ${fmt(MEASURED.selection.queries)})` },
        { label: 'précision top-3', value: `${pct(MEASURED.selection.top3, 1)} (${fmt(MEASURED.selection.hitsTop3)} sur ${fmt(MEASURED.selection.queries)})` },
        { label: 'MRR', value: `${fmt(MEASURED.selection.mrr, 3)} (${fmt(MEASURED.selection.rawMrr, 4)} brut)` },
        { label: 'requêtes sans résultat', value: fmt(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Deux limites qui tiennent',
      charsLabel: 'caractères par résultat',
      charsNote: `Environ ${fmt(MEASURED.resultCap.tokens)} jetons, ${pct(Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100), 0)} d’une fenêtre de ${fmt(MEASURED.window)} jetons. Le début et la fin sont conservés.`,
      groupsLabel: 'groupes dans le profil programmation',
      groupsNote: 'Chaque outil qu’une session de programmation recherche, et rien qu’elle ne puisse pas appeler.',
    },
    reference: {
      linkLabel: 'La référence du catalogue',
      suffix: 'décrit chaque outil, chaque argument et chaque résultat.',
    },
    results: {
      eyebrow: 'Résultats et erreurs · 0.1.64',
      title: 'Résultats compacts, erreurs plus claires',
      sub: `${fmt(RESULTS.tools)} outils de lecture et de liste fréquemment utilisés renvoient des lignes de décision compactes par défaut. Les jetons de résultat baissent de ${pct(RESULTS.reductionPct, 1)}, de ${fmt(RESULTS.fullTokens)} à ${fmt(RESULTS.compactTokens)}, et detail: "full" renvoie encore la charge complète.`,
      statValue: pct(RESULTS.reductionPct, 1),
      statLabel: 'de jetons de résultat en moins',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} jetons sur ${fmt(RESULTS.tools)} outils de lecture/liste.`,
      points: [
        {
          title: 'Lignes compactes par défaut, complètes sur demande',
          body: 'Onze outils de lecture/liste gardent des identifiants stables, plus le nom/titre et le statut dans chaque ligne\u00A0; detail: "full" renvoie la charge complète précédente.',
        },
        {
          title: 'Les erreurs portent une aide',
          body: 'Chaque erreur garde son code et ajoute une aide avec l’étape de réparation\u00A0; la validation de schéma nomme le champ, le type et les valeurs autorisées.',
        },
        {
          title: 'L’élicitation demande un paramètre manquant',
          body: 'Un client doté de la capacité d’élicitation qui omet un paramètre de lecture requis reçoit un formulaire input_required (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name)\u00A0; les autres clients gardent l’erreur INVALID_ARGUMENTS avec une aide.',
        },
        {
          title: 'Pagination par curseur',
          body: 'Les outils de liste acceptent cursor et limit et renvoient un nextCursor de premier niveau (null sur la dernière page) plus un objet pagination partagé\u00A0; les anciens offset et limit fonctionnent encore.',
        },
      ],
      chartTitle: `Jetons de résultat sur ${fmt(RESULTS.tools)} outils de lecture/liste\u00A0: charge complète contre défaut compact`,
      chartNote: `jetons estimés, ceil(caractères / 4) · source · console/docs/proof-agent-ux/results.md · results.json · ${date}`,
      bars: [
        { label: 'Complet', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' as const },
        { label: 'Compact', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' as const },
      ],
      tableCaption: `Jetons de résultat pour les ${fmt(RESULTS.tools)} outils de lecture/liste mesurés, charge complète contre défaut compact, mesurés le ${date}.`,
      rows: [
        { label: 'Outils de lecture/liste mesurés', value: fmt(RESULTS.tools) },
        { label: 'Jetons de la charge complète', value: fmt(RESULTS.fullTokens) },
        { label: 'Jetons du défaut compact', value: fmt(RESULTS.compactTokens) },
        { label: 'Jetons économisés', value: `${pct(RESULTS.reductionPct, 1)} (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'source ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Outils par groupe',
      intro: `Les ${FACTS.groups} groupes du registre, du plus grand au plus petit. Trois outils figurent dans deux groupes, les barres totalisent donc ${fmt(entries)} entrées pour ${FACTS.tools} outils distincts.`,
      chartTitle: `Nombre d’outils dans chacun des ${FACTS.groups} groupes`,
    },
    groups: [
      { id: 'environment', name: 'Environnement' },
      { id: 'memory', name: 'Mémoire' },
      { id: 'skills', name: 'Compétences' },
      { id: 'evolution', name: 'Évolution' },
      { id: 'graph', name: 'Graphe' },
      { id: 'governance', name: 'Gouvernance' },
      { id: 'audit', name: 'Audit' },
      { id: 'product', name: 'Produit' },
      { id: 'sources', name: 'Sources' },
      { id: 'tasks', name: 'Tâches' },
      { id: 'agent_self', name: 'Agent lui-même' },
      { id: 'agents', name: 'Agents' },
      { id: 'secrets', name: 'Secrets' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Web' },
      { id: 'files', name: 'Fichiers' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Déploiement' },
      { id: 'test', name: 'Tests' },
      { id: 'outcomes', name: 'Résultats obtenus' },
      { id: 'reflections', name: 'Réflexions' },
      { id: 'promotion', name: 'Promotion' },
      { id: 'trajectory', name: 'Trajectoire' },
      { id: 'evaluation', name: 'Évaluation' },
      { id: 'routing', name: 'Routage' },
      { id: 'budget', name: 'Budget' },
      { id: 'optimization_advice', name: 'Conseils d’optimisation' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'Pont MCP' },
      { id: 'inference', name: 'Inférence' },
      { id: 'automations', name: 'Automatisations' },
      { id: 'sandbox', name: 'Bac à sable' },
      { id: 'traces', name: 'Traces' },
      { id: 'handovers', name: 'Passations' },
      { id: 'tokens', name: 'Jetons' },
      { id: 'apps', name: 'Applications' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Navigateur' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Flux de travail' },
      { id: 'prompts', name: 'Invites' },
      { id: 'processes', name: 'Processus' },
      { id: 'orchestrator', name: 'Orchestrateur' },
      { id: 'dojo_scheduler', name: 'Planificateur Dojo' },
      { id: 'gateway', name: 'Passerelle' },
      { id: 'goals', name: 'Objectifs' },
      { id: 'optimization_journal', name: 'Journal d’optimisation' },
      { id: 'mcp_apps', name: 'MCP Apps' },
      { id: 'artifacts', name: 'Artefacts' },
      { id: 'discovery', name: 'Découverte' },
      { id: 'feedback', name: 'Retours' },
      { id: 'instincts', name: 'Instincts de projet' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Sept profils clients, un seul serveur',
      desc: `Passerelle, minimal, programmation, orchestrateur, recherche, ops et complet sont des noms de profil sur une seule connexion. Chaque profil choisit les groupes qu’une session peut appeler. Les sept aboutissent au même serveur, qui répond avec ${FACTS.tools} outils dans ${FACTS.groups} groupes.`,
      server: 'Un serveur',
      tools: `${FACTS.tools} outils`,
      groups: `${FACTS.groups} groupes`,
      folder: 'un dossier',
      caption: 'Noms de profils et accès depuis `src/profile-data.ts`\u00A0; les nombres depuis `src/facts.ts`, vérifiés contre le registre à la version ' + FACTS.version + '. Un profil filtre le catalogue\u00A0; il ne démarre jamais un second serveur.',
    },
  },
  inside: {
    heading: {
      eyebrow: 'Dans la console',
      title: 'Huit thèmes, six langues, un seul jeu de jetons',
      sub: 'Aucune vue de la console ne nomme une couleur ou un mot\u00A0; les deux viennent d’un magasin.',
    },
    themes: {
      title: 'Un thème est un ensemble de couleurs, pas une couche de peinture',
      sub: 'Huit palettes, quatre paires de contraste, et la suite 81 qui échoue sous le plancher.',
      foldTitle: 'Tableau des thèmes · 8 lignes',
      required: 'texte sur fond 4.5:1 · texte atténué sur surface 4.5:1 · accent sur fond 4.5:1 · accent sur surface 3:1',
      columns: { theme: 'Thème', accent: 'Accent', contrast: 'Contraste' },
      defaultLabel: 'défaut',
      looks: {
        phosphor: 'Terminal rétro\u00A0: verre noir, phosphore orange, lignes de balayage',
        paper: 'Clair et minimal\u00A0: cartes blanches, texte encre',
        graphite: 'Gris foncé avec un accent bleu froid',
        sand: 'Beige chaud et brun, agréable en plein jour',
        nord: 'Bleu-gris froid dans le style nordique',
        contrast: 'Noir et blanc avec des signaux vifs, pour une vue faible',
        solarized: 'Solarized Light\u00A0: papier crème, encre sarcelle',
        pastel: 'Rose doux et violet, contraste atténué',
      },
      note: 'La suite 82 parcourt ensuite chaque ligne sous console/src et échoue sur une variante dark:, une nuance de palette, une classe de couleur arbitraire ou une couleur de graphique codée en dur. Une exception existe\u00A0: les pastilles d’aperçu qui doivent montrer un autre thème avant qu’il soit choisi.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Le polonais par défaut, six langues dans la console',
      subInline: `Un catalogue par langue, ${fmt(7950)} clés, changées sans rechargement.`,
      stats: [
        { value: fmt(7950), label: 'clés dans chaque catalogue', note: 'pl.ts est la liste des clés\u00A0; en.ts, de.ts, es.ts, uk.ts et fr.ts portent chacun les mêmes 7\u202F950 clés.' },
        { value: '6', label: 'langues actives', note: 'pl, en, de, es, uk et fr sont câblées dans console/src/lib/i18n.ts.' },
        { value: '53', label: 'routes de la console', note: 'La console compte aujourd’hui 53 routes et 52 vues ; l’audit du 18 décembre 2026 en a couvert 50 à 375/768/1024/1440 px en six langues avec 0 débordement, 0 texte polonais en anglais et 0 constat de mise en page.' },
        { value: '14', label: 'lettres polonaises restantes dans le code', note: 'Un fichier, src/server/trace-prompt-optimizer.ts. Le carnet de retard les laisse baisser, jamais monter.' },
      ],
      keysHeading: 'Clés dans chaque catalogue actif',
      keysChartTitle: 'Clés de traduction dans chaque catalogue actif',
      keysFoldTitle: 'Tableau des clés · 9 lignes',
      keysTableCaption: 'Clés par catalogue actif et routes qui les lisent',
      keysTableHeaders: { measure: 'Mesure', value: 'Valeur' },
      keysIn: (id: string) => `clés dans ${id}.ts`,
      consoleRoutes: 'routes de la console',
      consoleViews: 'vues de la console',
      polishLetters: 'lettres polonaises restantes dans le code',
      points: [
        { title: 'Aucun rechargement', body: 'Paramètres → Langue, une ligne de la barre latérale et l’écran de connexion changent la langue. App la fixe avant le rendu de l’arbre et rend à nouveau chaque vue.' },
        { title: 'Le texte du serveur suit aussi', body: 'console/src/server/i18n-server.ts résout ?lang, puis Accept-Language, puis le polonais, pour pl, en, de, es, uk et fr. Les enregistrements de démonstration et le texte du serveur répondent dans cette langue.' },
        { title: 'Pluriels et dates par Intl', body: 'plural() choisit la forme avec Intl.PluralRules, et formatNumber, formatDate et formatRelative utilisent pl-PL, en-GB, de-DE, es-ES, uk-UA ou fr-FR, pour qu’un pied de tableau et un axe de graphique s’accordent.' },
        { title: 'Le français arrive avec la forme de politesse', body: 'Le français («\u00A0vous\u00A0») arrive comme sixième catalogue dans console/src/lib/locales/fr.ts, avec le sélecteur de langue, ?lang=fr et l’audit des 50 routes du 18 décembre 2026 dans console/docs/proof-i18n/widths.md.' },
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
      eyebrow: 'Questions',
      title: 'Posées avant la première installation',
      sub: 'Clés, coût, données, hôtes et limites, avec les réponses du dépôt.',
    },
    items: [
      {
        q: 'Faut-il une clé d’API pour commencer\u00A0?',
        a: 'Non. Installez le paquet, enregistrez-le auprès de votre hôte, et tous les outils locaux fonctionnent\u00A0: fichiers, mémoire, compétences, git, tests, SQLite et bac à sable. Les cinq outils assistés — résumé, revue de diff, message de commit, explication d’erreur et journal des modifications — répondent à partir du texte fourni, sans clé et sans réseau. Une clé n’est nécessaire que pour l’inférence et les fonctions qui appellent un modèle.',
      },
      {
        q: 'Le paquet est-il sur npm\u00A0?',
        a: 'Pas encore. Construisez-le dans le dépôt avec npm pack et installez l’archive, comme le montrent les trois étapes ci-dessus. La copie installée fonctionne depuis son propre node_modules et ne remonte jamais dans le dépôt.',
      },
      {
        q: 'Quels hôtes fonctionnent avec\u00A0?',
        a: 'Les vingt hôtes de console/docs/hosts fonctionnent, dont Claude Code, Cursor, VS Code et Kiro.',
      },
      {
        q: 'Où vivent mes données\u00A0?',
        a: 'Dans un seul dossier, AGENT_ENV_HOME. L’état est en JSON et SQLite, les compétences sont des dossiers avec un SKILL.md, les secrets sont des fichiers chiffrés en 0600. Rien ne se cache dans une base que vous ne pouvez pas lire\u00A0: ls, diff, tar et rm fonctionnent dessus.',
      },
      {
        q: 'Combien coûte l’exécution\u00A0?',
        a: 'La licence est MIT, sans siège, abonnement ni offre hébergée. Vous payez le modèle que vous utilisez déjà, et les outils de budget mesurent, plafonnent et prévoient cette dépense avant qu’elle ne vous surprenne. Les outils assistés locaux ne coûtent rien.',
      },
      {
        q: 'Deux agents peuvent-ils partager un dossier\u00A0?',
        a: 'Oui. Les deux lisent la même mémoire, les mêmes compétences, les mêmes objectifs et les mêmes passations, et chaque écriture enregistre l’agent et la session. Un bail de chemin empêche deux agents de toucher aux mêmes fichiers, un contrat fixe l’interface avant que l’un ou l’autre n’écrive du code, et une passation transmet le travail avec fait, suite et blocages.',
      },
      {
        q: 'Docker ou un navigateur sont-ils requis\u00A0?',
        a: 'Non. Docker n’est nécessaire que pour les outils d’hébergement app_*, un navigateur de la famille Chromium que pour browser_*, et un jeton Cloudflare que pour Pages. Tout le reste tourne avec Node seul.',
      },
      {
        q: 'Comment est-ce testé\u00A0?',
        a: `${fmt(FACTS.suites)} suites de tests exécutent le serveur et la console sur un dossier personnel temporaire, pour ne jamais toucher aux vraies données. Des jobs séparés utilisent un vrai Docker et un vrai Chromium. La CI lance les mêmes suites à chaque push sur main.`,
      },
      {
        q: 'Comment garder le contexte petit\u00A0?',
        a: `Choisissez un profil client\u00A0: programmation garde ${fmt(MEASURED.manifest.coding.tools)} outils de ${fmt(MEASURED.manifest.coding.groups)} groupes en contexte, passerelle garde ${fmt(MEASURED.manifest.gateway.tools)} outils au lieu de ${fmt(MEASURED.manifest.full.tools)}. Chaque résultat est aussi plafonné, pour qu’un long journal ne puisse pas remplir la fenêtre.`,
      },
      {
        q: 'Quelles sont les limites\u00A0?',
        a: 'Dites clairement dans Preuves\u00A0: le bac à sable est isolé par politique, pas par un hyperviseur\u00A0; la recherche RAG utilise un index lexical avec une tokenisation adaptée au code et mesure une médiane de 67,38 ms sur 393 fichiers et 5 367 fragments pour le jeu figé de 40 questions\u00A0; le navigateur lit une page par appel\u00A0; Pages a été testé contre un substitut local, pas un compte réel.',
      },
    ],
    noAnswerPrefix: 'Pas de réponse ici\u00A0?',
    issueLabel: 'Ouvrir un ticket',
    noAnswerSuffix: 'et la réponse s’ajoute à cette liste.',
  },
  footer: {
    blurb: 'Un serveur MCP et une console qui donnent à un agent de code mémoire, compétences, fichiers, bac à sable, objectifs, hébergement et piste d’audit, avec une vue pour l’humain qui regarde.',
    columns: [
      {
        title: 'Produit',
        links: [
          { label: 'Pourquoi c’est rentable', href: '/#savings' },
          { label: `Les ${FACTS.tools} outils`, href: '/#tools' },
          { label: 'Sécurité', href: '/#security' },
          { label: 'Console', href: '/#console' },
          { label: 'Fédération', href: '/#federation' },
          { label: 'Installer', href: '/#install' },
          { label: 'Questions', href: '/#faq' },
        ],
      },
      {
        title: 'Sous le capot',
        links: [
          { label: 'Contrôle des agents', href: '/#agents' },
          { label: 'Thèmes et langues', href: '/#inside' },
          { label: 'Preuves', href: '/#proof' },
          { label: 'Versions', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'README de la console', href: TOOL_REF },
          { label: 'Architecture', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Journal des modifications', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Dépannage', href: TOOL_REF },
        ],
      },
      {
        title: 'Dépôt',
        links: [
          { label: 'mcp-aio sur GitHub', href: REPO },
          { label: 'Tickets', href: ISSUES },
          { label: 'Licence MIT', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · licence MIT · Le serveur, la console et ce site vivent dans le dépôt mcp-aio.',
    versionLine: (page: string, product: string) => `cette page décrit la version ${page} · produit\u00A0: ${product}`,
  },
  catalogSearch: {
    eyebrow: 'Parcourir le catalogue',
    title: 'Trouver un outil sans connecter de serveur',
    sub: 'Le navigateur lit le vrai snapshot du dépôt. Choisissez un groupe ou tapez ce qu’il vous faut ; les noms et les descriptions restent en anglais, comme le serveur les fournit.',
    open: 'Ouvrir la recherche du catalogue',
    openHint: 'L’index des outils n’est chargé qu’au clic.',
    loading: 'Chargement de l’index des outils…',
  },
  notFound: {
    eyebrow: 'Erreur 404',
    title: 'Outil introuvable',
    sub: 'L’adresse ne correspond à aucune page. Elle a peut-être bougé, ou le lien comporte une faute de frappe.',
    primaryLabel: 'Retour à l’accueil',
    secondaryLabel: 'Lire la documentation',
    expectedLabel: 'attendu',
    pageToken: 'une page',
    gotLabel: 'obtenu',
    undefinedToken: 'indéfini',
    lookingPrefix: 'Vous cherchez quelque chose sur la page\u00A0? ',
    separator: ', ',
    conjunction: ' et ',
    suffix: ' sont à un clic.',
    links: [
      { href: '/#tools', label: 'le catalogue d’outils' },
      { href: '/#install', label: 'les étapes d’installation' },
      { href: '/#faq', label: 'les questions' },
    ],
  },
}
