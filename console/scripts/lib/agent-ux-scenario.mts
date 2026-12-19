export interface EvalStep {
  tool: string
  args: Record<string, unknown>
  capabilities?: Record<string, unknown>
  expect: 'ok' | 'error' | 'input_required'
  expectField?: string
  expectContains?: string
  expectHint?: boolean
  expectFormField?: string
}

export interface RawCall {
  status: number
  result: Record<string, any>
  text: string
  json: Record<string, any>
  isError: boolean
  resultType: string | null
  inputRequests: Record<string, any> | undefined
  errorMessage: string | null
  durationMs: number
}

export function stepMatches(step: EvalStep, call: RawCall): string[] {
  if (call.status < 200 || call.status >= 300) return [`transport failed: HTTP ${call.status}`]
  if (!Array.isArray(call.result.content) && call.resultType !== 'input_required') {
    return ['missing MCP tool result']
  }
  const problems: string[] = []
  if (step.expect === 'ok') {
    if (call.isError || call.resultType === 'input_required') problems.push(`expected ok, got ${call.isError ? 'error' : call.resultType}`)
  } else if (step.expect === 'error') {
    if (!call.isError) problems.push('expected error, got ok')
  } else if (step.expect === 'input_required') {
    if (call.isError || call.resultType !== 'input_required') problems.push(`expected input_required, got ${call.resultType ?? (call.isError ? 'error' : 'ok')}`)
  }
  if (step.expectField && call.json[step.expectField] == null) {
    problems.push(`missing field ${step.expectField}`)
  }
  if (step.expectContains && !call.text.includes(step.expectContains)) {
    problems.push(`missing text: ${step.expectContains}`)
  }
  if (step.expectHint) {
    const hint = call.json?.hint
    if (typeof hint !== 'string' || hint.trim().length < 8) problems.push('missing hint')
  }
  if (step.expectFormField) {
    const request = call.inputRequests?.[step.expectFormField]
    if (!request || typeof request !== 'object') {
      problems.push(`missing form under ${step.expectFormField}`)
    } else {
      const method = (request as { method?: unknown }).method
      if (method !== 'elicitation/create') problems.push(`form under ${step.expectFormField} is not elicitation/create`)
    }
  }
  return problems
}

// Verification is performed by the harness. Keep agent budgets independent
// while reporting the complete cost of measuring a scenario.
export function scenarioCost(calls: number, tokens: number, verification: string[]) {
  const verificationTokens = verification.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0)
  return {
    calls, tokens,
    verificationCalls: verification.length, verificationTokens,
    totalCalls: calls + verification.length, totalTokens: tokens + verificationTokens,
  }
}
