/*
  The release notes, kept out of content.ts so this file can grow with the
  changelog. Every title and sentence comes from console/CHANGELOG.md; nothing
  is added here that the changelog does not say.
*/
import { REPO } from './content'
import { FACTS } from './facts'

export type Release = { version: string; title: string; body: string }

/* The one link to this section, shared by the header and the footer. */
export const WHATS_NEW_LINK = { label: "What's new", href: '/#whats-new' }

export const WHATS_NEW = {
  eyebrow: `Releases · v${FACTS.version}`,
  title: 'What changed, version by version',
  sub: `The page follows the repository. These are the notes for ${FACTS.version} back to 0.1.20, all shipped on 12 December 2026, in the words of the changelog the console keeps.`,
  releases: [
    {
      version: '0.1.25',
      title: 'One language in every tool answer',
      body: 'The Dojo, swarm, cost and coordination reports an agent reads back are English, and a sweep fails the suite on any Polish diacritic or Polish function word left in a tool answer.',
    },
    {
      version: '0.1.24',
      title: 'Honest empty states, one error shape, limits in the schema',
      body: 'An empty result answers ok: true with one next step, a refusal names the field it needs, and every length or item limit appears in the tool schema, with no gaps across all 338 tools.',
    },
    {
      version: '0.1.23',
      title: 'A fresh home starts with no history',
      body: 'Bootstrap data is written only with AGENT_ENV_DEMO=1, every demo row carries a _seed_ marker, and the console shows a banner when it displays demo data.',
    },
    {
      version: '0.1.22',
      title: 'The console shows the new answer shape',
      body: 'The run panel draws an error as a card with its code, message and next step, and the other console routes no longer show sample rows as real history.',
    },
    {
      version: '0.1.21',
      title: 'Four blockers from an MCP client review',
      body: 'memory_set no longer waits for approval, demo rows are filtered from every response, the consent hint gives an absolute path to the CLI, and model prices cover the current models.',
    },
    {
      version: '0.1.20',
      title: 'The sync banner stops covering metrics',
      body: 'The state sync bar moved into the page layout, so it no longer floats over the metric cards while you scroll.',
    },
  ] satisfies Release[],
  guarantee: {
    title: 'The tools answer in one voice',
    items: [
      { title: 'One language', body: 'Every tool name, description, schema field and report the agent reads is English. Suite 76i scans the server for Polish text, so a change that brings it back fails CI.' },
      { title: 'One error shape', body: 'A refusal is { ok: false, code, message, hint }: a stable code, a plain sentence and a hint with the next step. A raw SDK error is no longer the answer.' },
      { title: 'An empty state is not an error', body: 'No test run, no failures, no claims: those answer ok: true with an empty list and the step to take next. Only a real failure is an error.' },
      { title: 'Limits before the call', body: 'Minimum length, item count and required fields sit in the schema the client receives, so a bad call is visible before it is sent.' },
    ],
    honest: 'The console UI keeps its Polish labels. Only the text an agent reads is English.',
    source: { label: 'console/CHANGELOG.md', href: `${REPO}/blob/main/console/CHANGELOG.md` },
  },
}
