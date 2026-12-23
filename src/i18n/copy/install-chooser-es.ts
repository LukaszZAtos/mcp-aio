import type { InstallChooserCopy } from './install-chooser-en'

export const installChooserEs: InstallChooserCopy = {
  eyebrow: 'Instalación por agente',
  title: 'Uso mi propio agente. ¿Qué hago?',
  sub: 'Elige el agente que ya usas. Guarda o ejecuta el fragmento exacto, aprueba OAuth en el navegador la primera vez y comprueba que mcp-aio lista cinco herramientas. Cada configuración de abajo usa el endpoint remoto de gateway.',
  legend: '¿Qué agente usas?',
  hostCount: (count) => `${count} hosts con una ruta de configuración verificada.`,
  endpointLabel: 'Endpoint',
  localStdioLabel: 'stdio local (desde un checkout)',
  configPathLabel: 'Archivo de configuración',
  configBlockLabel: 'Configuración',
  commandBlockLabel: 'Comando',
  stepsLabel: 'Pasos',
  successLabel: 'Deberías ver en la app',
  docsLabel: 'Doc del host',
  sourceNote: 'Las rutas, flags y comandos vienen del registro de hosts y de console/docs/hosts. Ninguna configuración guarda un valor de token; el token de respaldo es solo una referencia a una variable de entorno.',
  panelAria: (host) => `Pasos de instalación para ${host}`,
  copyAria: (host, what) => `Copiar ${what} para ${host}`,
  blockAria: (host, what) => `${what} para ${host}`,
  success: (host, tools) => `${host}: mcp-aio conectado con cinco herramientas: ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Guarda esta configuración en el archivo de Claude Desktop de tu sistema operativo y reinicia Claude Desktop.',
        'La primera vez, aprueba la pantalla de consentimiento OAuth en el navegador. No pongas tokens en el archivo.',
        'Abre Claude Desktop y comprueba que mcp-aio lista cinco herramientas.',
      ],
    },
    'claude-code': {
      steps: [
        'Guarda esta configuración como .mcp.json en la raíz del proyecto o ejecuta el comando claude mcp add de abajo.',
        'Inicia claude en esa carpeta, aprueba el servidor MCP del proyecto y luego aprueba OAuth en el navegador.',
        'Ejecuta /mcp o claude mcp list; mcp-aio debe mostrar una marca de verificación y cinco herramientas.',
      ],
      note: 'Claude Code necesita "type": "http" para una entrada url; una entrada sin type se lee como stdio y se omite.',
    },
    cursor: {
      steps: [
        'Guarda esta configuración como .cursor/mcp.json en el proyecto o ~/.cursor/mcp.json para todos los proyectos.',
        'Abre Customize > MCPs y activa mcp-aio. Aprueba OAuth en el navegador la primera vez.',
        'Confirma que mcp-aio está conectado y lista cinco herramientas.',
      ],
      note: 'Cursor usa solo url y headers; no tiene campo type.',
    },
    vscode: {
      steps: [
        'Ejecuta el comando code --add-mcp de abajo o guarda esta configuración como .vscode/mcp.json.',
        'Confía en el workspace si VS Code lo pide y luego inicia o recarga mcp-aio desde la vista MCP o MCP: List Servers.',
        'Revisa la lista de herramientas: el perfil gateway tiene cinco herramientas.',
      ],
      note: 'La documentación de VS Code prefiere un .mcp.json en el workspace con mcpServers en versiones actuales; .vscode/mcp.json es el harness Local anterior, que se elimina en febrero de 2027. El comando escribe la entrada remota actual.',
    },
    windsurf: {
      steps: [
        'Guarda esta configuración como ~/.config/devin/mcp_config.json o .devin/mcp_config.json en un proyecto.',
        'Abre Settings > Tools > Windsurf Settings > Add Server u Open MCP config file y pulsa refresh en el panel MCP.',
        'Abre el servidor mcp-aio; debe exponer cinco herramientas.',
      ],
      note: 'Windsurf ahora se llama Devin Desktop. El id windsurf se mantiene para configuraciones existentes; ~/.codeium/windsurf/mcp_config.json es solo una fuente de importación. La lista se actualiza solo con el botón de refresh manual.',
    },
    kiro: {
      steps: [
        'Guarda esta configuración como ~/.kiro/settings/mcp.json (usuario) o .kiro/settings/mcp.json (workspace), o ejecuta el comando kiro-cli de abajo.',
        'Abre Kiro y mantén mcp-aio seleccionado; Kiro hace el flujo OAuth del navegador por sí mismo en la primera conexión.',
        'Revisa la lista: el perfil gateway tiene cinco herramientas. Para el token de respaldo, aprueba AENV_TOKEN en Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'La entrada del workspace gana con el mismo nombre de servidor. Kiro CLI v3 3.10.3 ignora notifications/tools/list_changed; reconecta tras un cambio de catálogo.',
    },
    hermes: {
      steps: [
        'Ejecuta el comando hermes mcp add de abajo (pregunta por auth y herramientas) o pega el YAML en ~/.hermes/config.yaml.',
        'Termina OAuth con hermes mcp login mcp-aio o mantén auth: oauth en el YAML; Hermes guarda sus tokens en ~/.hermes/mcp-tokens/.',
        'Ejecuta hermes mcp test mcp-aio y hermes mcp list, inicia Hermes y llama a tool_search.',
      ],
      note: 'Para el token de respaldo pon AENV_TOKEN en ~/.hermes/.env; Hermes expande ${AENV_TOKEN}, así que nunca escribas el token en config.yaml. Usa hermes mcp configure mcp-aio o hermes mcp remove mcp-aio para gestionar el servidor.',
    },
    codex: {
      steps: [
        'Ejecuta los comandos codex mcp add y codex mcp login de abajo o pega este TOML en ~/.codex/config.toml.',
        'Aprueba la pantalla de consentimiento OAuth en el navegador. Para el token de respaldo exporta AENV_TOKEN y mantén bearer_token_env_var = "AENV_TOKEN".',
        'Inicia una sesión nueva de Codex o del IDE; pide a Codex que llame a tool_search; el perfil gateway tiene cinco herramientas.',
      ],
      note: 'El TOML también puede estar en .codex/config.toml de un proyecto de confianza. El token queda fuera del archivo.',
    },
    'gemini-cli': {
      steps: [
        'Ejecuta el comando gemini mcp add de abajo o guarda esta configuración como .gemini/settings.json o ~/.gemini/settings.json.',
        'Inicia gemini en una carpeta de confianza; aprueba OAuth en el navegador o ejecuta /mcp auth mcp-aio.',
        'Ejecuta /mcp o gemini mcp list y confirma que mcp-aio expone cinco herramientas.',
      ],
      note: 'Usa el alias mcp-aio, no mcp_aio. httpUrl es Streamable HTTP; url es el transporte SSE anterior.',
    },
    'copilot-cli': {
      steps: [
        'Ejecuta el comando copilot mcp add de abajo o guarda esta configuración como ~/.copilot/mcp-config.json.',
        'Aprueba OAuth en el navegador la primera vez o ejecuta /mcp auth mcp-aio. Mantén la lista tools en la entrada.',
        'Abre el servidor mcp-aio en Copilot CLI y comprueba que lista cinco herramientas.',
      ],
      note: 'Los archivos de proyecto también pueden ser .github/mcp.json o el .mcp.json del workspace. client_credentials sin interfaz necesita Copilot CLI 1.0.124+ y un cliente registrado en el servidor.',
    },
    goose: {
      steps: [
        'Pega este YAML en ~/.config/goose/config.yaml bajo extensions o ejecuta setup --host goose --apply.',
        'Abre Goose y aprueba en el navegador la pantalla de consentimiento OAuth de la extensión remota la primera vez.',
        'Comprueba que la extensión mcp-aio está activada y lista cinco herramientas.',
      ],
      note: 'Goose no tiene comando goose mcp add. El token de respaldo usa solo una referencia a variable de entorno.',
    },
    zed: {
      steps: [
        'Combina este JSON en ~/.config/zed/settings.json bajo context_servers (Windows: %APPDATA%\\Zed\\settings.json).',
        'Abre el panel del agente de Zed y aprueba la pantalla de consentimiento OAuth en el navegador la primera vez.',
        'Abre el servidor de contexto mcp-aio y comprueba que lista cinco herramientas.',
      ],
    },
    continue: {
      steps: [
        'Combina este JSON en ~/.continue/config.json bajo mcpServers o ejecuta setup --host continue --apply.',
        'Aprueba la pantalla de consentimiento OAuth en el navegador la primera vez.',
        'Recarga Continue y comprueba que mcp-aio lista cinco herramientas.',
      ],
      note: 'Continue 2.0.0 lista herramientas solo al conectar; recarga el host tras un cambio de catálogo. Su repositorio es de solo lectura desde 2026-12-14.',
    },
    opencode: {
      steps: [
        'Combina este JSON en opencode.jsonc (o ~/.config/opencode/opencode.jsonc) o usa opencode mcp add con esta URL.',
        'Aprueba OAuth en el navegador la primera vez; OpenCode usa CIMD.',
        'Abre OpenCode y comprueba que mcp-aio lista cinco herramientas.',
      ],
      note: 'La clave V2 es mcp.servers. Combina el JSONC a mano o usa opencode mcp add; --global escribe el archivo de usuario.',
    },
    antigravity: {
      steps: [
        'Combina este JSON en ~/.gemini/config/mcp_config.json, compartido por la App, IDE y CLI de Antigravity.',
        'Aprueba OAuth en el navegador la primera vez; Antigravity usa CIMD.',
        'Abre Antigravity y comprueba que mcp-aio lista cinco herramientas.',
      ],
      note: 'MCP Apps se renderiza en la App; la CLI ejecuta las mismas herramientas como texto plano.',
    },
    'grok-build': {
      steps: [
        'Combina este TOML en ~/.grok/config.toml o .grok/config.toml en un proyecto.',
        'Aprueba OAuth en el navegador la primera vez; CIMD necesita Grok Build 2.0.9 o posterior.',
        'Abre Grok Build y comprueba que mcp-aio lista cinco herramientas.',
      ],
      note: 'Mantén el perfil gateway. Skills usa x.ai/skills/list; MCP Apps, Tasks y Events no son compatibles.',
    },
  },
}
