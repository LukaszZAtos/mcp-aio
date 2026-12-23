export type CodeIntelligenceCopy = {
  eyebrow: string
  title: string
  sub: string
  realBadge: string
  realNote: string
  excerptLabel: string
  inputLabel: string
  symbolAsk: string
  impactAsk: string
  symbolSummary: string
  impactSummary: string
  copyAria: (tool: string) => string
  outputAria: (tool: string) => string
  readOnlyTitle: string
  readOnlyBody: string
  groupLabel: string
  profilesLabel: string
  limitsTitle: string
  limits: [string, string, string]
  sourceLabel: string
}

export const codeIntelligenceEn: CodeIntelligenceCopy = {
  eyebrow: 'Code intelligence',
  title: 'Ask your agent where a symbol lives and what a change touches',
  sub: 'Two read-only tools trace a symbol across a codebase and rank the files that depend on a symbol or a changed file. The examples below are a real run on this repository.',
  realBadge: 'Real run · shortened',
  realNote: 'Captured from a real stdio MCP call on this repository with the full profile. `...` marks omitted fields; the full response is in the proof.',
  excerptLabel: 'Shortened output',
  inputLabel: 'Input',
  symbolAsk: 'Where is a symbol defined, imported and called? Returns file, line and kind for every hit.',
  impactAsk: 'Which files depend on a symbol or a changed file? Returns a ranked list with a reason for each hit.',
  symbolSummary: 'Definition at code-health.ts:417, import at symbols.ts:10 and call at symbols.ts:643. The result is partial.',
  impactSummary: 'symbols.ts ranks first: reason direct_import, score 50, dependent symbol registerSymbolTools. The result is partial.',
  copyAria: (tool) => `Copy the ${tool} example output`,
  outputAria: (tool) => `${tool} example output`,
  readOnlyTitle: 'Read-only, no setup',
  readOnlyBody: 'Both tools read TypeScript, JavaScript and Python source as text. They are read-only, need no setup, sit in the files group and come in the standard orchestrator and full profiles an agent already uses.',
  groupLabel: 'Group',
  profilesLabel: 'Standard profiles',
  limitsTitle: 'What the output does not prove',
  limits: [
    'A hit is a hint, not proof: read the file before you change code.',
    'Dynamic imports and string-built paths are not seen.',
    'The result says when it is partial with partial: true and a warning.',
  ],
  sourceLabel: 'Source',
}
