// Apply the saved phosphor before first paint so the tube never flashes orange.
// Kept in its own file, not inline, so the console can send a CSP without
// 'unsafe-inline' for scripts.
try {
  var c = JSON.parse(localStorage.getItem('phosphor.color') || '"orange"')
  var f = JSON.parse(localStorage.getItem('phosphor.fx') || 'true')
  document.documentElement.dataset.phosphor = c
  document.documentElement.dataset.fx = f ? 'on' : 'off'
} catch (e) {}
