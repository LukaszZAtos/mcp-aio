import type { InstallChooserCopy } from './install-chooser-en'

export const installChooserFr: InstallChooserCopy = {
  eyebrow: 'Installation par agent',
  title: 'J’utilise mon propre agent. Que dois-je faire ?',
  sub: 'Choisissez l’agent que vous utilisez déjà. Enregistrez ou lancez l’extrait exact, approuvez OAuth dans le navigateur au premier usage et vérifiez que mcp-aio liste cinq outils. Chaque configuration ci-dessous utilise le point de terminaison distant gateway.',
  legend: 'Quel agent utilisez-vous ?',
  hostCount: (count) => `${count} hôtes avec un chemin de configuration vérifié.`,
  endpointLabel: 'Point de terminaison',
  localStdioLabel: 'stdio local (depuis un checkout)',
  configPathLabel: 'Fichier de configuration',
  configBlockLabel: 'Configuration',
  commandBlockLabel: 'Commande',
  stepsLabel: 'Étapes',
  successLabel: 'Vous devez voir dans l’application',
  docsLabel: 'Doc de l’hôte',
  sourceNote: 'Chemins, options et commandes viennent du registre des hôtes et de console/docs/hosts. Aucune configuration ne stocke de valeur de jeton ; le jeton de secours est une référence à une variable d’environnement uniquement.',
  panelAria: (host) => `Étapes d’installation pour ${host}`,
  copyAria: (host, what) => `Copier ${what} pour ${host}`,
  blockAria: (host, what) => `${what} pour ${host}`,
  success: (host, tools) => `${host} : mcp-aio connecté avec cinq outils : ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Enregistrez cette configuration dans le fichier Claude Desktop de votre système, puis redémarrez Claude Desktop.',
        'Au premier usage, approuvez l’écran de consentement OAuth dans le navigateur. Ne mettez pas de jeton dans le fichier.',
        'Ouvrez Claude Desktop et vérifiez que mcp-aio liste cinq outils.',
      ],
    },
    'claude-code': {
      steps: [
        'Enregistrez cette configuration sous .mcp.json à la racine du projet, ou lancez la commande claude mcp add ci-dessous.',
        'Lancez claude dans ce dossier, approuvez le serveur MCP du projet, puis OAuth dans le navigateur.',
        'Lancez /mcp ou claude mcp list ; mcp-aio doit afficher une coche et cinq outils.',
      ],
      note: 'Claude Code exige "type": "http" pour une entrée url ; une entrée sans type est lue comme stdio et ignorée.',
    },
    cursor: {
      steps: [
        'Enregistrez cette configuration sous .cursor/mcp.json dans le projet, ou ~/.cursor/mcp.json pour tous les projets.',
        'Ouvrez Customize > MCPs et activez mcp-aio. Approuvez OAuth dans le navigateur au premier usage.',
        'Vérifiez que mcp-aio est connecté et liste cinq outils.',
      ],
      note: 'Cursor utilise seulement url et headers ; il n’y a pas de champ type.',
    },
    vscode: {
      steps: [
        'Lancez la commande code --add-mcp ci-dessous, ou enregistrez cette configuration sous .vscode/mcp.json.',
        'Faites confiance au workspace si VS Code le demande, puis démarrez ou rechargez mcp-aio depuis la vue MCP ou MCP: List Servers.',
        'Vérifiez la liste des outils : le profil gateway a cinq outils.',
      ],
      note: 'La doc VS Code préfère un .mcp.json de workspace avec mcpServers sur les versions actuelles ; .vscode/mcp.json est l’ancien harness Local, supprimé en février 2027. La commande écrit l’entrée distante actuelle.',
    },
    windsurf: {
      steps: [
        'Enregistrez cette configuration sous ~/.config/devin/mcp_config.json, ou .devin/mcp_config.json dans un projet.',
        'Ouvrez Settings > Tools > Windsurf Settings > Add Server ou Open MCP config file, puis cliquez sur refresh dans le panneau MCP.',
        'Ouvrez le serveur mcp-aio ; il doit exposer cinq outils.',
      ],
      note: 'Windsurf s’appelle maintenant Devin Desktop. L’id windsurf est conservé pour les configurations existantes ; ~/.codeium/windsurf/mcp_config.json n’est qu’une source d’import. La liste des outils ne se rafraîchit qu’avec le bouton refresh manuel.',
    },
    kiro: {
      steps: [
        'Enregistrez cette configuration sous ~/.kiro/settings/mcp.json (utilisateur) ou .kiro/settings/mcp.json (workspace), ou lancez la commande kiro-cli ci-dessous.',
        'Ouvrez Kiro et gardez mcp-aio sélectionné ; Kiro gère lui-même le flux OAuth dans le navigateur à la première connexion.',
        'Vérifiez la liste : le profil gateway a cinq outils. Pour le jeton de secours, approuvez AENV_TOKEN dans Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'L’entrée du workspace gagne pour le même nom de serveur. Kiro CLI v3 3.10.3 ignore notifications/tools/list_changed ; reconnectez après un changement de catalogue.',
    },
    hermes: {
      steps: [
        'Lancez la commande hermes mcp add ci-dessous (elle demande l’auth et les outils), ou collez le YAML dans ~/.hermes/config.yaml.',
        'Terminez OAuth avec hermes mcp login mcp-aio, ou gardez auth: oauth dans le YAML ; Hermes stocke ses jetons dans ~/.hermes/mcp-tokens/.',
        'Lancez hermes mcp test mcp-aio et hermes mcp list, puis démarrez Hermes et appelez tool_search.',
      ],
      note: 'Pour le jeton de secours, placez AENV_TOKEN dans ~/.hermes/.env ; Hermes développe ${AENV_TOKEN}, n’écrivez donc jamais le jeton dans config.yaml. Utilisez hermes mcp configure mcp-aio ou hermes mcp remove mcp-aio pour gérer le serveur.',
    },
    codex: {
      steps: [
        'Lancez les commandes codex mcp add et codex mcp login ci-dessous, ou collez ce TOML dans ~/.codex/config.toml.',
        'Approuvez l’écran de consentement OAuth dans le navigateur. Pour le jeton de secours, exportez AENV_TOKEN et gardez bearer_token_env_var = "AENV_TOKEN".',
        'Démarrez une nouvelle session Codex ou IDE ; demandez à Codex d’appeler tool_search ; le profil gateway a cinq outils.',
      ],
      note: 'Le TOML peut aussi se trouver dans .codex/config.toml d’un projet de confiance. Le jeton reste hors du fichier.',
    },
    'gemini-cli': {
      steps: [
        'Lancez la commande gemini mcp add ci-dessous, ou enregistrez cette configuration sous .gemini/settings.json ou ~/.gemini/settings.json.',
        'Démarrez gemini dans un dossier de confiance ; approuvez OAuth dans le navigateur ou lancez /mcp auth mcp-aio.',
        'Lancez /mcp ou gemini mcp list et vérifiez que mcp-aio expose cinq outils.',
      ],
      note: 'Utilisez l’alias mcp-aio, pas mcp_aio. httpUrl est Streamable HTTP ; url est l’ancien transport SSE.',
    },
    'copilot-cli': {
      steps: [
        'Lancez la commande copilot mcp add ci-dessous, ou enregistrez cette configuration sous ~/.copilot/mcp-config.json.',
        'Approuvez OAuth dans le navigateur au premier usage, ou lancez /mcp auth mcp-aio. Gardez la liste tools dans l’entrée.',
        'Ouvrez le serveur mcp-aio dans Copilot CLI et vérifiez qu’il liste cinq outils.',
      ],
      note: 'Les fichiers de projet peuvent aussi être .github/mcp.json ou le .mcp.json du workspace. client_credentials sans interface demande Copilot CLI 1.0.124+ et un client enregistré sur le serveur.',
    },
    goose: {
      steps: [
        'Collez ce YAML dans ~/.config/goose/config.yaml sous extensions, ou lancez setup --host goose --apply.',
        'Ouvrez Goose et approuvez dans le navigateur l’écran de consentement OAuth de l’extension distante au premier usage.',
        'Vérifiez que l’extension mcp-aio est activée et liste cinq outils.',
      ],
      note: 'Goose n’a pas de commande goose mcp add. Le jeton de secours n’utilise qu’une référence à une variable d’environnement.',
    },
    zed: {
      steps: [
        'Fusionnez ce JSON dans ~/.config/zed/settings.json sous context_servers (Windows : %APPDATA%\\Zed\\settings.json).',
        'Ouvrez le panneau agent de Zed et approuvez l’écran de consentement OAuth dans le navigateur au premier usage.',
        'Ouvrez le serveur de contexte mcp-aio et vérifiez qu’il liste cinq outils.',
      ],
    },
    continue: {
      steps: [
        'Fusionnez ce JSON dans ~/.continue/config.json sous mcpServers, ou lancez setup --host continue --apply.',
        'Approuvez l’écran de consentement OAuth dans le navigateur au premier usage.',
        'Rechargez Continue et vérifiez que mcp-aio liste cinq outils.',
      ],
      note: 'Continue 2.0.0 ne liste les outils qu’à la connexion ; rechargez l’hôte après un changement de catalogue. Son dépôt est en lecture seule depuis le 2026-12-14.',
    },
    opencode: {
      steps: [
        'Fusionnez ce JSON dans opencode.jsonc (ou ~/.config/opencode/opencode.jsonc), ou utilisez opencode mcp add avec cette URL.',
        'Approuvez OAuth dans le navigateur au premier usage ; OpenCode utilise CIMD.',
        'Ouvrez OpenCode et vérifiez que mcp-aio liste cinq outils.',
      ],
      note: 'La clé V2 est mcp.servers. Fusionnez le JSONC à la main ou utilisez opencode mcp add ; --global écrit le fichier utilisateur.',
    },
    antigravity: {
      steps: [
        'Fusionnez ce JSON dans ~/.gemini/config/mcp_config.json, partagé par l’App, l’IDE et la CLI Antigravity.',
        'Approuvez OAuth dans le navigateur au premier usage ; Antigravity utilise CIMD.',
        'Ouvrez Antigravity et vérifiez que mcp-aio liste cinq outils.',
      ],
      note: 'MCP Apps s’affiche dans l’App ; la CLI exécute les mêmes outils en texte brut.',
    },
    'grok-build': {
      steps: [
        'Fusionnez ce TOML dans ~/.grok/config.toml, ou .grok/config.toml dans un projet.',
        'Approuvez OAuth dans le navigateur au premier usage ; CIMD demande Grok Build 2.0.9 ou plus récent.',
        'Ouvrez Grok Build et vérifiez que mcp-aio liste cinq outils.',
      ],
      note: 'Gardez le profil gateway. Skills utilise x.ai/skills/list ; MCP Apps, Tasks et Events ne sont pas pris en charge.',
    },
  },
}
