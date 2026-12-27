// i18n-data: R548 SEP-2792 shared human-facing tool text in six languages.
// This file is language data only (localized strings); it is not sent to an
// agent as logic and stays outside the English-only source sweep.
import type { LocalizedText } from './product-i18n.js'

const L = (en: string, pl: string, de: string, es: string, fr: string, uk: string): LocalizedText => ({
  en,
  pl,
  de,
  es,
  fr,
  uk,
})

export const INVALID_ARGUMENTS_TITLE = L(
  'Invalid arguments for tool "{tool}": {detail}',
  'Nieprawidłowe argumenty narzędzia „{tool}”: {detail}',
  'Ungültige Argumente für Werkzeug „{tool}”: {detail}',
  'Argumentos no válidos para la herramienta «{tool}»: {detail}',
  'Arguments non valides pour l’outil « {tool} » : {detail}',
  'Неприпустимі аргументи для інструменту «{tool}»: {detail}',
)

export const PROJECT_NOT_FOUND = L(
  'Orchestrator project "{id}" does not exist, so nothing was written.',
  'Projekt Orchestratora „{id}” nie istnieje, więc nic nie zapisano.',
  'Das Orchestrator-Projekt „{id}” existiert nicht, daher wurde nichts geschrieben.',
  'El proyecto de Orchestrator «{id}» no existe, así que no se escribió nada.',
  'Le projet Orchestrator « {id} » n’existe pas, rien n’a donc été écrit.',
  'Проєкт Orchestrator «{id}» не існує, тому нічого не записано.',
)

export const FILE_NOT_FOUND = L(
  'File "{path}" not found.',
  'Nie znaleziono pliku „{path}”.',
  'Datei „{path}” nicht gefunden.',
  'No se encontró el archivo «{path}».',
  'Fichier « {path} » introuvable.',
  'Файл «{path}» не знайдено.',
)

export const READ_ONLY_MESSAGE = L(
  'Tool "{tool}" is disabled because the server runs in read-only mode (AGENT_ENV_READONLY=1).',
  'Narzędzie „{tool}” jest wyłączone, bo serwer działa w trybie tylko do odczytu (AGENT_ENV_READONLY=1).',
  'Werkzeug „{tool}” ist deaktiviert, weil der Server im schreibgeschützten Modus läuft (AGENT_ENV_READONLY=1).',
  'La herramienta «{tool}» está desactivada porque el servidor funciona en modo de solo lectura (AGENT_ENV_READONLY=1).',
  'L’outil « {tool} » est désactivé car le serveur fonctionne en lecture seule (AGENT_ENV_READONLY=1).',
  'Інструмент «{tool}» вимкнено, бо сервер працює в режимі лише читання (AGENT_ENV_READONLY=1).',
)

export const READ_ONLY_HINT = L(
  'The server runs in read-only mode (AGENT_ENV_READONLY=1). Use a tool from tools/list whose annotations.readOnlyHint is true, or ask the operator to turn read-only mode off.',
  'Serwer działa w trybie tylko do odczytu (AGENT_ENV_READONLY=1). Użyj narzędzia z tools/list z annotations.readOnlyHint równym true albo poproś operatora o wyłączenie trybu tylko do odczytu.',
  'Der Server läuft im schreibgeschützten Modus (AGENT_ENV_READONLY=1). Verwenden Sie ein Werkzeug aus tools/list mit annotations.readOnlyHint gleich true, oder bitten Sie den Betreiber, den schreibgeschützten Modus auszuschalten.',
  'El servidor funciona en modo de solo lectura (AGENT_ENV_READONLY=1). Usa una herramienta de tools/list con annotations.readOnlyHint igual a true o pide al operador que desactive el modo de solo lectura.',
  'Le serveur fonctionne en lecture seule (AGENT_ENV_READONLY=1). Utilisez un outil de tools/list dont annotations.readOnlyHint vaut true, ou demandez à l’opérateur de désactiver le mode lecture seule.',
  'Сервер працює в режимі лише читання (AGENT_ENV_READONLY=1). Використайте інструмент із tools/list з annotations.readOnlyHint рівним true або попросіть оператора вимкнути режим лише читання.',
)

export const EXACT_CATALOG: Record<string, LocalizedText> = {
  // result.ts defaultHintFor
  'Use a public http(s) address. Local, private and link-local addresses are blocked on purpose; do not retry this one.': L(
    'Use a public http(s) address. Local, private and link-local addresses are blocked on purpose; do not retry this one.',
    'Użyj publicznego adresu http(s). Adresy lokalne, prywatne i link-local są blokowane celowo; nie ponawiaj tego wywołania.',
    'Verwenden Sie eine öffentliche http(s)-Adresse. Lokale, private und Link-Local-Adressen werden absichtlich blockiert; wiederholen Sie diesen Aufruf nicht.',
    'Usa una dirección http(s) pública. Las direcciones locales, privadas y de enlace local se bloquean a propósito; no repitas esta llamada.',
    'Utilisez une adresse http(s) publique. Les adresses locales, privées et link-local sont bloquées exprès ; ne relancez pas cet appel.',
    'Використайте публічну адресу http(s). Локальні, приватні та link-local адреси блокуються навмисно; не повторюйте цей виклик.',
  ),
  'Call skill_read without file and pick a path from the files list.': L(
    'Call skill_read without file and pick a path from the files list.',
    'Wywołaj skill_read bez pola file i wybierz ścieżkę z listy plików.',
    'Rufen Sie skill_read ohne file auf und wählen Sie einen Pfad aus der Dateiliste.',
    'Llama a skill_read sin file y elige una ruta de la lista de archivos.',
    'Appelez skill_read sans file et choisissez un chemin dans la liste des fichiers.',
    'Викличте skill_read без file і виберіть шлях зі списку файлів.',
  ),
  'Call skill_list to see the installed skills. If it is not installed, find it with skill_browse {"query": "..."} and install it with skill_import.': L(
    'Call skill_list to see the installed skills. If it is not installed, find it with skill_browse {"query": "..."} and install it with skill_import.',
    'Wywołaj skill_list, aby zobaczyć zainstalowane skille. Jeśli nie jest zainstalowany, znajdź go przez skill_browse {"query": "..."} i zainstaluj przez skill_import.',
    'Rufen Sie skill_list auf, um die installierten Skills zu sehen. Wenn er nicht installiert ist, finden Sie ihn mit skill_browse {"query": "..."} und installieren Sie ihn mit skill_import.',
    'Llama a skill_list para ver las skills instaladas. Si no está instalada, búscala con skill_browse {"query": "..."} e instálala con skill_import.',
    'Appelez skill_list pour voir les skills installés. S’il n’est pas installé, trouvez-le avec skill_browse {"query": "..."} et installez-le avec skill_import.',
    'Викличте skill_list, щоб побачити встановлені скіли. Якщо його немає, знайдіть його через skill_browse {"query": "..."} і встановіть через skill_import.',
  ),
  'Check the owner and repository name, or search all sources with skill_browse {"query": "..."}.': L(
    'Check the owner and repository name, or search all sources with skill_browse {"query": "..."}.',
    'Sprawdź nazwę właściciela i repozytorium albo przeszukaj wszystkie źródła przez skill_browse {"query": "..."}.',
    'Prüfen Sie Eigentümer- und Repository-Namen oder durchsuchen Sie alle Quellen mit skill_browse {"query": "..."}.',
    'Comprueba el propietario y el nombre del repositorio, o busca en todas las fuentes con skill_browse {"query": "..."}.',
    'Vérifiez le propriétaire et le nom du dépôt, ou cherchez dans toutes les sources avec skill_browse {"query": "..."}.',
    'Перевірте власника й назву репозиторію або пошукайте в усіх джерелах через skill_browse {"query": "..."}.',
  ),
  'Check the path: list the directory with fs_list and check the scope (workspace or sandbox), then retry with an existing path.': L(
    'Check the path: list the directory with fs_list and check the scope (workspace or sandbox), then retry with an existing path.',
    'Sprawdź ścieżkę: wylistuj katalog przez fs_list i sprawdź zakres (workspace lub sandbox), potem ponów z istniejącą ścieżką.',
    'Prüfen Sie den Pfad: Listen Sie das Verzeichnis mit fs_list auf, prüfen Sie den Bereich (Workspace oder Sandbox) und wiederholen Sie mit einem vorhandenen Pfad.',
    'Comprueba la ruta: lista el directorio con fs_list, revisa el ámbito (workspace o sandbox) y vuelve a intentarlo con una ruta existente.',
    'Vérifiez le chemin : listez le répertoire avec fs_list, contrôlez la portée (workspace ou sandbox), puis réessayez avec un chemin existant.',
    'Перевірте шлях: виведіть каталог через fs_list, перевірте область (workspace або sandbox), потім повторіть із наявним шляхом.',
  ),
  'Check the id with the matching list tool (for example memory_list, task_list, goal_list or agent_list), then retry with an existing id.': L(
    'Check the id with the matching list tool (for example memory_list, task_list, goal_list or agent_list), then retry with an existing id.',
    'Sprawdź id odpowiednim narzędziem listującym (np. memory_list, task_list, goal_list lub agent_list), potem ponów z istniejącym id.',
    'Prüfen Sie die ID mit dem passenden Listenwerkzeug (zum Beispiel memory_list, task_list, goal_list oder agent_list) und wiederholen Sie mit einer vorhandenen ID.',
    'Comprueba el id con la herramienta de lista correspondiente (por ejemplo memory_list, task_list, goal_list o agent_list) y vuelve a intentarlo con un id existente.',
    'Vérifiez l’id avec l’outil de liste correspondant (par exemple memory_list, task_list, goal_list ou agent_list), puis réessayez avec un id existant.',
    'Перевірте id відповідним інструментом списку (наприклад, memory_list, task_list, goal_list або agent_list), потім повторіть із наявним id.',
  ),
  'Check the token scopes and the active profile; ask the operator to grant the missing scope or use an allowed tool.': L(
    'Check the token scopes and the active profile; ask the operator to grant the missing scope or use an allowed tool.',
    'Sprawdź zakresy tokenu i aktywny profil; poproś operatora o nadanie brakującego zakresu albo użyj dozwolonego narzędzia.',
    'Prüfen Sie Token-Bereiche und aktives Profil; bitten Sie den Betreiber um den fehlenden Bereich oder verwenden Sie ein erlaubtes Werkzeug.',
    'Comprueba los ámbitos del token y el perfil activo; pide al operador el ámbito que falta o usa una herramienta permitida.',
    'Vérifiez les portées du jeton et le profil actif ; demandez à l’opérateur la portée manquante ou utilisez un outil autorisé.',
    'Перевірте області токена й активний профіль; попросіть оператора надати відсутню область або використайте дозволений інструмент.',
  ),
  'Wait for the retry window (Retry-After or X-RateLimit-Reset), then call the tool again.': L(
    'Wait for the retry window (Retry-After or X-RateLimit-Reset), then call the tool again.',
    'Poczekaj na okno ponowienia (Retry-After lub X-RateLimit-Reset), potem wywołaj narzędzie ponownie.',
    'Warten Sie auf das Wiederholungsfenster (Retry-After oder X-RateLimit-Reset) und rufen Sie das Werkzeug dann erneut auf.',
    'Espera la ventana de reintento (Retry-After o X-RateLimit-Reset) y vuelve a llamar a la herramienta.',
    'Attendez la fenêtre de nouvelle tentative (Retry-After ou X-RateLimit-Reset), puis rappelez l’outil.',
    'Зачекайте вікно повтору (Retry-After або X-RateLimit-Reset), потім викличте інструмент знову.',
  ),
  'Set the required token in the server environment or configuration, then call the tool again; never put a token in a repository file.': L(
    'Set the required token in the server environment or configuration, then call the tool again; never put a token in a repository file.',
    'Ustaw wymagany token w środowisku serwera lub konfiguracji, potem wywołaj narzędzie ponownie; nigdy nie umieszczaj tokenu w pliku repozytorium.',
    'Setzen Sie das erforderliche Token in der Serverumgebung oder Konfiguration und rufen Sie das Werkzeug dann erneut auf; legen Sie ein Token niemals in einer Repository-Datei ab.',
    'Configura el token requerido en el entorno o la configuración del servidor y vuelve a llamar a la herramienta; nunca pongas un token en un archivo del repositorio.',
    'Définissez le jeton requis dans l’environnement ou la configuration du serveur, puis rappelez l’outil ; ne placez jamais un jeton dans un fichier du dépôt.',
    'Задайте потрібний токен у середовищі сервера або конфігурації, потім викличте інструмент знову; ніколи не кладіть токен у файл репозиторію.',
  ),
  'Use a workspace or sandbox relative path inside the allowed root; do not use ".." or absolute paths.': L(
    'Use a workspace or sandbox relative path inside the allowed root; do not use ".." or absolute paths.',
    'Użyj ścieżki względnej wewnątrz dozwolonego katalogu workspace lub sandbox; nie używaj ".." ani ścieżek absolutnych.',
    'Verwenden Sie einen relativen Pfad innerhalb des erlaubten Workspace- oder Sandbox-Stamms; verwenden Sie weder ".." noch absolute Pfade.',
    'Usa una ruta relativa dentro de la raíz permitida de workspace o sandbox; no uses ".." ni rutas absolutas.',
    'Utilisez un chemin relatif dans la racine autorisée du workspace ou du sandbox ; n’utilisez ni ".." ni de chemin absolu.',
    'Використайте відносний шлях у дозволеному корені workspace або sandbox; не використовуйте ".." чи абсолютні шляхи.',
  ),
  'Stop and check the upstream service or network, then retry once when it is reachable; do not loop.': L(
    'Stop and check the upstream service or network, then retry once when it is reachable; do not loop.',
    'Zatrzymaj się i sprawdź usługę nadrzędną lub sieć, potem ponów raz, gdy będzie dostępna; nie pętl.',
    'Halten Sie an und prüfen Sie den Upstream-Dienst oder das Netzwerk, dann wiederholen Sie einmal, sobald es erreichbar ist; nicht in einer Schleife wiederholen.',
    'Detente y comprueba el servicio de origen o la red, luego reintenta una vez cuando esté disponible; no repitas en bucle.',
    'Arrêtez-vous et vérifiez le service amont ou le réseau, puis réessayez une fois lorsqu’il est joignable ; ne bouclez pas.',
    'Зупиніться й перевірте вищестоящий сервіс або мережу, потім повторіть один раз, коли він доступний; не зациклюйтеся.',
  ),
  // runtime.ts / MESSAGES
  'The server runs in read-only mode (AGENT_ENV_READONLY=1). Use a tool from tools/list whose annotations.readOnlyHint is true, or ask the operator to turn read-only mode off.': READ_ONLY_HINT,
  'No Orchestrator project is active, so this call has nowhere to write. The projectId argument is optional only when a project exists.': L(
    'No Orchestrator project is active, so this call has nowhere to write. The projectId argument is optional only when a project exists.',
    'Żaden projekt Orchestratora nie jest aktywny, więc to wywołanie nie ma gdzie zapisać. Argument projectId jest opcjonalny tylko wtedy, gdy projekt istnieje.',
    'Kein Orchestrator-Projekt ist aktiv, daher hat dieser Aufruf kein Ziel zum Schreiben. Das Argument projectId ist nur optional, wenn ein Projekt existiert.',
    'No hay ningún proyecto de Orchestrator activo, así que esta llamada no tiene dónde escribir. El argumento projectId es opcional solo cuando existe un proyecto.',
    'Aucun projet Orchestrator n’est actif, cet appel n’a donc nulle part où écrire. L’argument projectId n’est facultatif que lorsqu’un projet existe.',
    'Жоден проєкт Orchestrator не активний, тому цьому виклику нікуди записати. Аргумент projectId необов’язковий лише тоді, коли проєкт існує.',
  ),
  'Create a project in the operator console (Coordination and Shared Environment), or pass projectId of an existing one; orchestrator_status lists the ids.': L(
    'Create a project in the operator console (Coordination and Shared Environment), or pass projectId of an existing one; orchestrator_status lists the ids.',
    'Utwórz projekt w konsoli operatora (Koordynacja i wspólne środowisko) albo podaj projectId istniejącego; orchestrator_status wypisuje identyfikatory.',
    'Erstellen Sie ein Projekt in der Bedienerkonsole (Koordination und gemeinsame Umgebung) oder übergeben Sie projectId eines vorhandenen; orchestrator_status listet die IDs auf.',
    'Crea un proyecto en la consola del operador (Coordinación y entorno compartido) o pasa el projectId de uno existente; orchestrator_status lista los ids.',
    'Créez un projet dans la console opérateur (Coordination et environnement partagé) ou passez le projectId d’un projet existant ; orchestrator_status liste les ids.',
    'Створіть проєкт у консолі оператора (Координація та спільне середовище) або передайте projectId наявного; orchestrator_status виводить ідентифікатори.',
  ),
  'Call orchestrator_status to list the project ids, then pass one of them as projectId.': L(
    'Call orchestrator_status to list the project ids, then pass one of them as projectId.',
    'Wywołaj orchestrator_status, aby zobaczyć identyfikatory projektów, potem podaj jeden z nich jako projectId.',
    'Rufen Sie orchestrator_status auf, um die Projekt-IDs zu sehen, und übergeben Sie dann eine davon als projectId.',
    'Llama a orchestrator_status para ver los ids de proyectos y luego pasa uno como projectId.',
    'Appelez orchestrator_status pour lister les ids des projets, puis passez-en un comme projectId.',
    'Викличте orchestrator_status, щоб побачити ідентифікатори проєктів, потім передайте один із них як projectId.',
  ),
  'No capability category matched the query. Try a task word such as PDF, archive, symbol, notebook, browser, memory, database, deploy or search.': L(
    'No capability category matched the query. Try a task word such as PDF, archive, symbol, notebook, browser, memory, database, deploy or search.',
    'Żadna kategoria możliwości nie pasuje do zapytania. Spróbuj słowa zadania, np. PDF, archiwum, symbol, notatnik, przeglądarka, pamięć, baza danych, wdrożenie lub wyszukiwanie.',
    'Keine Fähigkeitskategorie passt zur Anfrage. Versuchen Sie ein Aufgabenwort wie PDF, Archiv, Symbol, Notizbuch, Browser, Speicher, Datenbank, Deployment oder Suche.',
    'Ninguna categoría de capacidad coincide con la consulta. Prueba una palabra de tarea como PDF, archivo, símbolo, cuaderno, navegador, memoria, base de datos, despliegue o búsqueda.',
    'Aucune catégorie de capacité ne correspond à la requête. Essayez un mot de tâche comme PDF, archive, symbole, carnet, navigateur, mémoire, base de données, déploiement ou recherche.',
    'Жодна категорія можливостей не відповідає запиту. Спробуйте слово завдання, наприклад PDF, архів, символ, нотатник, браузер, пам’ять, база даних, розгортання або пошук.',
  ),
  // invalidArgumentsHint phrases
  'Check the field type and the allowed values in the message above.': L(
    'Check the field type and the allowed values in the message above.',
    'Sprawdź typ pola i dozwolone wartości w komunikacie powyżej.',
    'Prüfen Sie den Feldtyp und die zulässigen Werte in der Meldung oben.',
    'Comprueba el tipo de campo y los valores permitidos en el mensaje de arriba.',
    'Vérifiez le type du champ et les valeurs autorisées dans le message ci-dessus.',
    'Перевірте тип поля й дозволені значення в повідомленні вище.',
  ),
  'Every field is described in the tool schema (tools/list).': L(
    'Every field is described in the tool schema (tools/list).',
    'Każde pole jest opisane w schemacie narzędzia (tools/list).',
    'Jedes Feld ist im Werkzeugschema (tools/list) beschrieben.',
    'Cada campo está descrito en el esquema de la herramienta (tools/list).',
    'Chaque champ est décrit dans le schéma de l’outil (tools/list).',
    'Кожне поле описане в схемі інструменту (tools/list).',
  ),
}

export const PHRASE_CATALOG: Array<{ en: string; text: LocalizedText }> = [
  {
    en: 'Fix these fields: ',
    text: L(
      'Fix these fields: ',
      'Popraw te pola: ',
      'Korrigieren Sie diese Felder: ',
      'Corrige estos campos: ',
      'Corrigez ces champs : ',
      'Виправте ці поля: ',
    ),
  },
  {
    en: 'Required and missing: ',
    text: L(
      'Required and missing: ',
      'Wymagane i brakujące: ',
      'Erforderlich und fehlend: ',
      'Obligatorios y ausentes: ',
      'Obligatoires et manquants : ',
      'Обов’язкові та відсутні: ',
    ),
  },
  {
    en: 'Check the field type and the allowed values in the message above.',
    text: EXACT_CATALOG['Check the field type and the allowed values in the message above.']!,
  },
  {
    en: 'Every field is described in the tool schema (tools/list).',
    text: EXACT_CATALOG['Every field is described in the tool schema (tools/list).']!,
  },
]
