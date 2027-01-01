/*
  First-screen copy for ES. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import type { ShellCopy } from './en'
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'

const fmt = (value: number, digits = 0) => {
  const fixed = Math.abs(value).toFixed(digits)
  const [whole, fraction] = fixed.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const body = fraction ? `${grouped},${fraction}` : grouped
  return value < 0 ? `-${body}` : body
}

const pct = (value: number, digits = 1) => `${fmt(value, digits)} %`

const usd = (value: number) => `${fmt(value, 2)} US$`


export const shellEs: ShellCopy = {
  meta: {
    title: 'MCP-AIO: el entorno de trabajo más completo para un agente MCP',
    description: `Un servidor MCP con ${FACTS.tools} herramientas en ${FACTS.groups} grupos, 53 rutas de la consola, 52 vistas y 9.246 claves de traducción: memoria, habilidades, archivos, un sandbox, objetivos, orquestador, RAG, alojamiento con Docker y Cloudflare, inferencia y una consola con atribución de costes y puerta de consentimiento.`,
    locale: 'es_ES',
    imageAlt: 'La vista general de la consola de MCP-AIO: recuentos de herramientas y grupos, trazas recientes sin errores y la auditoría de eficiencia.',
    notFoundTitle: 'Página no encontrada',
  },
  ui: {
    skipToContent: 'Ir al contenido',
    language: 'Idioma',
    languageEn: 'Inglés',
    languageDe: 'Alemán',
    languageEs: 'Español',
    languageFr: 'Francés',
    languageUk: 'Ucraniano',
    languagePl: 'Polaco',
    openMenu: 'Abrir menú',
    closeMenu: 'Cerrar menú',
    mainNav: 'Principal',
    sectionsNav: 'Secciones',
    homeLabel: 'Inicio de MCP-AIO',
    copy: 'Copiar',
    copied: 'Copiado',
    yes: 'Sí',
    no: 'No',
    screenshotFailed: 'No se pudo cargar la captura de pantalla.',
    screenshotNotLoaded: 'captura de pantalla no cargada',
    source: 'fuente',
    tokensUnit: 'tokens',
    date: '15 dic 2026',
    keysUnit: 'claves',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'El entorno de trabajo más completo que puede tener un agente MCP',
  },
  nav: {
    items: [
      { id: 'start', label: 'Inicio en 2 min' },
      { id: 'savings', label: 'Por qué compensa' },
      { id: 'tools', label: 'Catálogo' },
      { id: 'memory-search', label: 'Memoria' },
      { id: 'new-features', label: 'Nuevo' },
      { id: 'security', label: 'Seguridad' },
      { id: 'console', label: 'Consola' },
      { id: 'inside', label: 'Interior' },
      { id: 'proof', label: 'Pruebas' },
      { id: 'verified', label: 'Verificado' },
      { id: 'install', label: 'Instalar' },
      { id: 'faq', label: 'Preguntas' },
      { id: 'auto-update', label: 'Actualización automática' },
      { id: 'whats-new', label: 'Novedades' },
    ],
    docs: 'Documentación',
    github: 'GitHub',
    more: 'Más',
  },
  shots: {
    overview: {
      alt: 'Vista general en el tema phosphor: la tabla de herramientas por grupo, trazas recientes con 0 errores, el resumen ejecutivo del agente y la configuración del cliente MCP para el perfil de programación.',
      caption: `Vista general: la tabla de herramientas por grupo, trazas recientes con 0 errores, el resumen ejecutivo del agente y el perfil de programación que mantiene ${fmt(MEASURED.manifest.coding.tools)} herramientas en contexto.`,
    },
  },
  hero: {
    eyebrow: `Servidor MCP · ${FACTS.tools} herramientas en ${FACTS.groups} grupos`,
    titleOne: 'El lugar más completo',
    titleTwo: 'para que trabaje su agente',
    sub: 'Memoria, habilidades, archivos, un sandbox, objetivos, un orquestador, RAG, alojamiento Docker, Cloudflare, inferencia de IA y una consola para la persona. Un servidor MCP, una carpeta en disco y nada que suscribir.',
    primaryLabel: 'Vea por qué compensa',
    secondaryLabel: `Las ${FACTS.tools} herramientas`,
    notes: ['Sin coste por usuario', 'Local primero, las claves se quedan dentro', 'Todo guardado en archivos de texto'],
    terminalTitle: 'MCP-AIO · una sesión',
    terminalAria: 'Una sesión MCP de ejemplo',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  herramientas  ${FACTS.groups} grupos · ${FACTS.tools} registradas`, tone: 'out' },
      { text: '  navegador   listo · Chromium 141', tone: 'out' },
      { text: '  docker      listo · servidor 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  rutas 3 · auditoría de flujo de trabajo · concesión 30 min', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 resultado · clave exacta · fragmento de 190 caracteres', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 superadas · 0 fallidas · salida 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: `  ${pct(17.9)} de ${usd(6.95)} · previsión de ${usd(5.09)} en 14 días`, tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'herramientas en un servidor' },
      { value: String(FACTS.groups), label: 'grupos, de la memoria a la auditoría' },
      { value: String(FACTS.suites), label: 'suites de pruebas' },
      { value: '0', label: 'puestos o claves para empezar' },
    ],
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
}

