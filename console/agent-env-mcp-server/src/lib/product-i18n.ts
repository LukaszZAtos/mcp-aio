// i18n-data: locale-aware product text for server-side seeds and demo records.
// Seeded product records (role/tool bundles, playbooks, universal registry
// entries, the sample handoff capsule and the sample multimodal grounder) are
// fetched by id or slug and translated on the API boundary. User/agent records
// (Blackboard slots, memory notes, logs, handoff text created by an agent) are
// not in these tables and stay untouched.

export const PRODUCT_LANGS = ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const

export type ProductLang = (typeof PRODUCT_LANGS)[number]

export type LocalizedText = Record<ProductLang, string>

const L = (
  pl: string,
  en: string,
  de: string,
  es: string,
  fr: string,
  uk: string,
): LocalizedText => ({ pl, en, de, es, fr, uk })

export interface ProductBundleTranslation {
  name: LocalizedText
  targetRole: LocalizedText
  description: LocalizedText
  readinessChecklist: LocalizedText[]
}

export interface ProductPlaybookStepTranslation {
  title: LocalizedText
  purpose: LocalizedText
}

export interface ProductPlaybookTranslation {
  name: LocalizedText
  description: LocalizedText
  targetRole: LocalizedText
  steps: ProductPlaybookStepTranslation[]
}

export interface ProductUniversalSkillTranslation {
  name: LocalizedText
  description: LocalizedText
  initialChangelog: LocalizedText
}

export interface ProductHandoffTranslation {
  taskTitle: LocalizedText
  fromAgentRole: LocalizedText
  toAgentRole: LocalizedText
  executiveSummary: LocalizedText
  completedDeliverables: LocalizedText[]
  nextStepChecklist: LocalizedText[]
}

export const PRODUCT_BUNDLES: Record<string, ProductBundleTranslation> = {
  'multi-agent-coordinator-pack': {
    name: L(
      'Pakiet Koordynatora Wieloagentowego & Architekta',
      'Multi-agent coordinator and architect bundle',
      'Bundle für Multi-Agent-Koordination und Architektur',
      'Paquete de coordinación multiagente y arquitectura',
      'Pack de coordination multi-agent et d’architecture',
      'Пакет багатоагентного координатора та архітектора',
    ),
    targetRole: L(
      'Koordynator Zespołu / Lead Architect',
      'Team coordinator / lead architect',
      'Teamkoordinator / Lead Architect',
      'Coordinador de equipo / Lead Architect',
      'Coordinateur d’équipe / Lead Architect',
      'Координатор команди / Lead Architect',
    ),
    description: L(
      'Kompletny zestaw narzędzi do synchronizacji tablicy Blackboard, zarządzania blokadami ścieżek i symboli, prowadzenia głosowań RFC oraz serializacji zadań w Orkiestratorze.',
      'Complete tool set for Blackboard sync, path and symbol lock management, RFC voting and task serialization in the Orchestrator.',
      'Vollständiges Toolset für die Blackboard-Synchronisierung, die Verwaltung von Pfad- und Symbol-Sperren, RFC-Abstimmungen und die Aufgabenserialisierung im Orchestrator.',
      'Conjunto completo de herramientas para sincronizar el tablero Blackboard, gestionar bloqueos de rutas y símbolos, celebrar votaciones RFC y serializar tareas en el Orchestrator.',
      'Ensemble complet d’outils pour synchroniser le tableau Blackboard, gérer les verrous de chemins et de symboles, mener les votes RFC et sérialiser les tâches dans l’Orchestrator.',
      'Повний набір інструментів для синхронізації дошки Blackboard, керування блокуваннями шляхів і символів, голосувань RFC та серіалізації завдань в Orchestrator.',
    ),
    readinessChecklist: [
      L(
        'Połącz się ze wspólną sesją MCP (?session=shared_team_main)',
        'Connect to the shared MCP session (?session=shared_team_main)',
        'Mit der gemeinsamen MCP-Sitzung verbinden (?session=shared_team_main)',
        'Conéctate a la sesión MCP compartida (?session=shared_team_main)',
        'Se connecter à la session MCP partagée (?session=shared_team_main)',
        'Підключитися до спільної сесії MCP (?session=shared_team_main)',
      ),
      L(
        'Odczytaj potwierdzone kontrakty z tablicy Blackboard',
        'Read verified contracts from the Blackboard board',
        'Bestätigte Verträge aus dem Blackboard lesen',
        'Lee los contratos verificados del tablero Blackboard',
        'Lire les contrats vérifiés du tableau Blackboard',
        'Прочитати підтверджені контракти з дошки Blackboard',
      ),
      L(
        'Sprawdź aktywne blokady semantyczne przed zapisem plików',
        'Verify active semantic locks before writing files',
        'Aktive semantische Sperren vor dem Schreiben von Dateien prüfen',
        'Verifica los bloqueos semánticos activos antes de escribir archivos',
        'Vérifier les verrous sémantiques actifs avant d’écrire des fichiers',
        'Перевірити активні семантичні блокування перед записом файлів',
      ),
    ],
  },
  'security-auditor-fortress-pack': {
    name: L(
      'Pakiet Audytora Bezpieczeństwa i Zgodności Kontraktów',
      'Security auditor and contract compliance bundle',
      'Bundle für Sicherheitsaudit und Vertragscompliance',
      'Paquete de auditoría de seguridad y cumplimiento de contratos',
      'Pack d’audit de sécurité et de conformité des contrats',
      'Пакет аудитора безпеки та відповідності контрактам',
    ),
    targetRole: L(
      'Audytor Bezpieczeństwa i Zgodności Kontraktów',
      'Security & Compliance Auditor',
      'Security- und Compliance-Auditor',
      'Auditor de seguridad y cumplimiento',
      'Auditeur de sécurité et de conformité',
      'Аудитор безпеки та відповідності',
    ),
    description: L(
      'Zestaw narzędzi do audytu reguł PolicyStore, detekcji Lethal Trifecta, weryfikacji podpisów Ed25519/SHA-256 oraz nieinwazyjnego testowania w piaskownicy Zero-I/O.',
      'Tool set for PolicyStore rule audits, lethal trifecta detection, Ed25519/SHA-256 signature checks and non-invasive testing in the zero-I/O sandbox.',
      'Toolset für PolicyStore-Regelprüfungen, Lethal-Trifecta-Erkennung, Ed25519/SHA-256-Signaturprüfungen und nicht-invasive Tests in der Zero-I/O-Sandbox.',
      'Conjunto de herramientas para auditar reglas de PolicyStore, detectar la trifecta letal, verificar firmas Ed25519/SHA-256 y hacer pruebas no invasivas en la sandbox Zero-I/O.',
      'Ensemble d’outils pour auditer les règles PolicyStore, détecter la trifecta létale, vérifier les signatures Ed25519/SHA-256 et tester sans intrusion dans la sandbox zéro-I/O.',
      'Набір інструментів для аудиту правил PolicyStore, виявлення Lethal Trifecta, перевірки підписів Ed25519/SHA-256 та неінвазивного тестування в пісочниці Zero-I/O.',
    ),
    readinessChecklist: [
      L(
        'Bramka zatwierdzania aktywna (enforcePolicyGates = true)',
        'Approval gate active (enforcePolicyGates = true)',
        'Genehmigungsschranke aktiv (enforcePolicyGates = true)',
        'Puerta de aprobación activa (enforcePolicyGates = true)',
        'Porte d’approbation active (enforcePolicyGates = true)',
        'Шлюз схвалення активний (enforcePolicyGates = true)',
      ),
      L(
        'Sprawdzenie wyniku Auto-Compliance Auditor >= 85%',
        'Auto-Compliance Auditor score check >= 85%',
        'Prüfung des Auto-Compliance-Auditor-Ergebnisses >= 85 %',
        'Comprobación de la puntuación de Auto-Compliance Auditor >= 85 %',
        'Vérification du score Auto-Compliance Auditor >= 85 %',
        'Перевірка результату Auto-Compliance Auditor >= 85%',
      ),
      L(
        'Zweryfikuj łańcuch skrótów SHA-256 w skarbcu wiedzy',
        'Verify the SHA-256 digest chain in the knowledge vault',
        'SHA-256-Digest-Kette im Wissensspeicher prüfen',
        'Verifica la cadena de resúmenes SHA-256 en la bóveda de conocimiento',
        'Vérifier la chaîne de condensats SHA-256 dans le coffre de connaissances',
        'Перевірити ланцюжок дайджестів SHA-256 у сховищі знань',
      ),
    ],
  },
  'rapid-code-builder-cursor-pack': {
    name: L(
      'Pakiet Szybkiego Kodowania i UI (Cursor, maks. 40 narzędzi)',
      'Fast code and UI engineer bundle (Cursor, 40 tools or fewer)',
      'Bundle für schnelle Code- und UI-Entwicklung (Cursor, höchstens 40 Tools)',
      'Paquete de código e interfaz rápido (Cursor, máximo 40 herramientas)',
      'Pack de développement code et UI rapide (Cursor, 40 outils ou moins)',
      'Пакет швидкої розробки коду та UI (Cursor, до 40 інструментів)',
    ),
    targetRole: L(
      'Agent Wdrożeniowy Full-Stack & UI',
      'Full-Stack & UI Implementation Agent',
      'Full-Stack- und UI-Umsetzungsagent',
      'Agente de implementación Full-Stack y UI',
      'Agent d’implémentation Full-Stack et UI',
      'Агент реалізації Full-Stack та UI',
    ),
    description: L(
      'Pakiet zoptymalizowany pod limit 40 narzędzi w IDE: edycja plików, fuzzy patchowanie kodu, symulacja dry-run, praca z Git i uruchamianie testów regresyjnych.',
      'A bundle optimized for the 40-tool IDE limit: file editing, fuzzy code patching, dry-run simulation, Git work and regression test runs.',
      'Ein Bundle für das IDE-Limit von 40 Tools: Dateibearbeitung, Fuzzy-Code-Patching, Dry-Run-Simulation, Git-Arbeit und Regressionstests.',
      'Un paquete optimizado para el límite de 40 herramientas del IDE: edición de archivos, parcheo difuso de código, simulación dry-run, trabajo con Git y pruebas de regresión.',
      'Un pack optimisé pour la limite de 40 outils de l’IDE : édition de fichiers, patch de code flou, simulation dry-run, travail Git et tests de régression.',
      'Пакет, оптимізований для обмеження IDE у 40 інструментів: редагування файлів, fuzzy-патчинг коду, dry-run симуляція, робота з Git і регресійні тести.',
    ),
    readinessChecklist: [
      L(
        'Pozyskaj lease ownedPaths w Orkiestratorze',
        'Acquire the ownedPaths lease in the Orchestrator',
        'ownedPaths-Lease im Orchestrator erwerben',
        'Adquiere el lease ownedPaths en el Orchestrator',
        'Acquérir le bail ownedPaths dans l’Orchestrator',
        'Отримати lease ownedPaths в Orchestrator',
      ),
      L(
        'Pobierz szkielet symboli przed pełnym odczytem dużych plików',
        'Fetch the symbol skeleton before reading large files in full',
        'Symbolgerüst abrufen, bevor große Dateien vollständig gelesen werden',
        'Obtén el esqueleto de símbolos antes de leer archivos grandes completos',
        'Récupérer le squelette des symboles avant de lire les gros fichiers en entier',
        'Отримати скелет символів перед повним читанням великих файлів',
      ),
      L(
        'Uruchom tsc --noEmit oraz testy po zmianie',
        'Run tsc --noEmit and the tests after the change',
        'Nach der Änderung tsc --noEmit und die Tests ausführen',
        'Ejecuta tsc --noEmit y las pruebas tras el cambio',
        'Exécuter tsc --noEmit et les tests après la modification',
        'Запустити tsc --noEmit і тести після зміни',
      ),
    ],
  },
  'deep-context-rag-researcher-pack': {
    name: L(
      'Pakiet Eksploratora Kontekstu, Grafu Pamięci i Skarbca Wiedzy',
      'Context explorer, memory graph and knowledge vault bundle',
      'Bundle für Kontexterkundung, Gedächtnisgraph und Wissensspeicher',
      'Paquete de explorador de contexto, grafo de memoria y bóveda de conocimiento',
      'Pack d’exploration de contexte, de graphe de mémoire et de coffre de connaissances',
      'Пакет дослідника контексту, графа пам’яті та сховища знань',
    ),
    targetRole: L(
      'Inżynier Kontekstu & Wiedzy RAG',
      'Context & RAG Knowledge Engineer',
      'Kontext- und RAG-Wissensingenieur',
      'Ingeniero de conocimiento y contexto RAG',
      'Ingénieur contexte et connaissances RAG',
      'Інженер контексту та знань RAG',
    ),
    description: L(
      'Narzędzia do multimodalnej ekstrakcji faktów, hybrydowego wyszukiwania RAG/GraphStore, pieczętowania ustaleń w skarbcu wiedzy oraz czyszczenia szumu przez zamiatarkę pamięci.',
      'Tools for multimodal fact extraction, hybrid RAG/GraphStore search, sealing findings in the knowledge vault and noise cleanup with the memory sweeper.',
      'Tools für multimodale Faktenextraktion, hybride RAG/GraphStore-Suche, das Versiegeln von Ergebnissen im Wissensspeicher und die Rauschbereinigung mit dem Memory-Sweeper.',
      'Herramientas de extracción multimodal de hechos, búsqueda híbrida RAG/GraphStore, sellado de hallazgos en la bóveda de conocimiento y limpieza de ruido con el barrendero de memoria.',
      'Outils d’extraction multimodale de faits, de recherche hybride RAG/GraphStore, de scellement des résultats dans le coffre de connaissances et de nettoyage du bruit avec le balayeur de mémoire.',
      'Інструменти для мультимодального видобутку фактів, гібридного пошуку RAG/GraphStore, запечатування висновків у сховищі знань і очищення шуму за допомогою memory sweeper.',
    ),
    readinessChecklist: [
      L(
        'Sprawdź przypięte groundery kontekstu w sesji',
        'Check the pinned context grounders in the session',
        'Angeheftete Kontext-Grounder in der Sitzung prüfen',
        'Revisa los grounders de contexto fijados en la sesión',
        'Vérifier les grounders de contexte épinglés dans la session',
        'Перевірити закріплені grounders контексту в сесії',
      ),
      L(
        'Promocja potwierdzonych faktów do skarbca wiedzy (SHA-256)',
        'Promotion of verified facts to the knowledge vault (SHA-256)',
        'Beförderung bestätigter Fakten in den Wissensspeicher (SHA-256)',
        'Promoción de hechos verificados a la bóveda de conocimiento (SHA-256)',
        'Promotion des faits vérifiés vers le coffre de connaissances (SHA-256)',
        'Просування підтверджених фактів до сховища знань (SHA-256)',
      ),
    ],
  },
}

export const PRODUCT_PLAYBOOKS: Record<string, ProductPlaybookTranslation> = {
  'contract-first-multi-agent-delivery': {
    name: L(
      'Potok wdrożenia contract-first z blokadą semantyczną i bramką testów',
      'Contract-first deployment pipeline with semantic lock and test gate',
      'Contract-first-Deployment-Pipeline mit semantischer Sperre und Test-Gate',
      'Pipeline de despliegue contract-first con bloqueo semántico y puerta de pruebas',
      'Pipeline de déploiement contract-first avec verrou sémantique et porte de tests',
      'Конвеєр розгортання contract-first із семантичним блокуванням і тестовим шлюзом',
    ),
    description: L(
      'Standardowa receptura współpracy wielu agentów: pobierz fakty z tablicy Blackboard, zarezerwuj symbol lub API blokadą semantyczną, nałóż fuzzy patch z weryfikacją dry-run i opublikuj zweryfikowany kontrakt.',
      'Standard multi-agent collaboration recipe: fetch facts from the Blackboard, reserve the symbol or API with a semantic lock, apply a fuzzy patch with dry-run verification and publish the verified contract.',
      'Standardrezept für die Zusammenarbeit mehrerer Agenten: Fakten vom Blackboard holen, Symbol oder API mit einer semantischen Sperre reservieren, einen Fuzzy-Patch mit Dry-Run-Prüfung anwenden und den geprüften Vertrag veröffentlichen.',
      'Receta estándar de colaboración multiagente: obtén hechos del Blackboard, reserva el símbolo o la API con un bloqueo semántico, aplica un parche difuso con verificación dry-run y publica el contrato verificado.',
      'Recette standard de collaboration multi-agent : récupérer les faits du Blackboard, réserver le symbole ou l’API avec un verrou sémantique, appliquer un patch flou avec vérification dry-run et publier le contrat vérifié.',
      'Стандартний рецепт багатоагентної співпраці: отримати факти з Blackboard, зарезервувати символ або API семантичним блокуванням, застосувати fuzzy-патч із dry-run перевіркою та опублікувати перевірений контракт.',
    ),
    targetRole: L(
      'Agent Wdrożeniowy Full-Stack & UI',
      'Full-Stack & UI Implementation Agent',
      'Full-Stack- und UI-Umsetzungsagent',
      'Agente de implementación Full-Stack y UI',
      'Agent d’implémentation Full-Stack et UI',
      'Агент реалізації Full-Stack та UI',
    ),
    steps: [
      {
        title: L(
          'Synchronizacja tablicy Blackboard',
          'Blackboard board sync',
          'Blackboard-Synchronisierung',
          'Sincronización del tablero Blackboard',
          'Synchronisation du tableau Blackboard',
          'Синхронізація дошки Blackboard',
        ),
        purpose: L(
          'Pobierz aktualne kontrakty API i potwierdzone fakty przed edycją.',
          'Fetch the current API contracts and confirmed facts before editing.',
          'Aktuelle API-Verträge und bestätigte Fakten vor der Bearbeitung abrufen.',
          'Obtén los contratos API actuales y los hechos confirmados antes de editar.',
          'Récupérer les contrats API actuels et les faits confirmés avant de modifier.',
          'Отримати поточні контракти API та підтверджені факти перед редагуванням.',
        ),
      },
      {
        title: L(
          'Zarezerwuj zasób blokadą semantyczną',
          'Reserve a resource with a semantic lock',
          'Ressource mit einer semantischen Sperre reservieren',
          'Reserva un recurso con un bloqueo semántico',
          'Réserver une ressource avec un verrou sémantique',
          'Зарезервувати ресурс семантичним блокуванням',
        ),
        purpose: L(
          'Chroń modyfikowany symbol lub endpoint przed kolizją z innym agentem.',
          'Protect the modified symbol or endpoint from a collision with another agent.',
          'Das geänderte Symbol oder den Endpoint vor einer Kollision mit einem anderen Agenten schützen.',
          'Protege el símbolo o endpoint modificado de una colisión con otro agente.',
          'Protéger le symbole ou l’endpoint modifié contre une collision avec un autre agent.',
          'Захистити змінений символ або endpoint від конфлікту з іншим агентом.',
        ),
      },
      {
        title: L(
          'Symulacja Dry-Run i aplikacja zmiany',
          'Dry-run simulation and change application',
          'Dry-Run-Simulation und Änderungsanwendung',
          'Simulación dry-run y aplicación del cambio',
          'Simulation dry-run et application de la modification',
          'Dry-run симуляція та застосування зміни',
        ),
        purpose: L(
          'Sprawdź blast radius i luki typów przed trwałym zapisem.',
          'Check the blast radius and type gaps before a permanent write.',
          'Blast Radius und Typlücken vor dem dauerhaften Schreiben prüfen.',
          'Comprueba el radio de impacto y los huecos de tipos antes de escribir de forma permanente.',
          'Vérifier le rayon d’impact et les lacunes de types avant une écriture définitive.',
          'Перевірити blast radius і прогалини типів перед постійним записом.',
        ),
      },
      {
        title: L(
          'Opublikuj wynik i zwolnij blokadę',
          'Publish the result and release the lock',
          'Ergebnis veröffentlichen und Sperre freigeben',
          'Publica el resultado y libera el bloqueo',
          'Publier le résultat et libérer le verrou',
          'Опублікувати результат і звільнити блокування',
        ),
        purpose: L(
          'Zapisz dowód wykonania na tablicy Blackboard i powiadom subskrybentów.',
          'Write the execution evidence to the Blackboard and notify subscribers.',
          'Ausführungsnachweis ins Blackboard schreiben und Abonnenten benachrichtigen.',
          'Escribe la evidencia de ejecución en el Blackboard y notifica a los suscriptores.',
          'Écrire la preuve d’exécution dans le Blackboard et notifier les abonnés.',
          'Записати доказ виконання на Blackboard і сповістити підписників.',
        ),
      },
    ],
  },
  'continuous-security-compliance-and-vault-seal': {
    name: L(
      'Potok audytu bezpieczeństwa, automatycznej naprawy reguł i pieczęci SHA-256',
      'Security audit, rule auto-remediation and SHA-256 seal pipeline',
      'Pipeline für Sicherheitsaudit, automatische Regelbehebung und SHA-256-Siegel',
      'Pipeline de auditoría de seguridad, corrección automática de reglas y sello SHA-256',
      'Pipeline d’audit de sécurité, de remédiation automatique des règles et de scellement SHA-256',
      'Конвеєр аудиту безпеки, автоматичного виправлення правил і запечатування SHA-256',
    ),
    description: L(
      'Automatyczny przepływ dla agenta bezpieczeństwa: skan Auto-Compliance Auditor, symulacja polityki bramki zatwierdzania, skan pośredniej iniekcji promptów i zapis raportu do skarbca wiedzy.',
      'Automatic flow for the security agent: Auto-Compliance Auditor scan, approval gate policy simulation, indirect prompt injection scan and report write to the knowledge vault.',
      'Automatischer Ablauf für den Sicherheitsagenten: Auto-Compliance-Auditor-Scan, Simulation der Genehmigungsschranken-Richtlinie, Scan auf indirekte Prompt-Injection und Berichtsspeicherung im Wissensspeicher.',
      'Flujo automático para el agente de seguridad: escaneo de Auto-Compliance Auditor, simulación de la política de la puerta de aprobación, escaneo de inyección indirecta de prompts y escritura del informe en la bóveda de conocimiento.',
      'Flux automatique pour l’agent de sécurité : scan Auto-Compliance Auditor, simulation de la politique de porte d’approbation, scan d’injection indirecte de prompts et écriture du rapport dans le coffre de connaissances.',
      'Автоматичний потік для агента безпеки: сканування Auto-Compliance Auditor, симуляція політики шлюзу схвалення, сканування непрямої ін’єкції промптів і запис звіту до сховища знань.',
    ),
    targetRole: L(
      'Specjalista ds. Bezpieczeństwa i Zgodności Polityk',
      'Security & Policy Compliance Specialist',
      'Spezialist für Sicherheits- und Richtliniencompliance',
      'Especialista en seguridad y cumplimiento de políticas',
      'Spécialiste sécurité et conformité des politiques',
      'Фахівець із безпеки та відповідності політик',
    ),
    steps: [
      {
        title: L(
          'Skanuj konfigurację pod kątem przestarzałych wzorców API',
          'Scan the configuration for outdated API patterns',
          'Konfiguration auf veraltete API-Muster prüfen',
          'Escanea la configuración en busca de patrones API obsoletos',
          'Analyser la configuration pour détecter les modèles API obsolètes',
          'Сканувати конфігурацію на застарілі шаблони API',
        ),
        purpose: L(
          'Wykrywanie ryzykownych reguł allow, Lethal Trifecta i przestarzałych wywołań SDK.',
          'Detection of risky allow rules, the lethal trifecta and outdated SDK calls.',
          'Erkennung riskanter Allow-Regeln, der Lethal Trifecta und veralteter SDK-Aufrufe.',
          'Detección de reglas allow arriesgadas, la trifecta letal y llamadas SDK obsoletas.',
          'Détection des règles allow risquées, de la trifecta létale et des appels SDK obsolètes.',
          'Виявлення ризикованих правил allow, Lethal Trifecta і застарілих викликів SDK.',
        ),
      },
      {
        title: L(
          'Automatyczna naprawa wykrytych naruszeń',
          'Automatic remediation of detected violations',
          'Automatische Behebung festgestellter Verstöße',
          'Corrección automática de las infracciones detectadas',
          'Remédiation automatique des violations détectées',
          'Автоматичне виправлення виявлених порушень',
        ),
        purpose: L(
          'Przywróć wymóg require_approval dla narzędzi wysokiego ryzyka.',
          'Restore the require_approval requirement on high-risk tools.',
          'Die require_approval-Anforderung für Tools mit hohem Risiko wiederherstellen.',
          'Restaura el requisito require_approval en las herramientas de alto riesgo.',
          'Rétablir l’exigence require_approval sur les outils à haut risque.',
          'Відновити вимогу require_approval для інструментів високого ризику.',
        ),
      },
      {
        title: L(
          'Pieczętowanie dowodów audytu w skarbcu wiedzy',
          'Sealing the audit evidence in the knowledge vault',
          'Versiegeln der Auditnachweise im Wissensspeicher',
          'Sellado de la evidencia de auditoría en la bóveda de conocimiento',
          'Scellement des preuves d’audit dans le coffre de connaissances',
          'Запечатування доказів аудиту у сховищі знань',
        ),
        purpose: L(
          'Niezmienny zapis wyniku audytu w łańcuchu skrótów SHA-256.',
          'Immutable audit result write in the SHA-256 digest chain.',
          'Unveränderliche Speicherung des Auditergebnisses in der SHA-256-Digest-Kette.',
          'Escritura inmutable del resultado de auditoría en la cadena de resúmenes SHA-256.',
          'Écriture immuable du résultat d’audit dans la chaîne de condensats SHA-256.',
          'Незмінний запис результату аудиту в ланцюжку дайджестів SHA-256.',
        ),
      },
    ],
  },
}

export const PRODUCT_UNIVERSAL_SKILLS: Record<string, ProductUniversalSkillTranslation> = {
  'multi-agent-orchestration': {
    name: L(
      'Orkiestracja wieloagentowa i protokół Blackboard',
      'Multi-agent orchestration and Blackboard protocol',
      'Multi-Agent-Orchestrierung und Blackboard-Protokoll',
      'Orquestación multiagente y protocolo Blackboard',
      'Orchestration multi-agent et protocole Blackboard',
      'Багатоагентна оркестрація та протокол Blackboard',
    ),
    description: L(
      'Podstawowa umiejętność koordynacji zespołu: obsługa wspólnej tablicy Blackboard, blokad semantycznych i kapsuł handoff SHA-256.',
      'Core team coordination skill: operating the shared Blackboard, semantic locks and SHA-256 handoff capsules.',
      'Kernfähigkeit für die Teamkoordination: gemeinsames Blackboard, semantische Sperren und SHA-256-Handoff-Kapseln bedienen.',
      'Habilidad básica de coordinación de equipo: operar el Blackboard compartido, los bloqueos semánticos y las cápsulas de handoff SHA-256.',
      'Compétence centrale de coordination d’équipe : utiliser le Blackboard partagé, les verrous sémantiques et les capsules de handoff SHA-256.',
      'Базова навичка координації команди: робота зі спільною дошкою Blackboard, семантичними блокуваннями та handoff-капсулами SHA-256.',
    ),
    initialChangelog: L(
      'Inicjalna rejestracja globalna w MCP Universal Registry',
      'Initial global registration in the MCP Universal Registry',
      'Erste globale Registrierung im MCP Universal Registry',
      'Registro global inicial en MCP Universal Registry',
      'Enregistrement global initial dans MCP Universal Registry',
      'Початкова глобальна реєстрація в MCP Universal Registry',
    ),
  },
  'mcp-tool-verification': {
    name: L(
      'Weryfikacja kontraktów narzędzi MCP i dowodów wykonania',
      'MCP tool contract and execution evidence verification',
      'Prüfung von MCP-Tool-Verträgen und Ausführungsnachweisen',
      'Verificación de contratos de herramientas MCP y evidencia de ejecución',
      'Vérification des contrats d’outils MCP et des preuves d’exécution',
      'Перевірка контрактів інструментів MCP і доказів виконання',
    ),
    description: L(
      'Bazowa umiejętność do deterministycznej weryfikacji schematów Zod, kodów odpowiedzi REST i dowodów wykonania narzędzi MCP.',
      'Base skill for deterministic verification of Zod schemas, REST response codes and MCP tool execution evidence.',
      'Basis-Fähigkeit zur deterministischen Prüfung von Zod-Schemas, REST-Antwortcodes und Ausführungsnachweisen von MCP-Tools.',
      'Habilidad base para la verificación determinista de esquemas Zod, códigos de respuesta REST y evidencia de ejecución de herramientas MCP.',
      'Compétence de base pour la vérification déterministe des schémas Zod, des codes de réponse REST et des preuves d’exécution des outils MCP.',
      'Базова навичка для детермінованої перевірки схем Zod, кодів відповідей REST і доказів виконання інструментів MCP.',
    ),
    initialChangelog: L(
      'Inicjalna rejestracja globalna w MCP Universal Registry',
      'Initial global registration in the MCP Universal Registry',
      'Erste globale Registrierung im MCP Universal Registry',
      'Registro global inicial en MCP Universal Registry',
      'Enregistrement global initial dans MCP Universal Registry',
      'Початкова глобальна реєстрація в MCP Universal Registry',
    ),
  },
  'security-policy-hardening': {
    name: L(
      'Audyt bezpieczeństwa i egzekwowanie reguł Policy Gate',
      'Security audit and Policy Gate rule enforcement',
      'Sicherheitsaudit und Durchsetzung der Policy-Gate-Regeln',
      'Auditoría de seguridad y aplicación de las reglas de Policy Gate',
      'Audit de sécurité et application des règles Policy Gate',
      'Аудит безпеки та застосування правил Policy Gate',
    ),
    description: L(
      'Zaawansowana umiejętność do audytu granic bezpieczeństwa, skanowania iniekcji promptów i weryfikacji reguł PolicyStore. Wymaga mcp-tool-verification.',
      'Advanced skill for security boundary audits, prompt injection scanning and PolicyStore rule verification. Requires mcp-tool-verification.',
      'Fortgeschrittene Fähigkeit für Audits von Sicherheitsgrenzen, Prompt-Injection-Scans und die Prüfung von PolicyStore-Regeln. Erfordert mcp-tool-verification.',
      'Habilidad avanzada para auditar límites de seguridad, escanear inyecciones de prompts y verificar reglas de PolicyStore. Requiere mcp-tool-verification.',
      'Compétence avancée pour auditer les frontières de sécurité, analyser les injections de prompts et vérifier les règles PolicyStore. Nécessite mcp-tool-verification.',
      'Просунута навичка для аудиту меж безпеки, сканування ін’єкцій промптів і перевірки правил PolicyStore. Потрібна mcp-tool-verification.',
    ),
    initialChangelog: L(
      'Inicjalna rejestracja globalna w MCP Universal Registry',
      'Initial global registration in the MCP Universal Registry',
      'Erste globale Registrierung im MCP Universal Registry',
      'Registro global inicial en MCP Universal Registry',
      'Enregistrement global initial dans MCP Universal Registry',
      'Початкова глобальна реєстрація в MCP Universal Registry',
    ),
  },
  'typescript-strict-refactor': {
    name: L(
      'Bezpieczny refaktoring TypeScript z analizą blast radius',
      'Safe TypeScript refactoring with blast-radius analysis',
      'Sicheres TypeScript-Refactoring mit Blast-Radius-Analyse',
      'Refactorización segura de TypeScript con análisis de radio de impacto',
      'Refactoring TypeScript sûr avec analyse du rayon d’impact',
      'Безпечний рефакторинг TypeScript з аналізом blast radius',
    ),
    description: L(
      'Umiejętność inżynierska łącząca szkielet symboli AST, analizę blast radius i atomowe transakcje plików.',
      'Engineering skill that combines the AST symbol skeleton, blast radius analysis and atomic file transactions.',
      'Engineering-Fähigkeit, die AST-Symbolgerüst, Blast-Radius-Analyse und atomare Dateitransaktionen kombiniert.',
      'Habilidad de ingeniería que combina el esqueleto de símbolos AST, el análisis de radio de impacto y transacciones de archivos atómicas.',
      'Compétence d’ingénierie qui combine le squelette de symboles AST, l’analyse du rayon d’impact et les transactions de fichiers atomiques.',
      'Інженерна навичка, що поєднує скелет символів AST, аналіз blast radius і атомарні транзакції файлів.',
    ),
    initialChangelog: L(
      'Inicjalna rejestracja globalna w MCP Universal Registry',
      'Initial global registration in the MCP Universal Registry',
      'Erste globale Registrierung im MCP Universal Registry',
      'Registro global inicial en MCP Universal Registry',
      'Enregistrement global initial dans MCP Universal Registry',
      'Початкова глобальна реєстрація в MCP Universal Registry',
    ),
  },
}

export const PRODUCT_HANDOFF_CAPSULES: Record<string, ProductHandoffTranslation> = {
  caps_initial_arch_to_builder: {
    taskTitle: L(
      'Przekazanie kontraktu REST i schematów do Coordination Hub',
      'Hand off the REST contract and schemas to the Coordination Hub',
      'REST-Vertrag und Schemas an den Coordination Hub übergeben',
      'Entrega el contrato REST y los esquemas al Coordination Hub',
      'Transmettre le contrat REST et les schémas au Coordination Hub',
      'Передати REST-контракт і схеми до Coordination Hub',
    ),
    fromAgentRole: L(
      'Główny Architekt Systemu & Koordynator Wieloagentowy',
      'Lead System Architect & Multi-Agent Coordinator',
      'Leitender Systemarchitekt & Multi-Agent-Koordinator',
      'Arquitecto principal de sistemas y coordinador multiagente',
      'Architecte système principal et coordinateur multi-agent',
      'Головний системний архітектор і багатоагентний координатор',
    ),
    toAgentRole: L(
      'Agent Wdrożeniowy Full-Stack & UI',
      'Full-Stack & UI Implementation Agent',
      'Full-Stack- und UI-Umsetzungsagent',
      'Agente de implementación Full-Stack y UI',
      'Agent d’implémentation Full-Stack et UI',
      'Агент реалізації Full-Stack та UI',
    ),
    executiveSummary: L(
      'Warstwa store i narzędzi MCP została zweryfikowana. Przekazano wyłączne prawo edycji komponentu UI oraz listę wymaganych asercji E2E bez ponownego czytania historii rozmowy.',
      'The store and MCP tool layer was verified. Handed over the exclusive right to edit the UI component and the list of required E2E assertions without re-reading the conversation history.',
      'Die Store- und MCP-Tool-Schicht wurde geprüft. Das ausschließliche Recht zur Bearbeitung der UI-Komponente und die Liste der erforderlichen E2E-Assertions wurden übergeben, ohne den Gesprächsverlauf erneut zu lesen.',
      'Se verificó la capa de store y herramientas MCP. Se entregó el derecho exclusivo a editar el componente UI y la lista de aserciones E2E requeridas sin releer el historial de la conversación.',
      'La couche store et outils MCP a été vérifiée. Le droit exclusif de modifier le composant UI et la liste des assertions E2E requises ont été transmis sans relire l’historique de la conversation.',
      'Рівень store та інструментів MCP перевірено. Передано виключне право редагувати UI-компонент і список обов’язкових E2E-перевірок без повторного читання історії розмови.',
    ),
    completedDeliverables: [
      L(
        'Zdefiniowano interfejsy BlackboardSlot, SemanticIntentLock i ConsensusProposal',
        'Defined the BlackboardSlot, SemanticIntentLock and ConsensusProposal interfaces',
        'Interfaces BlackboardSlot, SemanticIntentLock und ConsensusProposal definiert',
        'Definidas las interfaces BlackboardSlot, SemanticIntentLock y ConsensusProposal',
        'Interfaces BlackboardSlot, SemanticIntentLock et ConsensusProposal définies',
        'Визначено інтерфейси BlackboardSlot, SemanticIntentLock і ConsensusProposal',
      ),
      L(
        'Zarejestrowano narzędzia MCP w grupie optimization_journal',
        'Registered MCP tools in the optimization_journal group',
        'MCP-Tools in der Gruppe optimization_journal registriert',
        'Herramientas MCP registradas en el grupo optimization_journal',
        'Outils MCP enregistrés dans le groupe optimization_journal',
        'Інструменти MCP зареєстровано в групі optimization_journal',
      ),
    ],
    nextStepChecklist: [
      L(
        'Zbuduj widok operacyjny w src/views/AgentCoordinationHubView.tsx',
        'Build the operator view in src/views/AgentCoordinationHubView.tsx',
        'Operatoransicht in src/views/AgentCoordinationHubView.tsx erstellen',
        'Construye la vista operativa en src/views/AgentCoordinationHubView.tsx',
        'Construire la vue opérateur dans src/views/AgentCoordinationHubView.tsx',
        'Побудувати операторське подання в src/views/AgentCoordinationHubView.tsx',
      ),
      L(
        'Zweryfikuj, że tsc --noEmit i vite build nie zgłaszają błędów',
        'Verify that tsc --noEmit and vite build report no errors',
        'Prüfen, dass tsc --noEmit und vite build keine Fehler melden',
        'Verifica que tsc --noEmit y vite build no informen de errores',
        'Vérifier que tsc --noEmit et vite build ne signalent aucune erreur',
        'Перевірити, що tsc --noEmit і vite build не повідомляють про помилки',
      ),
    ],
  },
}

export const PRODUCT_GROUNDERS: Record<string, { title: LocalizedText }> = {
  mmg_seed_code_clipboard: {
    title: L(
      'Kontrakt blokady zapisu Write-Path Lease (ze schowka)',
      'Write-Path Lease write-lock contract (from clipboard)',
      'Write-Path-Lease-Schreibsperrvertrag (aus der Zwischenablage)',
      'Contrato de bloqueo de escritura Write-Path Lease (desde el portapapeles)',
      'Contrat de verrouillage d’écriture Write-Path Lease (depuis le presse-papiers)',
      'Контракт блокування запису Write-Path Lease (зі буфера обміну)',
    ),
  },
}

export const PRODUCT_BUNDLE_IDS: Record<string, string> = {
  bnd_fullstack_coordinator: 'multi-agent-coordinator-pack',
  bnd_security_compliance_auditor: 'security-auditor-fortress-pack',
  bnd_rapid_builder_ide: 'rapid-code-builder-cursor-pack',
  bnd_deep_context_researcher: 'deep-context-rag-researcher-pack',
}

export const PRODUCT_PLAYBOOK_IDS: Record<string, string> = {
  pb_contract_first_delivery: 'contract-first-multi-agent-delivery',
  pb_security_compliance_sweep: 'continuous-security-compliance-and-vault-seal',
}

export const PRODUCT_UNIVERSAL_SKILL_IDS: Record<string, string> = {
  ureg_multi_agent_orchestration: 'multi-agent-orchestration',
  ureg_mcp_tool_verification: 'mcp-tool-verification',
  ureg_security_policy_hardening: 'security-policy-hardening',
  ureg_typescript_strict_refactor: 'typescript-strict-refactor',
}

const STATUS_TEXT_FULL = L('pełne', 'full', 'vollständig', 'completo', 'complet', 'повне')
const STATUS_TEXT_PARTIAL = L('częściowe', 'partial', 'teilweise', 'parcial', 'partiel', 'часткове')
const STATUS_TEXT_NONE = L('brak', 'none', 'keine', 'ninguno', 'aucun', 'немає')

export const PRODUCT_STATUS_LABELS: Record<string, LocalizedText> = {
  pełne: STATUS_TEXT_FULL,
  częściowe: STATUS_TEXT_PARTIAL,
  brak: STATUS_TEXT_NONE,
}

/** Localized labels for the capability status codes (`full`, `partial`, `none`). */
export const CAPABILITY_STATUS_LABELS: Record<'full' | 'partial' | 'none', LocalizedText> = {
  full: STATUS_TEXT_FULL,
  partial: STATUS_TEXT_PARTIAL,
  none: STATUS_TEXT_NONE,
}

export function pickProductText(text: LocalizedText, lang: ProductLang): string {
  return text[lang] ?? text.en
}

export function resolveProductKey(
  value: unknown,
  table: Record<string, unknown>,
  aliases: Record<string, string> = {},
): string | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  const slug = typeof entry.slug === 'string' ? entry.slug : ''
  const id = typeof entry.id === 'string' ? entry.id : ''
  if (slug && slug in table) return slug
  if (slug && slug in aliases && aliases[slug]! in table) return aliases[slug]!
  if (id && id in table) return id
  if (id && id in aliases && aliases[id]! in table) return aliases[id]!
  return null
}

// i18n-data-end
