import type { InstallChooserCopy } from './install-chooser-en'

export const installChooserDe: InstallChooserCopy = {
  eyebrow: 'Installation nach Agent',
  title: 'Ich nutze meinen eigenen Agent. Was muss ich tun?',
  sub: 'Wählen Sie den Agent, den Sie bereits nutzen. Speichern oder starten Sie das genaue Snippet, bestätigen Sie OAuth beim ersten Start im Browser und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet. Jede Konfiguration unten nutzt den remote Gateway-Endpunkt.',
  legend: 'Welchen Agent nutzen Sie?',
  hostCount: (count) => `${count} Hosts mit bestätigtem Konfigurationspfad.`,
  endpointLabel: 'Endpunkt',
  localStdioLabel: 'Lokales stdio (aus einem Checkout)',
  configPathLabel: 'Konfigurationsdatei',
  configBlockLabel: 'Konfiguration',
  commandBlockLabel: 'Befehl',
  stepsLabel: 'Schritte',
  successLabel: 'Das sollte in der App erscheinen',
  docsLabel: 'Host-Doku',
  sourceNote: 'Pfade, Flags und Befehle stammen aus der Host-Registry und console/docs/hosts. Keine Konfiguration speichert einen Token-Wert; der Fallback-Token ist nur eine Umgebungsvariablen-Referenz.',
  panelAria: (host) => `Installationsschritte für ${host}`,
  copyAria: (host, what) => `Kopiere ${what} für ${host}`,
  blockAria: (host, what) => `${what} für ${host}`,
  success: (host, tools) => `${host}: mcp-aio verbunden mit fünf Werkzeugen: ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Speichern Sie diese Konfiguration in der Claude-Desktop-Datei für Ihr Betriebssystem und starten Sie Claude Desktop neu.',
        'Bestätigen Sie beim ersten Start den OAuth-Zustimmungsbildschirm im Browser. Lassen Sie Tokens aus der Datei.',
        'Öffnen Sie Claude Desktop und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet.',
      ],
    },
    'claude-code': {
      steps: [
        'Speichern Sie diese Konfiguration als .mcp.json im Projektstamm oder starten Sie den Befehl claude mcp add unten.',
        'Starten Sie claude in diesem Ordner, bestätigen Sie den Projekt-MCP-Server und dann OAuth im Browser.',
        'Führen Sie /mcp oder claude mcp list aus; mcp-aio sollte ein Häkchen und fünf Werkzeuge zeigen.',
      ],
      note: 'Claude Code braucht "type": "http" für einen url-Eintrag; ein Eintrag ohne type wird als stdio gelesen und übersprungen.',
    },
    cursor: {
      steps: [
        'Speichern Sie diese Konfiguration als .cursor/mcp.json im Projekt oder ~/.cursor/mcp.json für alle Projekte.',
        'Öffnen Sie Customize > MCPs und schalten Sie mcp-aio ein. Bestätigen Sie OAuth beim ersten Start im Browser.',
        'Prüfen Sie, dass mcp-aio verbunden ist und fünf Werkzeuge auflistet.',
      ],
      note: 'Cursor nutzt nur url und headers; es gibt kein type-Feld.',
    },
    vscode: {
      steps: [
        'Starten Sie den Befehl code --add-mcp unten oder speichern Sie diese Konfiguration als .vscode/mcp.json.',
        'Vertrauen Sie dem Workspace, falls VS Code fragt, und starten oder laden Sie mcp-aio aus der MCP-Ansicht oder MCP: List Servers neu.',
        'Prüfen Sie die Werkzeugliste: das gateway-Profil hat fünf Werkzeuge.',
      ],
      note: 'Die VS-Code-Doku bevorzugt in aktuellen Builds eine Workspace-.mcp.json mit mcpServers; .vscode/mcp.json ist der ältere Local-Harness, der im Februar 2027 entfernt wird. Der Befehl schreibt den aktuellen Remote-Eintrag.',
    },
    windsurf: {
      steps: [
        'Speichern Sie diese Konfiguration als ~/.config/devin/mcp_config.json oder .devin/mcp_config.json in einem Projekt.',
        'Öffnen Sie Settings > Tools > Windsurf Settings > Add Server oder Open MCP config file und drücken Sie im MCP-Panel refresh.',
        'Öffnen Sie den Server mcp-aio; er sollte fünf Werkzeuge anbieten.',
      ],
      note: 'Windsurf heißt jetzt Devin Desktop. Die Host-ID windsurf bleibt für bestehende Konfigurationen; ~/.codeium/windsurf/mcp_config.json ist nur eine Importquelle. Die Werkzeugliste aktualisiert sich nur über die manuelle Refresh-Schaltfläche.',
    },
    kiro: {
      steps: [
        'Speichern Sie diese Konfiguration als ~/.kiro/settings/mcp.json (Benutzer) oder .kiro/settings/mcp.json (Workspace) oder starten Sie den Befehl kiro-cli unten.',
        'Öffnen Sie Kiro und lassen Sie mcp-aio ausgewählt; Kiro übernimmt den OAuth-Ablauf im Browser bei der ersten Verbindung selbst.',
        'Prüfen Sie die Werkzeugliste: das gateway-Profil hat fünf Werkzeuge. Für den Fallback-Token genehmigen Sie AENV_TOKEN in Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'Der Workspace-Eintrag gewinnt bei gleichem Servernamen. Kiro CLI v3 3.10.3 ignoriert notifications/tools/list_changed; verbinden Sie nach einer Katalogänderung neu.',
    },
    hermes: {
      steps: [
        'Starten Sie den Befehl hermes mcp add unten (er fragt nach Auth und Werkzeugen) oder fügen Sie das YAML in ~/.hermes/config.yaml ein.',
        'Schließen Sie OAuth mit hermes mcp login mcp-aio ab oder behalten Sie auth: oauth im YAML; Hermes speichert Tokens in ~/.hermes/mcp-tokens/.',
        'Führen Sie hermes mcp test mcp-aio und hermes mcp list aus, starten Sie dann Hermes und rufen Sie tool_search auf.',
      ],
      note: 'Für den Fallback-Token legen Sie AENV_TOKEN in ~/.hermes/.env ab; Hermes expandiert ${AENV_TOKEN}, schreiben Sie den Token also nie in config.yaml. Verwalten Sie den Server mit hermes mcp configure mcp-aio oder hermes mcp remove mcp-aio.',
    },
    codex: {
      steps: [
        'Starten Sie die Befehle codex mcp add und codex mcp login unten oder fügen Sie dieses TOML in ~/.codex/config.toml ein.',
        'Bestätigen Sie den OAuth-Zustimmungsbildschirm im Browser. Für den Fallback-Token exportieren Sie AENV_TOKEN und behalten bearer_token_env_var = "AENV_TOKEN".',
        'Starten Sie eine neue Codex- oder IDE-Sitzung; bitten Sie Codex, tool_search aufzurufen; das gateway-Profil hat fünf Werkzeuge.',
      ],
      note: 'Die TOML kann in einem vertrauenswürdigen Projekt auch unter .codex/config.toml liegen. Der Token bleibt außerhalb der Datei.',
    },
    'gemini-cli': {
      steps: [
        'Starten Sie den Befehl gemini mcp add unten oder speichern Sie diese Konfiguration als .gemini/settings.json oder ~/.gemini/settings.json.',
        'Starten Sie gemini in einem vertrauenswürdigen Ordner; bestätigen Sie OAuth im Browser oder führen Sie /mcp auth mcp-aio aus.',
        'Führen Sie /mcp oder gemini mcp list aus und prüfen Sie, dass mcp-aio fünf Werkzeuge anbietet.',
      ],
      note: 'Nutzen Sie den Alias mcp-aio, nicht mcp_aio. httpUrl ist Streamable HTTP; url ist der ältere SSE-Transport.',
    },
    'copilot-cli': {
      steps: [
        'Starten Sie den Befehl copilot mcp add unten oder speichern Sie diese Konfiguration als ~/.copilot/mcp-config.json.',
        'Bestätigen Sie OAuth beim ersten Start im Browser oder führen Sie /mcp auth mcp-aio aus. Behalten Sie die tools-Liste im Eintrag.',
        'Öffnen Sie den Server mcp-aio in Copilot CLI und prüfen Sie, dass er fünf Werkzeuge auflistet.',
      ],
      note: 'Projektdateien können auch .github/mcp.json oder die Workspace-.mcp.json sein. Headless client_credentials braucht Copilot CLI 1.0.124+ und einen auf dem Server registrierten Client.',
    },
    goose: {
      steps: [
        'Fügen Sie dieses YAML unter extensions in ~/.config/goose/config.yaml ein oder starten Sie setup --host goose --apply.',
        'Öffnen Sie Goose und bestätigen Sie beim ersten Start den OAuth-Zustimmungsbildschirm im Browser für die Remote-Erweiterung.',
        'Prüfen Sie, dass die Erweiterung mcp-aio aktiviert ist und fünf Werkzeuge auflistet.',
      ],
      note: 'Goose hat keinen Befehl goose mcp add. Der Token-Fallback nutzt nur eine Umgebungsvariablen-Referenz.',
    },
    zed: {
      steps: [
        'Fügen Sie dieses JSON unter context_servers in ~/.config/zed/settings.json ein (Windows: %APPDATA%\\Zed\\settings.json).',
        'Öffnen Sie das Zed-Agent-Panel und bestätigen Sie beim ersten Start den OAuth-Zustimmungsbildschirm im Browser.',
        'Öffnen Sie den Context-Server mcp-aio und prüfen Sie, dass er fünf Werkzeuge auflistet.',
      ],
    },
    continue: {
      steps: [
        'Fügen Sie dieses JSON unter mcpServers in ~/.continue/config.json ein oder starten Sie setup --host continue --apply.',
        'Bestätigen Sie beim ersten Start den OAuth-Zustimmungsbildschirm im Browser.',
        'Laden Sie Continue neu und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet.',
      ],
      note: 'Continue 2.0.0 listet Werkzeuge nur beim Verbinden; laden Sie den Host nach einer Katalogänderung neu. Das Repository ist seit 2026-12-14 schreibgeschützt.',
    },
    opencode: {
      steps: [
        'Fügen Sie dieses JSON in opencode.jsonc (oder ~/.config/opencode/opencode.jsonc) ein oder nutzen Sie opencode mcp add mit dieser URL.',
        'Bestätigen Sie OAuth beim ersten Start im Browser; OpenCode nutzt CIMD.',
        'Öffnen Sie OpenCode und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet.',
      ],
      note: 'Der V2-Schlüssel ist mcp.servers. Fügen Sie JSONC manuell zusammen oder nutzen Sie opencode mcp add; --global schreibt die Benutzerdatei.',
    },
    antigravity: {
      steps: [
        'Fügen Sie dieses JSON in ~/.gemini/config/mcp_config.json ein; die Datei teilen Antigravity App, IDE und CLI.',
        'Bestätigen Sie OAuth beim ersten Start im Browser; Antigravity nutzt CIMD.',
        'Öffnen Sie Antigravity und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet.',
      ],
      note: 'MCP Apps rendert in der App; die CLI führt dieselben Werkzeuge als Klartext aus.',
    },
    'grok-build': {
      steps: [
        'Fügen Sie dieses TOML in ~/.grok/config.toml oder .grok/config.toml in einem Projekt ein.',
        'Bestätigen Sie OAuth beim ersten Start im Browser; CIMD braucht Grok Build 2.0.9 oder neuer.',
        'Öffnen Sie Grok Build und prüfen Sie, dass mcp-aio fünf Werkzeuge auflistet.',
      ],
      note: 'Behalten Sie das gateway-Profil. Skills nutzen x.ai/skills/list; MCP Apps, Tasks und Events werden nicht unterstützt.',
    },
  },
}
