/**
 * Agent-facing text layer.
 *
 * Every string a tool returns lives here so a later UI language switch has one
 * place to translate. The console UI keeps its own Polish texts in `console/src`;
 * this file only covers what an MCP client (agent) reads back.
 *
 * Rules:
 * - English only. No Polish diacritics anywhere in this file.
 * - Short sentences, one idea each.
 * - A `next` string always names the one tool call that moves the work forward.
 */
export const MESSAGES = {
  // --- validation (runtime.ts) ---
  invalidArgumentsTitle: (tool: string, detail: string) => `Invalid arguments for tool "${tool}": ${detail}`,
  invalidArgumentsHint: (fields: string[], required: string[]) => {
    const parts = [`Fix these fields: ${fields.join(', ')}.`]
    if (required.length > 0) {
      parts.push(`Required and missing: ${required.join(', ')}.`)
    }
    parts.push('Every field is described in the tool schema (tools/list).')
    return parts.join(' ')
  },

  // --- empty states with one next step (point 2) ---
  goalResumeEmptyNext:
    'No goal exists yet. Create the first one with goal_create (title plus criteria a test can check), then call goal_resume_brief again.',
  testFailuresEmptyNext:
    'No test run has been recorded yet, so no test has failed. Call test_run (runner auto works), then call test_failures again: it reads the last run.',
  testRerunEmptyNext:
    'No test run has been recorded yet. Call test_run (runner auto works), then call test_rerun_failed again so it can reuse the last failures.',
  orchestratorClaimEmptyNext:
    'No Orchestrator project exists yet, so there are no write paths to lease. Create a project in the operator console (Koordynacja i Wspolne Srodowisko), then pass claimPaths (for example ["src/views/NewView.tsx"]).',
  orchestratorClaimIdleNext:
    'Nothing was reserved. Pass claimPaths to lease write paths for other agents, or releasePaths to free them.',

  // --- no active project (point 3) ---
  noActiveProject:
    'No Orchestrator project is active, so this call has nowhere to write. The projectId argument is optional only when a project exists.',
  noActiveProjectHint:
    'Create a project in the operator console (Koordynacja i Wspolne Srodowisko), or pass projectId of an existing one; orchestrator_status lists the ids.',
  projectNotFound: (projectId: string) =>
    `Orchestrator project "${projectId}" does not exist, so nothing was written.`,
  projectNotFoundHint: 'Call orchestrator_status to list the project ids, then pass one of them as projectId.',
} as const

/** Markers that make a refusal easy to test without matching prose. */
export const MESSAGE_CODES = {
  noActiveProject: 'NO_ACTIVE_PROJECT',
  projectNotFound: 'PROJECT_NOT_FOUND',
} as const
