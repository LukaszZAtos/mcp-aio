/*
  La versión española del catálogo inglés. Misma forma, comprobada con `Copy`
  y cargada solo cuando se elige español.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import type { Copy } from './en'
import { shellEs } from './shell/es'
/* Nav copy lives in ./shell/es.ts so the first load stays small; its entries keep the same shape, e.g. { id: 'start', label: ... }. */

const fmt = (value: number, digits = 0) => {
  const fixed = Math.abs(value).toFixed(digits)
  const [whole, fraction] = fixed.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const body = fraction ? `${grouped},${fraction}` : grouped
  return value < 0 ? `-${body}` : body
}
const pct = (value: number, digits = 1) => `${fmt(value, digits)} %`
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = '15 dic 2026'
export const es: Copy = {
  ...shellEs,
  cost: {
    heading: {
      eyebrow: 'Por qué compensa',
      title: 'La mayor parte del tiempo del agente se pierde en cuatro costes',
      sub: 'Tiempo, dinero, contexto y riesgo: cada uno medido, ninguno afirmado.',
    },
    cards: [
      {
        kicker: 'Tiempo',
        title: 'Conocimiento que nunca empieza de cero',
        body: 'La memoria, las habilidades, los objetivos, el plan compartido y los traspasos viven en una carpeta. Una sesión nueva lee el informe y continúa donde se detuvo la anterior, en lugar de redescubrir el proyecto.',
        points: [
          'Un informe abre una sesión con raíces, plan, nombres de secretos, los traspasos más recientes y las memorias que coinciden con el objetivo.',
          'Las habilidades son procedimientos guardados una vez, con versiones, diferencias y reversión: el siguiente agente lee los pasos en lugar de deducirlos.',
          'Dos agentes en la misma carpeta comparten el mismo conocimiento, con atribución por escritura y concesiones de rutas en lugar de colisiones.',
          'Un traspaso con hecho, siguiente y bloqueos es la continuación más barata que existe.',
        ],
      },
      {
        kicker: 'Dinero',
        title: 'Menos gasto en modelos por tarea terminada',
        body: `Cada llamada se traza con su tamaño y su coste estimado, una herramienta de presupuesto prevé los próximos 14 días y ${FACTS.profiles} perfiles de cliente exponen solo los grupos que una sesión necesita. Las herramientas de asistencia realizan cinco tareas sin clave y sin red.`,
        points: [
          `El perfil de gateway mantiene ${fmt(MEASURED.manifest.gateway.tools)} herramientas en contexto: ${fmt(MEASURED.manifest.gateway.tokens)} tokens frente a ${fmt(MEASURED.manifest.full.tokens)} del perfil completo, ${pct(gatewaySavedPct)} menos tokens de esquema por turno.`,
          'Catálogos recortados por perfil, de gateway a completo: una sesión de programación nunca paga por grupos que no puede llamar.',
          'Cinco herramientas locales de asistencia —resumen, revisión de diferencias, mensaje de commit, explicación de errores y registro de cambios— no envían nada y no cuestan nada.',
          'Un proceso en su máquina sustituye un puesto de pago para memoria, alojamiento, vistas previas y una página de estado.',
        ],
      },
      {
        kicker: 'Recursos',
        title: 'El presupuesto de contexto más estricto que puede aplicar',
        body: 'La ventana de contexto es lo más escaso que gasta un agente, y cada resultado se paga otra vez en cada turno posterior. Las herramientas limitan cada salida, el registro de trazas anota el coste y las herramientas de presupuesto convierten el gasto en una previsión.',
        points: [
          'Cada resultado de herramienta está limitado, se conservan el principio y el final, para que un registro desbocado no pueda llenar una ventana.',
          'usage_report y trace_analyze nombran las llamadas más pesadas, las llamadas repetidas y los tokens que desperdiciaron.',
          'Los registros de procesos son un anillo con cursor de desplazamiento, así que una segunda lectura añade en lugar de repetir.',
          'El trabajo en segundo plano está limitado: procesos, caracteres de registro y registros terminados tienen todos un límite.',
        ],
      },
      {
        kicker: 'Riesgo',
        title: 'Menos claves, menos copias, menos accidentes',
        body: 'Las claves permanecen cifradas y nunca llegan al modelo. Los archivos se quedan dentro del espacio de trabajo. Las escrituras son atómicas. Una única salida filtrada redacta los valores guardados en resultados, prompts, trazas, registros y respuestas de la API por igual.',
        points: [
          'AES-256-GCM en reposo; secret_list responde solo con nombres y longitudes.',
          '{{secret:name}} se sustituye dentro del proceso, así que una clave de API nunca está en un prompt.',
          'Las rutas se resuelven dentro de su raíz: se rechazan rutas absolutas, escapes .. y enlaces simbólicos.',
          'Las reglas de política y la puerta de consentimiento ponen una decisión humana delante de una llamada arriesgada.',
        ],
      },
    ],
    stats: [
      { value: `${FACTS.groups}`, label: 'grupos que puede ocultar', note: 'Un perfil expone solo los grupos que una sesión necesita.' },
      { value: `${FACTS.profiles}`, label: 'perfiles de cliente', note: 'gateway, mínimo, programación, orquestador, investigación, operaciones y completo.' },
      { value: pct(gatewaySavedPct), label: 'menos esquema por turno', note: 'El perfil de gateway mantiene el conjunto de herramientas gateway en contexto en lugar del catálogo.' },
    ],
    filter: {
      title: 'Recorte el catálogo antes del primer turno',
      body: 'Las definiciones de herramientas se pagan en cada conexión, antes de que el modelo lea la tarea. Un perfil elige los grupos que un cliente necesita: Cursor y Claude Code pueden usar el perfil de programación, un agente de investigación el perfil de investigación, y el perfil de gateway sitúa cuatro metaherramientas (tool_search, tool_describe, tool_dispatch, code_mode_exec) más submit_feedback delante del resto.',
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'Una sesión de programación paga por grupos de programación, no por todo el catálogo.',
    },
    advice: {
      title: 'Lo que las herramientas de presupuesto dicen al agente',
      items: [
        'budget_status muestra el gasto frente al límite, y budget_forecast proyecta los próximos 14 días a partir del historial y de las tareas planificadas.',
        'usage_report nombra las llamadas más pesadas, las llamadas repetidas y los tokens que desperdiciaron.',
        'trace_analyze convierte la latencia, los fallos y el gasto de tokens en una tabla por herramienta.',
        'route_report muestra qué modelo atendió cada tarea y cuánto habría costado la ruta más barata.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Gateway', blurb: `${fmt(MEASURED.manifest.gateway.tools)} herramientas de gateway en contexto, todo el catálogo detrás de tool_search.` },
    minimal: { label: 'Mínimo', blurb: 'Memoria, habilidades, entorno y fuentes. El esquema más pequeño que merece la pena.' },
    coding: { label: 'Programación', blurb: `Archivos, git, pruebas, sandbox, memoria, habilidades y artefactos: ${fmt(MEASURED.manifest.coding.tools)} herramientas.` },
    orchestrator: { label: 'Orquestador', blurb: 'Concesiones de rutas, contratos, objetivos y traspasos para varios agentes en una carpeta.' },
    research: { label: 'Investigación', blurb: 'RAG, grafo de conocimiento, web, HTTP, prompts y fuentes, en solo lectura.' },
    ops: { label: 'Operaciones', blurb: 'Trazas, presupuesto, flujos de trabajo, automatizaciones, SQLite y el puente MCP.' },
    full: { label: 'Completo', blurb: 'Todos los grupos del registro, sin ningún filtro.' },
  },
  catalogue: {
    head: {
      eyebrow: 'El catálogo',
      title: `${FACTS.tools} herramientas en ${FACTS.groups} grupos`,
      sub: 'Cada grupo, cada recuento, cada perfil de cliente y lo que paga cada uno antes de la tarea.',
      note: `El registro enumera ${entries} entradas porque tres herramientas están en dos grupos; ${FACTS.tools} es el número de herramientas distintas.`,
    },
    compare: {
      title: 'El mismo servidor en siete tamaños',
      sub: 'Cada perfil de cliente decide cuánto del catálogo paga una sesión antes de leer la tarea.',
      note: `Medido a partir de una respuesta tools/list en vivo de ${MEASURED.ref}, ${date}, con el tokenizador del servidor gpt-tokenizer r50k_base (BPE ligero y diferido), el mismo que usa la traza. Los ${FACTS.profiles} perfiles se envían con el servidor; un perfil filtra el catálogo, no inicia un segundo servidor. Gateway, programación, orquestador, operaciones y completo pueden escribir; mínimo e investigación se abren en solo lectura.`,
      chartTitle: 'Peso de tools/list por perfil, en tokens estimados',
      logNote: 'escala logarítmica · una respuesta tools/list · origen ·',
      tableCaption: `Herramientas, grupos y tokens estimados de tools/list por turno para los siete perfiles de cliente, medidos el ${date}.`,
      columns: { profile: 'Perfil', tools: 'Herramientas', groups: 'Grupos', tokens: 'Tokens', saved: 'Ahorro' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Buscar en los grupos de herramientas',
    searchPlaceholder: `Buscar en ${FACTS.groups} grupos`,
    profileFilterAria: 'Filtrar por perfil de cliente',
    all: 'Todos',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${shown} de ${groups} grupos · ${count} entradas de grupo${meta ? ` · perfil ${meta.label.toLowerCase()}, ${meta.access === 'read' ? 'solo lectura' : 'escritura'}` : ''}`,
    showAll: (groups: number) => `Mostrar los ${groups}`,
    noMatch: (query: string) => `Ningún grupo coincide con «${query}». Pruebe con memoria, git, alojamiento o auditoría.`,
    selection: {
      heading: 'Elegir la herramienta correcta',
      intro: `tool_search sobre ${MEASURED.selection.queries} comandos realistas (30 en polaco, 30 en inglés), medido en el perfil de gateway.`,
      chartTitle: `Calidad de selección de herramientas en ${MEASURED.selection.queries} consultas`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: `${fmt(MEASURED.selection.top1, 1)} %`, tone: 'brand' as const },
        { label: 'top-3', value: MEASURED.selection.top3, display: `${fmt(MEASURED.selection.top3, 1)} %`, tone: 'proof' as const },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: fmt(MEASURED.selection.mrr, 3), tone: 'amber' as const },
      ],
      note: 'El MRR es el rango recíproco medio en una escala de 0 a 1; su barra comparte el eje de 0 a 100. fuente ·',
      tableCaption: `Precisión de tool_search en ${MEASURED.selection.queries} consultas, informe R2, medido el ${date}.`,
      columns: { measure: 'Medida', result: 'Resultado' },
      rows: [
        { label: 'precisión top-1', value: `${pct(MEASURED.selection.top1)} (${fmt(MEASURED.selection.hitsTop1)} de ${fmt(MEASURED.selection.queries)})` },
        { label: 'precisión top-3', value: `${pct(MEASURED.selection.top3)} (${fmt(MEASURED.selection.hitsTop3)} de ${fmt(MEASURED.selection.queries)})` },
        { label: 'MRR', value: `${fmt(MEASURED.selection.mrr, 3)} (${fmt(MEASURED.selection.rawMrr, 4)} bruto)` },
        { label: 'consultas sin resultado', value: String(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Dos límites que se cumplen',
      charsLabel: 'caracteres por resultado',
      charsNote: `Unos ${fmt(MEASURED.resultCap.tokens)} tokens, ${pct(Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100), 0)} de una ventana de 200k. Se conservan el principio y el final.`,
      groupsLabel: 'grupos en el perfil de programación',
      groupsNote: 'Cada herramienta que una sesión de programación busca, y nada que no pueda llamar.',
    },
    reference: {
      linkLabel: 'La referencia del catálogo',
      suffix: 'describe cada herramienta, argumento y resultado.',
    },
    results: {
      eyebrow: 'Resultados y errores · 0.1.64',
      title: 'Resultados compactos, errores más claros',
      sub: `Las ${fmt(RESULTS.tools)} herramientas de lectura y listado más usadas devuelven por defecto filas compactas de decisión. Los tokens de resultado caen un ${pct(RESULTS.reductionPct)}, de ${fmt(RESULTS.fullTokens)} a ${fmt(RESULTS.compactTokens)}, y detail: "full" sigue devolviendo la carga completa.`,
      statValue: pct(RESULTS.reductionPct),
      statLabel: 'menos tokens de resultado',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} tokens en ${fmt(RESULTS.tools)} herramientas de lectura y listado.`,
      points: [
        {
          title: 'Filas compactas por defecto, completas a petición',
          body: 'Once herramientas de lectura y listado conservan identificadores estables más nombre/título y estado en cada fila; detail: "full" devuelve la carga completa anterior.',
        },
        {
          title: 'Los errores llevan una pista',
          body: 'Cada error conserva su código y añade una pista con el paso de reparación; la validación del esquema nombra el campo, el tipo y los valores permitidos.',
        },
        {
          title: 'La elicitación pide un parámetro que falta',
          body: 'Un cliente con la capacidad de elicitación que omite un parámetro de lectura obligatorio recibe un formulario input_required (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name); otros clientes conservan el error INVALID_ARGUMENTS con una pista.',
        },
        {
          title: 'Paginación por cursor',
          body: 'Las herramientas de listado aceptan cursor y limit y devuelven un nextCursor de nivel superior (null en la última página) más un objeto de paginación compartido; legacy offset y limit siguen funcionando.',
        },
      ],
      chartTitle: `Tokens de resultado en ${fmt(RESULTS.tools)} herramientas de lectura y listado: carga completa frente a valor compacto por defecto`,
      chartNote: `tokens estimados, ceil(chars / 4) · origen · console/docs/proof-agent-ux/results.md · results.json · ${date}`,
      bars: [
        { label: 'Completa', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' as const },
        { label: 'Compacta', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' as const },
      ],
      tableCaption: `Tokens de resultado de las ${fmt(RESULTS.tools)} herramientas de lectura y listado medidas, carga completa frente a valor compacto por defecto, medidos el ${date}.`,
      rows: [
        { label: 'Herramientas de lectura y listado medidas', value: String(RESULTS.tools) },
        { label: 'Tokens de la carga completa', value: fmt(RESULTS.fullTokens) },
        { label: 'Tokens del valor compacto por defecto', value: fmt(RESULTS.compactTokens) },
        { label: 'Tokens ahorrados', value: `${pct(RESULTS.reductionPct)} (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'origen ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Herramientas por grupo',
      intro: `Los ${FACTS.groups} grupos del registro, de mayor a menor. Tres herramientas están en dos grupos, así que las barras suman ${entries} entradas para ${FACTS.tools} herramientas distintas.`,
      chartTitle: `Número de herramientas en cada uno de los ${FACTS.groups} grupos`,
    },
    groups: [
      { id: 'environment', name: 'Entorno' },
      { id: 'memory', name: 'Memoria' },
      { id: 'skills', name: 'Habilidades' },
      { id: 'evolution', name: 'Evolución' },
      { id: 'graph', name: 'Grafo' },
      { id: 'governance', name: 'Gobernanza' },
      { id: 'audit', name: 'Auditoría' },
      { id: 'product', name: 'Producto' },
      { id: 'sources', name: 'Fuentes' },
      { id: 'tasks', name: 'Tareas' },
      { id: 'agent_self', name: 'Agente propio' },
      { id: 'agents', name: 'Agentes' },
      { id: 'secrets', name: 'Secretos' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Web' },
      { id: 'files', name: 'Archivos' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Despliegue' },
      { id: 'test', name: 'Pruebas' },
      { id: 'outcomes', name: 'Resultados' },
      { id: 'reflections', name: 'Reflexiones' },
      { id: 'promotion', name: 'Promoción' },
      { id: 'trajectory', name: 'Trayectoria' },
      { id: 'evaluation', name: 'Evaluación' },
      { id: 'routing', name: 'Enrutamiento' },
      { id: 'budget', name: 'Presupuesto' },
      { id: 'optimization_advice', name: 'Asesoramiento de optimización' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'Puente MCP' },
      { id: 'inference', name: 'Inferencia' },
      { id: 'automations', name: 'Automatizaciones' },
      { id: 'sandbox', name: 'Sandbox' },
      { id: 'traces', name: 'Trazas' },
      { id: 'handovers', name: 'Traspasos' },
      { id: 'tokens', name: 'Tokens' },
      { id: 'apps', name: 'Aplicaciones' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Navegador' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Flujos de trabajo' },
      { id: 'prompts', name: 'Prompts' },
      { id: 'processes', name: 'Procesos' },
      { id: 'orchestrator', name: 'Orquestador' },
      { id: 'dojo_scheduler', name: 'Planificador de Dojo' },
      { id: 'gateway', name: 'Gateway' },
      { id: 'goals', name: 'Objetivos' },
      { id: 'optimization_journal', name: 'Diario de optimización' },
      { id: 'mcp_apps', name: 'MCP Apps' },
      { id: 'artifacts', name: 'Artefactos' },
      { id: 'discovery', name: 'Descubrimiento' },
      { id: 'feedback', name: 'Comentarios' },
      { id: 'instincts', name: 'Instintos de proyecto' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Siete perfiles de cliente, un servidor',
      desc: `Gateway, mínimo, programación, orquestador, investigación, operaciones y completo son nombres de perfil en una conexión. Cada perfil elige los grupos que una sesión puede llamar. Los siete terminan en el mismo servidor, que responde con ${FACTS.tools} herramientas en ${FACTS.groups} grupos.`,
      server: 'Un servidor',
      tools: `${FACTS.tools} herramientas`,
      groups: `${FACTS.groups} grupos`,
      folder: 'una carpeta',
      caption: `Nombres de perfil y acceso de \`src/profile-data.ts\`; los recuentos de \`src/facts.ts\`, comprobados contra el registro en ${FACTS.version}. Un perfil filtra el catálogo; nunca inicia un segundo servidor.`,
    },
  },
  inside: {
    heading: {
      eyebrow: 'Dentro de la consola',
      title: 'Ocho temas, seis idiomas, un juego de tokens',
      sub: 'Ninguna vista de la consola nombra un color ni una palabra; ambos vienen de un almacén.',
    },
    themes: {
      title: 'Un tema es un conjunto de colores, no una capa de pintura',
      sub: 'Ocho paletas, cuatro pares de contraste y la suite 81 fallando por debajo del mínimo.',
      foldTitle: 'Tabla de temas · 8 filas',
      required: 'texto sobre fondo 4,5:1 · texto atenuado sobre superficie 4,5:1 · acento sobre fondo 4,5:1 · acento sobre superficie 3:1',
      columns: { theme: 'Tema', accent: 'Acento', contrast: 'Contraste' },
      defaultLabel: 'predeterminado',
      looks: {
        phosphor: 'Terminal retro: cristal negro, fósforo naranja, líneas de barrido',
        paper: 'Claro y minimalista: tarjetas blancas, texto tinta',
        graphite: 'Gris oscuro con un acento azul frío',
        sand: 'Beige y marrón cálidos, fáciles con luz de día',
        nord: 'Azul grisáceo frío al estilo del norte',
        contrast: 'Blanco y negro con señales vivas, para vista débil',
        solarized: 'Solarized Light: papel crema, tinta verde azulada',
        pastel: 'Rosa y violeta suaves, contraste atenuado',
      },
      note: 'La suite 82 recorre después cada línea bajo console/src y falla ante una variante dark:, un tono de paleta, una clase de color arbitraria o un color de gráfico fijo. Existe una excepción: las muestras de vista previa que deben mostrar otro tema antes de elegirlo.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Polaco por defecto, seis idiomas en la consola',
      subInline: 'Un catálogo por idioma, 7.950 claves, cambio sin recargar.',
      stats: [
        { value: '7.950', label: 'claves en cada catálogo', note: 'pl.ts es la lista de claves; en.ts, de.ts, es.ts, uk.ts y fr.ts llevan cada uno las mismas 7.950 claves.' },
        { value: '6', label: 'idiomas activos', note: 'pl, en, de, es, uk y fr están conectados en console/src/lib/i18n.ts.' },
        { value: '53', label: 'rutas de la consola', note: 'La consola tiene hoy 53 rutas y 52 vistas; la auditoría del 18 de diciembre de 2026 cubrió 50 de ellas a 375/768/1024/1440 px en seis idiomas con 0 desbordamientos, 0 texto polaco en inglés y 0 hallazgos de diseño.' },
        { value: '14', label: 'letras polacas que quedan en el código', note: 'Un archivo, src/server/trace-prompt-optimizer.ts. El registro pendiente permite que baje, nunca que suba.' },
      ],
      keysHeading: 'Claves en cada catálogo activo',
      keysChartTitle: 'Claves de traducción en cada catálogo activo',
      keysFoldTitle: 'Tabla de claves · 9 filas',
      keysTableCaption: 'Claves por catálogo activo y las rutas que las leen',
      keysTableHeaders: { measure: 'Medida', value: 'Valor' },
      keysIn: (id: string) => `claves en ${id}.ts`,
      consoleRoutes: 'rutas de la consola',
      consoleViews: 'vistas de la consola',
      polishLetters: 'letras polacas que quedan en el código',
      points: [
        { title: 'Sin recarga', body: 'Ajustes → Idioma, una fila de la barra lateral y la pantalla de inicio de sesión cambian el idioma. App lo fija antes de que se dibuje el árbol y vuelve a dibujar cada vista.' },
        { title: 'El texto del servidor también sigue', body: 'console/src/server/i18n-server.ts resuelve ?lang, luego Accept-Language y luego polaco, para pl, en, de, es, uk y fr. Los registros de demostración sembrados y el texto del servidor responden en ese idioma.' },
        { title: 'Plurales y fechas por Intl', body: 'plural() elige la forma con Intl.PluralRules, y formatNumber, formatDate y formatRelative usan pl-PL, en-GB, de-DE, es-ES, uk-UA o fr-FR, para que el pie de una tabla y el eje de un gráfico coincidan.' },
        { title: 'El francés se incorpora con la forma de cortesía', body: 'El francés («vous») llega como sexto catálogo en console/src/lib/locales/fr.ts, con el selector de idioma, ?lang=fr y la auditoría de 50 rutas del 18 de diciembre de 2026 en console/docs/proof-i18n/widths.md.' },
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
      eyebrow: 'Preguntas',
      title: 'Lo que se pregunta antes de la primera instalación',
      sub: 'Claves, coste, datos, hosts y límites, respondidos como los responde el repositorio.',
    },
    items: [
      {
        q: '¿Necesito una clave de API para empezar?',
        a: 'No. Instale el paquete, regístrelo en su host y todas las herramientas locales funcionan: archivos, memoria, habilidades, git, pruebas, SQLite y el sandbox. Las cinco herramientas de asistencia —resumen, revisión de diferencias, mensaje de commit, explicación de errores y registro de cambios— responden a partir del texto que usted les da, sin clave y sin red. Solo se necesita una clave para la inferencia y las funciones que llaman a un modelo.',
      },
      {
        q: '¿Está el paquete en npm?',
        a: 'Todavía no. Constrúyalo en el repositorio con npm pack e instale el archivo tar, como muestran los tres pasos de arriba. La copia instalada se ejecuta desde su propio node_modules, así que nunca vuelve a acceder al checkout.',
      },
      {
        q: '¿Qué hosts funcionan con él?',
        a: 'Funcionan los veinte hosts de console/docs/hosts, incluidos Claude Code, Cursor, VS Code y Kiro.',
      },
      {
        q: '¿Dónde viven mis datos?',
        a: 'En una carpeta, AGENT_ENV_HOME. El estado es JSON y SQLite, las habilidades son carpetas con un SKILL.md, los secretos son archivos cifrados con permisos 0600. Nada se esconde en una base de datos que usted no pueda leer: ls, diff, tar y rm funcionan sobre ella.',
      },
      {
        q: '¿Cuánto cuesta ejecutarlo?',
        a: 'La licencia es MIT, sin puesto, suscripción ni plan alojado. Usted paga por el modelo que ya usa, y las herramientas de presupuesto miden, limitan y prevén ese gasto antes de que le sorprenda. Las herramientas locales de asistencia no cuestan nada.',
      },
      {
        q: '¿Pueden dos agentes compartir una carpeta?',
        a: 'Sí. Ambos leen la misma memoria, habilidades, objetivos y traspasos, y cada escritura registra el agente y la sesión. Una concesión de ruta mantiene a dos agentes fuera de los mismos archivos, un contrato fija la interfaz antes de que ninguno escriba código y un traspaso pasa el trabajo con hecho, siguiente y bloqueos.',
      },
      {
        q: '¿Se necesita Docker o un navegador?',
        a: 'No. Docker solo se necesita para las herramientas de alojamiento app_*, un navegador de la familia Chromium solo para browser_* y un token de Cloudflare solo para Pages. Todo lo demás funciona solo con Node.',
      },
      {
        q: '¿Cómo se prueba?',
        a: `${FACTS.suites} suites de pruebas ejecutan el servidor y la consola contra una carpeta personal temporal, así que nunca se tocan datos reales. Trabajos separados usan Docker real y Chromium real. CI ejecuta las mismas suites en cada push a main.`,
      },
      {
        q: '¿Cómo mantengo pequeño el contexto?',
        a: `Elija un perfil de cliente: programación mantiene ${MEASURED.manifest.coding.tools} herramientas de ${MEASURED.manifest.coding.groups} grupos en contexto, gateway mantiene ${MEASURED.manifest.gateway.tools} herramientas en lugar de ${MEASURED.manifest.full.tools}. Cada resultado también está limitado, así que un registro largo no puede llenar la ventana.`,
      },
      {
        q: '¿Cuáles son los límites?',
        a: 'Dicho claramente en Proof: la sandbox está aislada por política, no por un hipervisor; la búsqueda RAG usa un índice léxico con tokenización sensible al código y mide una mediana de 67,38 ms en 393 archivos y 5.367 fragmentos sobre el conjunto congelado de 40 preguntas; el navegador lee una página por llamada; Pages se probó contra un sustituto local, no contra una cuenta real.',
      },
    ],
    noAnswerPrefix: '¿No encuentra respuesta aquí?',
    issueLabel: 'Abra una incidencia',
    noAnswerSuffix: 'y la respuesta se añade a esta lista.',
  },
  footer: {
    blurb: 'Un servidor MCP y una consola que dan a un agente de programación memoria, habilidades, archivos, un sandbox, objetivos, alojamiento y un rastro de auditoría, con una vista para la persona que lo observa.',
    columns: [
      {
        title: 'Producto',
        links: [
          { label: 'Por qué compensa', href: '/#savings' },
          { label: `Las ${FACTS.tools} herramientas`, href: '/#tools' },
          { label: 'Seguridad', href: '/#security' },
          { label: 'Consola', href: '/#console' },
          { label: 'Federación', href: '/#federation' },
          { label: 'Instalar', href: '/#install' },
          { label: 'Preguntas', href: '/#faq' },
        ],
      },
      {
        title: 'Interior',
        links: [
          { label: 'Control de agentes', href: '/#agents' },
          { label: 'Temas e idiomas', href: '/#inside' },
          { label: 'Pruebas', href: '/#proof' },
          { label: 'Versiones', href: '/#whats-new' },
        ],
      },
      {
        title: 'Documentación',
        links: [
          { label: 'README de la consola', href: TOOL_REF },
          { label: 'Arquitectura', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Registro de cambios', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Solución de problemas', href: TOOL_REF },
        ],
      },
      {
        title: 'Repositorio',
        links: [
          { label: 'mcp-aio en GitHub', href: REPO },
          { label: 'Incidencias', href: ISSUES },
          { label: 'Licencia MIT', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · Licencia MIT · El servidor, la consola y este sitio viven en el repositorio mcp-aio.',
    versionLine: (page: string, product: string) => `esta página describe la versión ${page} · producto: ${product}`,
  },
  catalogSearch: {
    eyebrow: 'Buscar en el catálogo',
    title: 'Encuentra una herramienta sin conectar un servidor',
    sub: 'El navegador lee el snapshot real del repositorio. Elige un grupo o escribe lo que necesitas; los nombres y las descripciones siguen en inglés porque así los sirve el servidor.',
    open: 'Abrir la búsqueda del catálogo',
    openHint: 'El índice de herramientas se carga solo al hacer clic.',
    loading: 'Cargando el índice de herramientas…',
  },
  notFound: {
    eyebrow: 'Error 404',
    title: 'Esa herramienta no existe',
    sub: 'La dirección no coincide con ninguna página. Puede que se haya movido o que el enlace tenga una errata.',
    primaryLabel: 'Volver al inicio',
    secondaryLabel: 'Leer la documentación',
    expectedLabel: 'esperado',
    pageToken: 'una página',
    gotLabel: 'obtenido',
    undefinedToken: 'undefined',
    lookingPrefix: '¿Busca algo en la página? ',
    separator: ', ',
    conjunction: ' y ',
    suffix: ' están a un clic.',
    links: [
      { href: '/#tools', label: 'el catálogo de herramientas' },
      { href: '/#install', label: 'los pasos de instalación' },
      { href: '/#faq', label: 'las preguntas' },
    ],
  },
}
