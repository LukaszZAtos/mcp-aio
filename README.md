# MCP-AIO: product page

> **Start with the gateway profile.** New host configurations use `--profile gateway`: 4 meta-tools instead of the full catalogue, the same accuracy on the 48-query discovery evaluation at about 60x fewer tokens, and about 20x fewer tokens on full multi-step tasks. Start with `gateway`; widen to `--profile coding` (the 40-tool coding profile) for file, test and sandbox work, and to `--profile full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves. See [console/docs/tool-discovery.md](console/docs/tool-discovery.md).

The marketing page for **MCP-AIO**, the MCP server and console in the
[mcp-aio](https://github.com/LukaszZAtos/mcp-aio) repository: memory, skills,
files, a sandbox, goals, an orchestrator, RAG, Docker and Cloudflare hosting,
inference and a console — 88 tools in 22 groups from one MCP server, and a
console catalogue of 376 tools in 51 groups.

```sh
bun install
bun run dev         # http://localhost:5326 (Vite + the Worker in workerd)
bun run typecheck
bun run check:facts # page numbers vs. the registry in mcp-aio
bun run check:repo  # the same comparison as a warning, exits 0
bun run build       # dist/client (assets) + dist/agent_env/index.js (Worker)
```

## Screens

| Route | What it is |
| --- | --- |
| `/` | The whole page: hero with a sample session and a console capture, the four numbers, why it pays, the drawn numbers (group distribution, manifest cost, caps, suites and CI), all 47 tool groups with a search box and a client-profile filter, a measured three-profile comparison, memory and coordination, the context and cost budget, AI, Docker and Cloudflare hosting plus the audit bundle, security and the consent gate, the console and its captures, the proof and the honest limits, the release notes with the English and error-shape guarantee, a three-step quickstart, the questions list and the closing call to action |
| anything else | 404 |

Section links use hashes: `/#savings`, `/#charts`, `/#tools`, `/#compare`,
`/#budget`, `/#console`, `/#security`, `/#whats-new`, `/#install`, `/#faq`.
The four sections that describe the product (`/#agents`, `/#themes`,
`/#languages`, `/#distribution`) sit behind the header's **Product** menu, so
ten top-level links still fit at 1024 px.

## Where things live

- The design system: `src/styles.css` holds the type scale, the three section
  heights, the palette, the 12-column frame and the motion, as variables and as
  the classes a section uses. `docs/design.md` explains the face pairing, the
  rhythm assigned to each section, the closed palette and the timing. A section
  adds no size, colour or spacing of its own.
- The tool registry: `console/agent-env-mcp-server/src/tools/env.ts`. All 88 tools
  live there, in twenty-two groups, and the console catalogue adds the interface
  and keeps its own count of 376 tools in 51 groups over the same registry.

Tool discovery on the `gateway` profile: `tool_search` accepts a natural-language query and returns up to 8 compact hits (name, one-sentence description, when to use), `tool_describe` returns the full input schema and an example call for up to 5 names, and `tool_dispatch` runs the chosen tool. An agent can find and call any tool without loading the full catalogue. See [console/docs/tool-discovery.md](console/docs/tool-discovery.md) for an example, the cost table and the evaluation.
- The numbers the page quotes: `src/facts.ts`. `scripts/check-facts.mjs` compares
  the version with `console/package.json`, the counts with
  `console/agent-env-mcp-server/src/tools/env.ts` (tools and groups) and the
  highest documented test-suite number in the repository. It also
  reads the output cap from `src/config.ts`, and regenerates two data files
  from the registry: `src/chart-data.ts` (the group bars) and
  `src/profile-data.ts` (the client profiles behind the catalogue filter and
  the comparison table). It also checks that every profile group exists and
  that the coding profile adds up to the measured subset of the catalogue. Run it
  with `MCP_AIO_DIR=/path/to/mcp-aio bun run check:facts` against a checkout,
  or with no variable to read GitHub `main`. After the registry changes, run
  `bun run check:facts --write` to refresh the generated rows.
- The measured manifest cost and CI result: `MEASURED` in `src/facts.ts`, with
  the command and commit that produced them in the comment above it.
- Every other string, command and link: `src/content.ts`. Change it first.
- Console captures: five figures of console 0.1.49, committed in `public/images`:
  `console-overview.png` (hero), `console-catalog.png`, `console-fleet.png`,
  `console-coordination.png` and `console-dojo.png`. Each one is a 2880×1800 PNG
  captured from the built console at 1440×900 with `deviceScaleFactor: 2`, in the
  phosphor theme, with demo data and no instance token; the interface is Polish
  because that is the console's default language. `scripts/responsive-images.mjs`
  writes the WebP steps during the build: 640, 960, 1280 and 1920 for the hero,
  640 and 1280 for the four figures in the console section. `Shot` renders them
  as `srcset` + `sizes`, and `scripts/postbuild.mjs` drops the PNGs from `dist`.
  Captions and alt text live in `CONSOLE_SHOTS` and describe what each capture
  shows. `scripts/copy-images.mjs` keeps that list and removes a capture the page
  no longer shows. There is no cost figure and no sandbox figure.
- `scripts/check-images.mjs` runs at the end of `bun run build` and in
  `.github/workflows/site-images.yml`: it reads every `/images/...` literal in
  `dist` and every `file:` in `src/content.ts`, and fails when one of them is not
  in `dist/client/images`. A missing figure cannot reach a reader.
- Version drift: `bun run check:repo` compares `src/facts.ts` and
  `src/product.ts` with `console/package.json` and the registry, prints what
  moved and exits 0. `.github/workflows/site-version.yml` runs it on every push
  to main as a warning; `bun run check:facts` is still the blocking check.
  `scripts/product-version.mjs` writes `src/product.ts` from
  `console/package.json` at build time when the repository is next to the site,
  and the footer shows both numbers.
- Lighthouse: `lighthouserc.json` sets the budget (Performance 95,
  Accessibility 100, Best practices 100, SEO 100) and
  `.github/workflows/lighthouse.yml` runs it against the live URL on every push
  to main and by hand. The site is deployed outside GitHub Actions, so the run
  after a push measures the deployment that is live at that moment.
- Sections: `src/sections/`. Page: `src/pages/Home.tsx`.
- Shared components: `src/components/`.

## Worker

`src/worker/index.ts` serves the static assets and answers `GET /api/health`
with `{ ok: true }`. Everything else under `/api/` gets a JSON 404.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy
it with the `sites_deploy` tool from this directory.
