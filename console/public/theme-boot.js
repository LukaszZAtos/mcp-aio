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

  // The language is a two-line table here, so the tab title and the document
  // language are right on the very first frame. The catalogs take over on mount.
  var lang = localStorage.getItem('console.lang') === 'en' ? 'en' : 'pl'
  document.documentElement.lang = lang
  document.documentElement.dataset.lang = lang
  var titles = {
    pl: 'MCP-AIO — Środowisko Pracy i Ewolucji Agentów AI',
    en: 'MCP-AIO — AI Agent Workspace and Evolution'
  }
  var descriptions = {
    pl: 'Zunifikowana platforma narzędzi MCP, przestrzeni roboczej, weryfikacji dowodowej oraz samodoskonalenia agentów AI.',
    en: 'One platform for MCP tools, the workspace, evidence-based verification and AI agent self-improvement.'
  }
  document.title = titles[lang]
  var meta = document.querySelector('meta[name="description"]')
  if (meta) meta.setAttribute('content', descriptions[lang])
} catch (e) {}
