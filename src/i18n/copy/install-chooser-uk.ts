import type { InstallChooserCopy } from './install-chooser-en'

export const installChooserUk: InstallChooserCopy = {
  eyebrow: 'Встановлення за агентом',
  title: 'Я користуюся власним агентом. Що робити?',
  sub: 'Виберіть агента, яким ви вже користуєтеся. Збережіть або запустіть точний фрагмент, підтвердьте OAuth у браузері під час першого підключення й перевірте, що mcp-aio показує п’ять інструментів. Кожна конфігурація нижче використовує віддалену адресу gateway.',
  legend: 'Якого агента ви використовуєте?',
  hostCount: (count) => `${count} хостів із підтвердженим шляхом до файлу конфігурації.`,
  endpointLabel: 'Кінцева точка',
  localStdioLabel: 'Локальний stdio (із checkout)',
  configPathLabel: 'Файл конфігурації',
  configBlockLabel: 'Конфігурація',
  commandBlockLabel: 'Команда',
  stepsLabel: 'Кроки',
  successLabel: 'Це має з’явитися в застосунку',
  docsLabel: 'Документація хоста',
  sourceNote: 'Шляхи, прапорці й команди походять із реєстру хостів і console/docs/hosts. Жодна конфігурація не зберігає значення токена; запасний токен — лише посилання на змінну середовища.',
  panelAria: (host) => `Кроки встановлення для ${host}`,
  copyAria: (host, what) => `Копіювати ${what} для ${host}`,
  blockAria: (host, what) => `${what} для ${host}`,
  success: (host, tools) => `${host}: mcp-aio підключено з п’ятьма інструментами: ${tools}`,
  hosts: {
    'claude-desktop': {
      steps: [
        'Збережіть цю конфігурацію у файл Claude Desktop для вашої ОС і перезапустіть Claude Desktop.',
        'Під час першого запуску підтвердьте сторінку згоди OAuth у браузері. Не додавайте токени у файл.',
        'Відкрийте Claude Desktop і перевірте, що mcp-aio показує п’ять інструментів.',
      ],
    },
    'claude-code': {
      steps: [
        'Збережіть цю конфігурацію як .mcp.json у корені проєкту або виконайте команду claude mcp add нижче.',
        'Запустіть claude у цій теці, підтвердьте MCP-сервер проєкту, потім OAuth у браузері.',
        'Виконайте /mcp або claude mcp list; mcp-aio має показати позначку й п’ять інструментів.',
      ],
      note: 'Claude Code потребує "type": "http" для запису url; запис без type читається як stdio й пропускається.',
    },
    cursor: {
      steps: [
        'Збережіть цю конфігурацію як .cursor/mcp.json у проєкті або ~/.cursor/mcp.json для всіх проєктів.',
        'Відкрийте Customize > MCPs і ввімкніть mcp-aio. Підтвердьте OAuth у браузері під час першого запуску.',
        'Переконайтеся, що mcp-aio підключено й він показує п’ять інструментів.',
      ],
      note: 'Cursor використовує лише url і headers; поля type немає.',
    },
    vscode: {
      steps: [
        'Виконайте команду code --add-mcp нижче або збережіть цю конфігурацію як .vscode/mcp.json.',
        'Довіртеся робочому простору, якщо VS Code запитає, потім запустіть або перезавантажте mcp-aio із вигляду MCP або MCP: List Servers.',
        'Перевірте список інструментів: профіль gateway має п’ять інструментів.',
      ],
      note: 'Документація VS Code радить у поточних збірках .mcp.json робочого простору з mcpServers; .vscode/mcp.json — старіший Local harness, який вилучать у лютому 2027 року. Команда записує поточний віддалений запис.',
    },
    windsurf: {
      steps: [
        'Збережіть цю конфігурацію як ~/.config/devin/mcp_config.json або .devin/mcp_config.json у проєкті.',
        'Відкрийте Settings > Tools > Windsurf Settings > Add Server або Open MCP config file, потім натисніть refresh у панелі MCP.',
        'Відкрийте сервер mcp-aio; він має показати п’ять інструментів.',
      ],
      note: 'Windsurf тепер називається Devin Desktop. Ідентифікатор windsurf збережено для наявних конфігурацій; ~/.codeium/windsurf/mcp_config.json — лише джерело імпорту. Список інструментів оновлюється лише кнопкою ручного refresh.',
    },
    kiro: {
      steps: [
        'Збережіть цю конфігурацію як ~/.kiro/settings/mcp.json (користувач) або .kiro/settings/mcp.json (робочий простір), або виконайте команду kiro-cli нижче.',
        'Відкрийте Kiro і залиште mcp-aio вибраним; Kiro сам виконує OAuth у браузері під час першого підключення.',
        'Перевірте список: профіль gateway має п’ять інструментів. Для запасного токена підтвердьте AENV_TOKEN у Kiro settings > Mcp Approved Env Vars.',
      ],
      note: 'Запис робочого простору має пріоритет для тієї самої назви сервера. Kiro CLI v3 3.10.3 ігнорує notifications/tools/list_changed; перепідключіться після зміни каталогу.',
    },
    hermes: {
      steps: [
        'Виконайте команду hermes mcp add нижче (вона питає про автентифікацію й інструменти) або вставте YAML у ~/.hermes/config.yaml.',
        'Завершіть OAuth через hermes mcp login mcp-aio або залиште auth: oauth у YAML; Hermes зберігає токени в ~/.hermes/mcp-tokens/.',
        'Виконайте hermes mcp test mcp-aio і hermes mcp list, потім запустіть Hermes і викличте tool_search.',
      ],
      note: 'Для запасного токена покладіть AENV_TOKEN у ~/.hermes/.env; Hermes розгортає ${AENV_TOKEN}, тому ніколи не записуйте токен у config.yaml. Використовуйте hermes mcp configure mcp-aio або hermes mcp remove mcp-aio для керування сервером.',
    },
    codex: {
      steps: [
        'Виконайте команди codex mcp add і codex mcp login нижче або вставте цей TOML у ~/.codex/config.toml.',
        'Підтвердьте сторінку згоди OAuth у браузері. Для запасного токена експортуйте AENV_TOKEN і залиште bearer_token_env_var = "AENV_TOKEN".',
        'Запустіть новий сеанс Codex або IDE; попросіть Codex викликати tool_search; профіль gateway має п’ять інструментів.',
      ],
      note: 'TOML також може бути в .codex/config.toml довіреного проєкту. Токен залишається поза файлом.',
    },
    'gemini-cli': {
      steps: [
        'Виконайте команду gemini mcp add нижче або збережіть цю конфігурацію як .gemini/settings.json або ~/.gemini/settings.json.',
        'Запустіть gemini у довіреній теці; підтвердьте OAuth у браузері або виконайте /mcp auth mcp-aio.',
        'Виконайте /mcp або gemini mcp list і переконайтеся, що mcp-aio показує п’ять інструментів.',
      ],
      note: 'Використовуйте псевдонім mcp-aio, а не mcp_aio. httpUrl — це Streamable HTTP; url — старіший транспорт SSE.',
    },
    'copilot-cli': {
      steps: [
        'Виконайте команду copilot mcp add нижче або збережіть цю конфігурацію як ~/.copilot/mcp-config.json.',
        'Підтвердьте OAuth у браузері під час першого запуску або виконайте /mcp auth mcp-aio. Залиште список tools у записі.',
        'Відкрийте сервер mcp-aio у Copilot CLI й перевірте, що він показує п’ять інструментів.',
      ],
      note: 'Файлами проєкту також можуть бути .github/mcp.json або .mcp.json робочого простору. client_credentials без інтерфейсу потребує Copilot CLI 1.0.124+ і клієнта, зареєстрованого на сервері.',
    },
    goose: {
      steps: [
        'Вставте цей YAML у ~/.config/goose/config.yaml під extensions або виконайте setup --host goose --apply.',
        'Відкрийте Goose і підтвердьте в браузері сторінку згоди OAuth для віддаленого розширення під час першого запуску.',
        'Перевірте, що розширення mcp-aio ввімкнено й воно показує п’ять інструментів.',
      ],
      note: 'У Goose немає команди goose mcp add. Запасний токен використовує лише посилання на змінну середовища.',
    },
    zed: {
      steps: [
        'Додайте цей JSON до ~/.config/zed/settings.json під context_servers (Windows: %APPDATA%\\Zed\\settings.json).',
        'Відкрийте панель агента Zed і підтвердьте сторінку згоди OAuth у браузері під час першого запуску.',
        'Відкрийте контекстний сервер mcp-aio й перевірте, що він показує п’ять інструментів.',
      ],
    },
    continue: {
      steps: [
        'Додайте цей JSON до ~/.continue/config.json під mcpServers або виконайте setup --host continue --apply.',
        'Підтвердьте сторінку згоди OAuth у браузері під час першого запуску.',
        'Перезавантажте Continue й перевірте, що mcp-aio показує п’ять інструментів.',
      ],
      note: 'Continue 2.0.0 показує інструменти лише під час підключення; перезавантажте хост після зміни каталогу. Його репозиторій лише для читання з 2026-12-14.',
    },
    opencode: {
      steps: [
        'Додайте цей JSON до opencode.jsonc (або ~/.config/opencode/opencode.jsonc) або використайте opencode mcp add із цією адресою.',
        'Підтвердьте OAuth у браузері під час першого запуску; OpenCode використовує CIMD.',
        'Відкрийте OpenCode й перевірте, що mcp-aio показує п’ять інструментів.',
      ],
      note: 'Ключ V2 — mcp.servers. Додайте JSONC вручну або використайте opencode mcp add; --global записує файл користувача.',
    },
    antigravity: {
      steps: [
        'Додайте цей JSON до ~/.gemini/config/mcp_config.json; файл спільний для Antigravity App, IDE і CLI.',
        'Підтвердьте OAuth у браузері під час першого запуску; Antigravity використовує CIMD.',
        'Відкрийте Antigravity й перевірте, що mcp-aio показує п’ять інструментів.',
      ],
      note: 'MCP Apps відображається в застосунку; CLI виконує ті самі інструменти як звичайний текст.',
    },
    'grok-build': {
      steps: [
        'Додайте цей TOML до ~/.grok/config.toml або .grok/config.toml у проєкті.',
        'Підтвердьте OAuth у браузері під час першого запуску; CIMD потребує Grok Build 2.0.9 або новішої версії.',
        'Відкрийте Grok Build й перевірте, що mcp-aio показує п’ять інструментів.',
      ],
      note: 'Залиште профіль gateway. Skills використовує x.ai/skills/list; MCP Apps, Tasks і Events не підтримуються.',
    },
  },
}
