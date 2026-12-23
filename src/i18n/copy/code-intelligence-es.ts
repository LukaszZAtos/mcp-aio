import type { CodeIntelligenceCopy } from './code-intelligence-en'

export const codeIntelligenceEs: CodeIntelligenceCopy = {
  eyebrow: 'Inteligencia de código',
  title: 'Pregunta a tu agente dónde vive un símbolo y qué toca un cambio',
  sub: 'Dos herramientas de solo lectura rastrean un símbolo por el código y ordenan los archivos que dependen de un símbolo o de un archivo cambiado. Los ejemplos de abajo son una ejecución real en este repositorio.',
  realBadge: 'Ejecución real · recortada',
  realNote: 'Capturada de una llamada stdio MCP real en este repositorio con el perfil full. `...` marca campos omitidos; la respuesta completa está en la prueba.',
  excerptLabel: 'Salida recortada',
  inputLabel: 'Entrada',
  symbolAsk: '¿Dónde se define, importa y llama un símbolo? Devuelve archivo, línea y tipo para cada coincidencia.',
  impactAsk: '¿Qué archivos dependen de un símbolo o de un archivo cambiado? Devuelve una lista ordenada con un motivo por coincidencia.',
  symbolSummary: 'Definición en code-health.ts:417, importación en symbols.ts:10 y llamada en symbols.ts:643. El resultado es parcial.',
  impactSummary: 'symbols.ts queda primero: motivo direct_import, puntuación 50, símbolo dependiente registerSymbolTools. El resultado es parcial.',
  copyAria: (tool) => `Copiar la salida de ejemplo de ${tool}`,
  outputAria: (tool) => `Salida de ejemplo de ${tool}`,
  readOnlyTitle: 'Solo lectura, sin configuración',
  readOnlyBody: 'Ambas herramientas leen código TypeScript, JavaScript y Python como texto. Son de solo lectura, no necesitan configuración, están en el grupo files y vienen en los perfiles estándar orchestrator y full que un agente ya usa.',
  groupLabel: 'Grupo',
  profilesLabel: 'Perfiles estándar',
  limitsTitle: 'Lo que la salida no demuestra',
  limits: [
    'Una coincidencia es una pista, no una prueba: lee el archivo antes de cambiar código.',
    'No se ven las importaciones dinámicas ni las rutas construidas con cadenas.',
    'El resultado dice cuándo es parcial con partial: true y un aviso.',
  ],
  sourceLabel: 'Fuente',
}
