// Apply the saved theme, phosphor and language before the first paint, so the
// console never flashes the default palette or the wrong words. Kept in its own
// file, not inline, so the console can send a CSP without 'unsafe-inline' for
// scripts.
try {
  var theme = localStorage.getItem('theme.name')
  if (theme) {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme =
      theme === 'paper' || theme === 'sand' || theme === 'solarized' || theme === 'pastel' ? 'light' : 'dark'
  }
  var c = JSON.parse(localStorage.getItem('phosphor.color') || '"orange"')
  var f = JSON.parse(localStorage.getItem('phosphor.fx') || 'true')
  document.documentElement.dataset.phosphor = c
  document.documentElement.dataset.fx = f ? 'on' : 'off'

  // The language is a small table here, so the tab title and the document
  // language are right on the very first frame. The catalogs take over on mount.
  var saved = localStorage.getItem('console.lang')
  var lang = saved === 'en' || saved === 'de' || saved === 'es' || saved === 'uk' || saved === 'fr' ? saved : 'pl'
  document.documentElement.lang = lang
  document.documentElement.dataset.lang = lang
  var titles = {
    pl: 'MCP-AIO — Środowisko Pracy i Ewolucji Agentów AI',
    en: 'MCP-AIO — AI Agent Workspace and Evolution',
    de: 'MCP-AIO — Arbeitsumgebung und Evolution für KI-Agenten',
    es: 'MCP-AIO — espacio de trabajo y evolución para agentes de IA',
    uk: 'MCP-AIO — робочий простір і еволюція для агентів ШІ',
    fr: 'MCP-AIO — espace de travail et évolution pour agents IA'
  }
  var descriptions = {
    pl: 'Zunifikowana platforma narzędzi MCP, przestrzeni roboczej, weryfikacji dowodowej oraz samodoskonalenia agentów AI.',
    en: 'One platform for MCP tools, the workspace, evidence-based verification and AI agent self-improvement.',
    de: 'Eine Plattform für MCP-Werkzeuge, Arbeitsumgebung, überprüfte Nachweise und die Selbstoptimierung von KI-Agenten.',
    es: 'Una plataforma para herramientas MCP, el espacio de trabajo, la verificación basada en pruebas y la automejora de los agentes de IA.',
    uk: 'Одна платформа для інструментів MCP, робочого простору, перевірки на основі доказів і самовдосконалення агентів ШІ.',
    fr: 'Une plateforme pour les outils MCP, l’espace de travail, la vérification par les preuves et l’auto-amélioration des agents IA.'
  }
  document.title = titles[lang]
  var meta = document.querySelector('meta[name="description"]')
  if (meta) meta.setAttribute('content', descriptions[lang])
} catch (e) {}
