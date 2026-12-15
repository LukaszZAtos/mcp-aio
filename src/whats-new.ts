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
  sub: `The page follows the repository. These are the notes for ${FACTS.version} back to 0.1.20, shipped from 12 to 15 December 2026, in the words of the changelog the console keeps.`,
  releases: [
    {
      version: '0.1.65',
      title: 'Evals in CI: contract, protocol, elicitation and 20 PL/EN scenarios',
      body: 'The agent UX evaluation harness runs four regression layers against the real app — package, contract, protocol and model/scenario — plus 20 Polish and English scenarios and a tools/list snapshot for all seven profiles. The run recorded top-1 85.0%, top-3 100%, MRR 0.925 and 6/6 elicitation checks; the agent-ux-eval CI job runs the snapshot check and evaluation on pulls and main.',
    },
    {
      version: '0.1.64',
      title: 'Results and errors: compact rows, cursor pagination, hints and elicitation',
      body: 'Eleven frequently used read/list tools return compact decision rows by default; detail: "full" returns the previous full payload and cuts result tokens by 71.1% (21,707 → 6,283 across the 11 measured tools). List tools accept cursor and limit, return nextCursor and pagination, and still accept legacy offset and limit. Errors keep their code and add a repair hint; a client with the elicitation capability gets one input_required form for one missing read parameter, while other clients keep the validation error with a hint.',
    },
    {
      version: '0.1.63',
      title: 'The tool surface: one description pattern, eight top-level parameters, 40 output schemas',
      body: 'Every one of the 364 tools has a 120–350 character description with When to use, Returns and Side effects, at most 8 top-level parameters behind options, and 20 more tools with an outputSchema. All 27 name-similar pairs stay distinct, with both descriptions naming the sibling and the difference.',
    },
    {
      version: '0.1.62',
      title: 'Spanish joins the console as the fourth language',
      body: 'Spanish arrives in the polite form (usted), with the language switch, ?lang=es, Accept-Language on the server, and 38 routes audited for overflow and fallback text.',
    },
    {
      version: '0.1.61',
      title: 'deploy_run builds the folder the wrangler config uploads',
      body: 'deploy_run now runs the build in the folder that produces ./dist/client instead of always in console/.',
    },
    {
      version: '0.1.60',
      title: '/.well-known/* answers JSON, not the console page',
      body: 'Five /.well-known routes now answer server metadata or 404 JSON without a token, and wrangler.jsonc points assets to ./dist/client.',
    },
    {
      version: '0.1.59',
      title: 'Deploys with a plan and a confirmation',
      body: 'Three deploy tools — deploy_plan, deploy_run and deploy_status — ship the console to Cloudflare Workers after a plan and an explicit confirmation.',
    },
    {
      version: '0.1.42',
      title: 'The four largest views speak English',
      body: 'The skill graph, the drift panel, the memory sweeper and the agent profiler read the catalog, and the seed layer answers an English request for the knowledge vault and the sweeper.',
    },
    {
      version: '0.1.41',
      title: 'The demo workspace seed answers in the request language',
      body: 'The seed prose moved to the seed layer with hand-written English for every row, and the console API resolves ?lang and then Accept-Language, so an English request gets English seeds.',
    },
    {
      version: '0.1.40',
      title: 'The server answers in the language of the request',
      body: 'The runner errors, the persona and approval steps, the Dojo snapshot label, the eval evidence and the reflection report are catalog keys now, and ?lang=en or an English Accept-Language header gives English from the server side too.',
    },
    {
      version: '0.1.39',
      title: 'English batch 5: approvals, value booster, catalogue bridge, workspace tasks',
      body: 'Approvals and policies, the MCP value booster, the catalogue bridge and workspace tasks read 538 strings from the catalog.',
    },
    {
      version: '0.1.38',
      title: 'English batch 4: the four biggest remaining routes',
      body: 'The project orchestrator, cost attribution and the knowledge vault, the batch runner and the MCP fleet overview read their words from the catalog, with the panels those routes render.',
    },
    {
      version: '0.1.37',
      title: 'English batch 3: the Dojo run arena, and a way to see the screen',
      body: 'Dojo runs read all 380 of their strings from the catalog, and scripts/i18n-render.mts renders a real route in a DOM and writes the text the user would read.',
    },
    {
      version: '0.1.36',
      title: 'English batch 2: the agent coordination hub',
      body: 'The coordination hub reads all 340 of its strings from the catalog: role packs, skill packs, the Blackboard, RFC voting, semantic locks, swarm help and the sync checkpoints.',
    },
    {
      version: '0.1.35',
      title: 'English batch 1: six views leave the backlog',
      body: 'Product metrics, Git, SQLite, prompts and processes, Arena schedule and Cloudflare Pages take 263 strings from the catalog, and scripts/i18n-extract.mts rewrites the literals from the TypeScript AST.',
    },
    {
      version: '0.1.34',
      title: 'The console speaks Polish and English through one layer',
      body: 'One t() layer with plural and Intl helpers serves every word, and Settings, a sidebar row and the login screen switch the language without a reload.',
    },
    {
      version: '0.1.33',
      title: 'Every route fits 375, 414, 600 and 730 px',
      body: 'All 38 routes were opened at four narrow widths, and each one keeps its scroll width at or below the window with zero inner horizontal scrollers.',
    },
    {
      version: '0.1.32',
      title: 'No sideways scroll on a narrow window',
      body: 'The heat matrix scales with a viewBox and the wide toolbars wrap, so no route is wider than the window at 730 px.',
    },
    {
      version: '0.1.31',
      title: 'Theme colours are now a hard guard',
      body: 'Suite 82 fails with file, line and rule on a dark: variant, a palette shade, an arbitrary colour class or a hard-coded chart colour.',
    },
    {
      version: '0.1.30',
      title: 'Eight themes, one token set',
      body: 'A theme is a set of colour tokens and nothing else, saved before the first paint; suite 81 fails when any contrast pair drops below its threshold.',
    },
    {
      version: '0.1.29',
      title: 'Distribution: a tarball, an image and an action',
      body: 'The server ships as an npm archive of 263 files, a ghcr.io image built in CI, and a composite action that installs it and runs an MCP handshake.',
    },
    {
      version: '0.1.28',
      title: 'A documentation contract for the whole repository',
      body: 'verify:docs reads all 37 Markdown files, and a cited path that does not exist, a dead anchor or a stale count fails with the file, the line and the path.',
    },
    {
      version: '0.1.27',
      title: 'Store records survive damage',
      body: 'A torn line no longer fails a store: the damaged record goes to quarantine and the readable records still load.',
    },
    {
      version: '0.1.26',
      title: 'Agent Control Center: one place for every agent',
      body: 'agents.json holds the registry, the command inbox and the swarms, agent_create mints one token per agent, and a console view shows the fleet with its stats.',
    },
    {
      version: '0.1.25',
      title: 'One language in every tool answer',
      body: 'The Dojo, swarm, cost and coordination reports an agent reads back are English, and a sweep fails the suite on any Polish diacritic or Polish function word left in a tool answer.',
    },
    {
      version: '0.1.24',
      title: 'Honest empty states, one error shape, limits in the schema',
      body: 'An empty result answers ok: true with one next step, a refusal names the field it needs, and every length or item limit appears in the tool schema, with no gaps across the tools.',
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
      { title: 'One language', body: 'Every tool name, description, schema field and report the agent reads is English. Suite 83 counts Polish letters in the console source every run, so a change that brings them back fails CI.' },
      { title: 'One error shape', body: 'A refusal is { ok: false, code, message, hint }: a stable code, a plain sentence and a hint with the next step. A raw SDK error is no longer the answer.' },
      { title: 'An empty state is not an error', body: 'No test run, no failures, no claims: those answer ok: true with an empty list and the step to take next. Only a real failure is an error.' },
      { title: 'Limits before the call', body: 'Minimum length, item count and required fields sit in the schema the client receives, so a bad call is visible before it is sent.' },
    ],
    honest: 'The console UI ships Polish (default), English, German, Spanish, Ukrainian and French with 6 030 keys each. Only the text an agent reads is English in every language.',
    source: { label: 'console/CHANGELOG.md', href: `${REPO}/blob/main/console/CHANGELOG.md` },
  },
}
