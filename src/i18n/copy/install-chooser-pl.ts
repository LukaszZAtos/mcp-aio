import type { InstallChooserCopy } from './install-chooser-en'

export const installChooserPl: InstallChooserCopy = {
  eyebrow: 'Instalacja wed\u0142ug agenta',
  title: 'U\u017cywam w\u0142asnego agenta. Co mam zrobi\u0107?',
  sub: 'Wybierz agenta, kt\u00f3rego ju\u017c u\u017cywasz. Zapisz lub uruchom dok\u0142adny fragment, zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi. Ka\u017cda konfiguracja poni\u017cej u\u017cywa zdalnego punktu ko\u0144cowego gateway.',
  legend: 'Kt\u00f3rego agenta u\u017cywasz?',
  hostCount: (count) => `${count} host\u00f3w z potwierdzon\u0105 \u015bcie\u017ck\u0105 pliku konfiguracji.`,
  endpointLabel: 'Punkt ko\u0144cowy',
  localStdioLabel: 'Lokalne stdio (z checkoutu)',
  configPathLabel: 'Plik konfiguracji',
  configBlockLabel: 'Konfiguracja',
  commandBlockLabel: 'Polecenie',
  stepsLabel: 'Kroki',
  successLabel: 'Powinno pojawi\u0107 si\u0119 w aplikacji',
  docsLabel: 'Dokumentacja hosta',
  sourceNote: '\u015acie\u017cki, flagi i polecenia pochodz\u0105 z rejestru host\u00f3w i console/docs/hosts. \u017badna konfiguracja nie zapisuje warto\u015bci tokenu; token zapasowy to tylko odwo\u0142anie do zmiennej \u015brodowiskowej.',
  panelAria: (host) => `Kroki instalacji dla ${host}`,
  copyAria: (host, what) => `Kopiuj ${what} dla ${host}`,
  blockAria: (host, what) => `${what} dla ${host}`,
  success: (host, tools) => `${host}: mcp-aio po\u0142\u0105czony z pi\u0119cioma narz\u0119dziami: ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Zapisz t\u0119 konfiguracj\u0119 w pliku Claude Desktop dla swojego systemu i uruchom ponownie Claude Desktop.',
        'Przy pierwszym u\u017cyciu zatwierd\u017a ekran zgody OAuth w przegl\u0105darce. Nie umieszczaj token\u00f3w w pliku.',
        'Otw\u00f3rz Claude Desktop i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
    },
    'claude-code': {
      steps: [
        'Zapisz t\u0119 konfiguracj\u0119 jako .mcp.json w katalogu g\u0142\u00f3wnym projektu albo uruchom polecenie claude mcp add poni\u017cej.',
        'Uruchom claude w tym katalogu, zatwierd\u017a serwer MCP projektu, a potem OAuth w przegl\u0105darce.',
        'Uruchom /mcp albo claude mcp list; mcp-aio powinien pokaza\u0107 znacznik wyboru i pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Claude Code wymaga "type": "http" dla wpisu z url; wpis bez type jest czytany jako stdio i pomijany.',
    },
    cursor: {
      steps: [
        'Zapisz t\u0119 konfiguracj\u0119 jako .cursor/mcp.json w projekcie albo ~/.cursor/mcp.json dla wszystkich projekt\u00f3w.',
        'Otw\u00f3rz Customize > MCPs i w\u0142\u0105cz mcp-aio. Zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu.',
        'Sprawd\u017a, czy mcp-aio jest po\u0142\u0105czony i pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Cursor u\u017cywa tylko url i headers; nie ma pola type.',
    },
    vscode: {
      steps: [
        'Uruchom polecenie code --add-mcp poni\u017cej albo zapisz t\u0119 konfiguracj\u0119 jako .vscode/mcp.json.',
        'Zaufaj obszarowi roboczemu, je\u015bli VS Code zapyta, a potem uruchom lub ponownie wczytaj mcp-aio z widoku MCP lub MCP: List Servers.',
        'Sprawd\u017a list\u0119 narz\u0119dzi: profil gateway ma pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Dokumentacja VS Code woli w aktualnych wersjach .mcp.json obszaru roboczego z mcpServers; .vscode/mcp.json to starszy Local harness, usuwany w lutym 2027. Polecenie zapisuje bie\u017c\u0105cy wpis zdalny.',
    },
    windsurf: {
      steps: [
        'Zapisz t\u0119 konfiguracj\u0119 jako ~/.config/devin/mcp_config.json albo .devin/mcp_config.json w projekcie.',
        'Otw\u00f3rz Settings > Tools > Windsurf Settings > Add Server lub Open MCP config file, a potem naci\u015bnij refresh w panelu MCP.',
        'Otw\u00f3rz serwer mcp-aio; powinien udost\u0119pnia\u0107 pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Windsurf nazywa si\u0119 teraz Devin Desktop. Identyfikator hosta windsurf pozostaje dla istniej\u0105cych konfiguracji; ~/.codeium/windsurf/mcp_config.json to tylko \u017ar\u00f3d\u0142o importu. Lista narz\u0119dzi od\u015bwie\u017ca si\u0119 wy\u0142\u0105cznie przyciskiem r\u0119cznego refresh.',
    },
    kiro: {
      steps: [
        'Zapisz t\u0119 konfiguracj\u0119 jako ~/.kiro/settings/mcp.json (u\u017cytkownik) albo .kiro/settings/mcp.json (obszar roboczy), albo uruchom polecenie kiro-cli poni\u017cej.',
        'Otw\u00f3rz Kiro i zostaw wybrany mcp-aio; Kiro sam obs\u0142uguje przep\u0142yw OAuth w przegl\u0105darce przy pierwszym po\u0142\u0105czeniu.',
        'Sprawd\u017a list\u0119 narz\u0119dzi: profil gateway ma pi\u0119\u0107 narz\u0119dzi. Dla tokenu zapasowego zatwierd\u017a AENV_TOKEN w Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'Wpis obszaru roboczego wygrywa dla tej samej nazwy serwera. Kiro CLI v3 3.10.3 ignoruje notifications/tools/list_changed; po\u0142\u0105cz ponownie po zmianie katalogu.',
    },
    hermes: {
      steps: [
        'Uruchom polecenie hermes mcp add poni\u017cej (pyta o uwierzytelnianie i narz\u0119dzia) albo wklej YAML do ~/.hermes/config.yaml.',
        'Zako\u0144cz OAuth przez hermes mcp login mcp-aio albo zostaw auth: oauth w YAML; Hermes zapisuje tokeny w ~/.hermes/mcp-tokens/.',
        'Uruchom hermes mcp test mcp-aio i hermes mcp list, a potem uruchom Hermesa i wywo\u0142aj tool_search.',
      ],
      note: 'Dla tokenu zapasowego umie\u015b\u0107 AENV_TOKEN w ~/.hermes/.env; Hermes rozwija ${AENV_TOKEN}, wi\u0119c nigdy nie zapisuj tokenu w config.yaml. Do zarz\u0105dzania serwerem u\u017cyj hermes mcp configure mcp-aio albo hermes mcp remove mcp-aio.',
    },
    codex: {
      steps: [
        'Uruchom polecenia codex mcp add i codex mcp login poni\u017cej albo wklej ten TOML do ~/.codex/config.toml.',
        'Zatwierd\u017a ekran zgody OAuth w przegl\u0105darce. Dla tokenu zapasowego wyeksportuj AENV_TOKEN i zostaw bearer_token_env_var = "AENV_TOKEN".',
        'Rozpocznij now\u0105 sesj\u0119 Codex albo IDE; popro\u015b Codex o wywo\u0142anie tool_search; profil gateway ma pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'TOML mo\u017ce te\u017c le\u017ce\u0107 w .codex/config.toml zaufanego projektu. Token pozostaje poza plikiem.',
    },
    'gemini-cli': {
      steps: [
        'Uruchom polecenie gemini mcp add poni\u017cej albo zapisz t\u0119 konfiguracj\u0119 jako .gemini/settings.json lub ~/.gemini/settings.json.',
        'Uruchom gemini w zaufanym katalogu; zatwierd\u017a OAuth w przegl\u0105darce albo uruchom /mcp auth mcp-aio.',
        'Uruchom /mcp albo gemini mcp list i sprawd\u017a, czy mcp-aio udost\u0119pnia pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'U\u017cywaj aliasu mcp-aio, nie mcp_aio. httpUrl to Streamable HTTP; url to starszy transport SSE.',
    },
    'copilot-cli': {
      steps: [
        'Uruchom polecenie copilot mcp add poni\u017cej albo zapisz t\u0119 konfiguracj\u0119 jako ~/.copilot/mcp-config.json.',
        'Zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu albo uruchom /mcp auth mcp-aio. Zostaw list\u0119 tools we wpisie.',
        'Otw\u00f3rz serwer mcp-aio w Copilot CLI i sprawd\u017a, czy pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Pliki projektu to te\u017c .github/mcp.json lub .mcp.json obszaru roboczego. client_credentials bez interfejsu wymaga Copilot CLI 1.0.124+ i klienta zarejestrowanego na serwerze.',
    },
    goose: {
      steps: [
        'Wklej ten YAML pod extensions do ~/.config/goose/config.yaml albo uruchom setup --host goose --apply.',
        'Otw\u00f3rz Goose i przy pierwszym u\u017cyciu zatwierd\u017a w przegl\u0105darce ekran zgody OAuth dla zdalnego rozszerzenia.',
        'Sprawd\u017a, czy rozszerzenie mcp-aio jest w\u0142\u0105czone i pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Goose nie ma polecenia goose mcp add. Token zapasowy u\u017cywa tylko odwo\u0142ania do zmiennej \u015brodowiskowej.',
    },
    zed: {
      steps: [
        'Dodaj ten JSON pod context_servers do ~/.config/zed/settings.json (Windows: %APPDATA%\\Zed\\settings.json).',
        'Otw\u00f3rz panel agenta Zed i przy pierwszym u\u017cyciu zatwierd\u017a ekran zgody OAuth w przegl\u0105darce.',
        'Otw\u00f3rz serwer kontekstu mcp-aio i sprawd\u017a, czy pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
    },
    continue: {
      steps: [
        'Dodaj ten JSON pod mcpServers do ~/.continue/config.json albo uruchom setup --host continue --apply.',
        'Przy pierwszym u\u017cyciu zatwierd\u017a ekran zgody OAuth w przegl\u0105darce.',
        'Wczytaj ponownie Continue i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Continue 2.0.0 pokazuje narz\u0119dzia tylko przy po\u0142\u0105czeniu; wczytaj ponownie hosta po zmianie katalogu. Jego repozytorium jest tylko do czytania od 2026-12-14.',
    },
    opencode: {
      steps: [
        'Dodaj ten JSON do opencode.jsonc (albo ~/.config/opencode/opencode.jsonc) lub u\u017cyj opencode mcp add z tym adresem.',
        'Zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu; OpenCode u\u017cywa CIMD.',
        'Otw\u00f3rz OpenCode i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Klucz V2 to mcp.servers. Scal JSONC r\u0119cznie albo u\u017cyj opencode mcp add; --global zapisuje plik u\u017cytkownika.',
    },
    antigravity: {
      steps: [
        'Dodaj ten JSON do ~/.gemini/config/mcp_config.json, wsp\u00f3lnego dla Antigravity App, IDE i CLI.',
        'Zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu; Antigravity u\u017cywa CIMD.',
        'Otw\u00f3rz Antigravity i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'MCP Apps renderuje si\u0119 w aplikacji; CLI uruchamia te same narz\u0119dzia jako zwyk\u0142y tekst.',
    },
    'grok-build': {
      steps: [
        'Dodaj ten TOML do ~/.grok/config.toml albo .grok/config.toml w projekcie.',
        'Zatwierd\u017a OAuth w przegl\u0105darce przy pierwszym u\u017cyciu; CIMD wymaga Grok Build 2.0.9 lub nowszego.',
        'Otw\u00f3rz Grok Build i sprawd\u017a, czy mcp-aio pokazuje pi\u0119\u0107 narz\u0119dzi.',
      ],
      note: 'Zostaw profil gateway. Skills u\u017cywa x.ai/skills/list; MCP Apps, Tasks i Events nie s\u0105 obs\u0142ugiwane.',
    },
  },
}
