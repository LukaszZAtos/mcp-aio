/** Feature flags for capabilities consolidated from the nightly branch. */
export function extendedBrowserEnabled(): boolean {
  return process.env.AGENT_ENV_EXTENDED_BROWSER === '1'
}

export function extendedVerifyEnabled(): boolean {
  return process.env.AGENT_ENV_EXTENDED_VERIFY === '1'
}

export function extendedWorkflowsEnabled(): boolean {
  return process.env.AGENT_ENV_EXTENDED_WORKFLOWS === '1'
}

export function extendedReportsEnabled(): boolean {
  return process.env.AGENT_ENV_EXTENDED_REPORTS === '1'
}
