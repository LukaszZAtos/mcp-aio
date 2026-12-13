// Apply the saved theme and phosphor before the first paint, so the console
// never flashes the default palette. Kept in its own file, not inline, so the
// console can send a CSP without 'unsafe-inline' for scripts.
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
} catch (e) {}
