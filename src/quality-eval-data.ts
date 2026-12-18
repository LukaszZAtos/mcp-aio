/*
  R231 / T27 real-model task-success data shown on the site. Kept as constants
  with a test in console/tests/site-accuracy-data.test.ts that compares them
  with console/scripts/real-model-eval-tasks.json and its .sha256 sidecar.
  There is no real-model score yet: the first result is pending a model key.
  The fake-agent fixture is a harness test, never a model measurement.
*/
export const QUALITY_EVAL = {
  round: 'R231',
  stage: 'R231 / G7 T27 (round 33)',
  frozenAt: '2026-12-18',
  tasks: 17,
  sha256: '77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600',
  categories: [
    { id: 'search', count: 3 },
    { id: 'select', count: 3 },
    { id: 'args', count: 4 },
    { id: 'read', count: 3 },
    { id: 'chain', count: 4 },
  ] as const,
  settings: {
    provider: 'openai-compatible',
    model: 'gpt-4o-mini',
    temperature: 0,
    maxTokens: 1600,
    maxTurns: 8,
    modes: ['gateway', 'direct'],
  },
  firstResult: {
    status: 'pending_key',
    label: 'pending key',
    tasks: 17,
    passed: null,
    failed: null,
    average: null,
  },
  fixture: {
    status: 'fixture_not_model',
    tasks: 17,
    passed: 17,
    failed: 0,
    average: 1,
  },
  taskSetUrl: 'console/scripts/real-model-eval-tasks.json',
  hashUrl: 'console/scripts/real-model-eval-tasks.json.sha256',
  harnessUrl: 'console/scripts/real-model-eval.mts',
  proofUrl: 'console/docs/proof/r231-r33-real-model-eval.md',
  qualityDocUrl: 'console/docs/tool-search-quality.md',
} as const

export type QualityEvalCategory = 'search' | 'select' | 'args' | 'read' | 'chain'
