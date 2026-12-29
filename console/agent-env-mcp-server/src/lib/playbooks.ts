import { readFileSync } from 'node:fs'
/**
 * Agent playbooks: ready-made macro prompts for tasks an agent meets again and
 * again. Each one names the goal, the exact tools in the order they are called,
 * what counts as done, the usual traps and which tool replaces which sibling.
 *
 * The start instructions carry only the short title list (progressive
 * disclosure). The full body is read on demand as `agentenv://playbooks/<id>`.
 * Every tool name here must exist in TOOL_GROUPS; tests/playbooks.test.ts
 * enforces that against the live tool surface.
 *
 * All strings here reach the agent, so they stay in English: the console suite
 * verifies that no server source carries Polish prose.
 */
export interface PlaybookAlternative {
  /** The tool to call. */
  use: string
  /** The tool or habit it replaces. */
  insteadOf: string
  /** Why the replacement is better. */
  reason: string
}

export interface PlaybookStep {
  /** Short imperative title of the step. */
  title: string
  /** Tool names called in this step, in order. Every name must exist. */
  tools: string[]
  /** What to do and what to pass. */
  detail: string
}

export interface Playbook {
  id: string
  title: string
  /** When an agent should reach for this playbook. */
  whenToUse: string
  /** The result the playbook aims for. */
  goal: string
  /** Ordered steps, from first call to last. */
  steps: PlaybookStep[]
  /** Definition of done: the observable result that closes the task. */
  done: string
  /** Typical traps that waste a turn or corrupt the result. */
  pitfalls: string[]
  /** One hint that saves the most time on this task. */
  tip: string
  /** Which tool to use instead of which, and why. */
  useInstead: PlaybookAlternative[]
}

export const PLAYBOOKS: Playbook[] = JSON.parse(readFileSync(new URL('./playbooks-data.json', import.meta.url), 'utf8')) as Playbook[]

export const PLAYBOOK_IDS: string[] = PLAYBOOKS.map((playbook) => playbook.id)

export function playbookById(id: string): Playbook | undefined {
  return PLAYBOOKS.find((playbook) => playbook.id === id || playbook.title.toLowerCase() === id.toLowerCase())
}

/** Short title list sent in the start instructions (progressive disclosure). */
export const PLAYBOOK_TITLES_LINE = `Playbooks (ready macros, full body on demand): ${PLAYBOOKS.map(
  (playbook) => `${playbook.id} = ${playbook.title}`,
).join('; ')}. Read one: agentenv://playbooks/<id> (index: agentenv://playbooks).`

/** Compact index returned by agentenv://playbooks: no step bodies, only titles and tools. */
export function playbooksIndex(): Record<string, unknown> {
  return {
    count: PLAYBOOKS.length,
    howToRead: 'Read agentenv://playbooks/<id> for the full macro prompt.',
    playbooks: PLAYBOOKS.map((playbook) => ({
      id: playbook.id,
      title: playbook.title,
      whenToUse: playbook.whenToUse,
      goal: playbook.goal,
      steps: playbook.steps.length,
      tools: [...new Set(playbook.steps.flatMap((step) => step.tools))],
      uri: `agentenv://playbooks/${playbook.id}`,
    })),
  }
}

/** Full playbook as Markdown, served by agentenv://playbooks/<id>. */
export function playbookMarkdown(playbook: Playbook): string {
  const lines: string[] = [
    `# Playbook: ${playbook.title}`,
    '',
    `**Id:** \`${playbook.id}\``,
    '',
    '## When to use',
    playbook.whenToUse,
    '',
    '## Goal',
    playbook.goal,
    '',
    '## Steps',
  ]
  playbook.steps.forEach((step, index) => {
    lines.push(`${index + 1}. **${step.title}** - ${step.tools.map((tool) => `\`${tool}\``).join(' -> ')}`)
    lines.push(`   ${step.detail}`)
  })
  lines.push('', '## Definition of done', playbook.done, '', '## Common pitfalls')
  for (const pitfall of playbook.pitfalls) lines.push(`- ${pitfall}`)
  lines.push('', '## Tip', playbook.tip, '', '## Use instead of')
  for (const alternative of playbook.useInstead) {
    lines.push(`- \`${alternative.use}\` instead of ${alternative.insteadOf} - ${alternative.reason}`)
  }
  return `${lines.join('\n')}\n`
}
