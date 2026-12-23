/** Small replacement for `mime` and `mime-types` in the server bundle. Express uses both. */
export function mimeShim(): string {
  return `const TYPES = {
  html: 'text/html', htm: 'text/html', js: 'application/javascript', mjs: 'application/javascript',
  css: 'text/css', json: 'application/json', map: 'application/json', txt: 'text/plain',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
  wasm: 'application/wasm', xml: 'application/xml', pdf: 'application/pdf', webmanifest: 'application/manifest+json',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', zip: 'application/zip'
}
export function lookup(path) {
  const clean = String(path || '').split('?')[0].split('#')[0]
  // Like the real packages, accept a bare extension ('html') as well as a path.
  const ext = clean.replace(/^.*[./\\\\]/, '').toLowerCase()
  return (Object.hasOwn(TYPES, ext) && TYPES[ext]) || 'application/octet-stream'
}
const charsetFor = (type) => { const value = String(type || ''); return value.startsWith('text/') || value === 'application/javascript' || value === 'application/json' || value === 'application/xml' ? 'UTF-8' : '' }
export const charsets = { lookup: charsetFor }
export const types = Object.keys(TYPES).reduce((acc, key) => { acc[TYPES[key]] = acc[TYPES[key]] ? acc[TYPES[key]] + ' ' + key : key; return acc }, {})
export const extensions = Object.keys(TYPES).reduce((acc, key) => { acc[key] = [TYPES[key]]; return acc }, {})
export const charset = charsetFor
export function contentType(str) {
  if (!str || typeof str !== 'string') return false
  const value = str.indexOf('/') === -1 ? lookup(str) : str
  if (!value) return false
  const set = charsetFor(value)
  return set ? value + '; charset=' + set : value
}
export function extension(type) { const key = Object.keys(TYPES).find((ext) => TYPES[ext] === String(type || '').toLowerCase()); return key || false }
export default { lookup, charsets, types, extensions, charset, contentType, extension }
`
}
