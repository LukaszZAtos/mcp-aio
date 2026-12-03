# Retro terminal

Phosphor: a product site for a coding agent, drawn as one orange CRT tube.
The home screen is a working terminal: arrow keys walk five selling points
(each with its own ASCII illustration), and the prompt runs commands (`help`,
`pricing`, `docs`, `about`, `changelog`, `examples`, `color`, `fx`, `open`,
`shortcuts`, `signal`, `clear`) or "plans" any app you describe. Also docs
with guides, pricing with a billing toggle and sign-up, a changelog with
filters, a keyboard-shortcut overlay (`?`), a 404 and a style guide.

## Run it

```sh
bun install
bun run dev        # Vite + the Worker in workerd
bun run build      # dist/client (assets) + dist/retro_terminal/index.js (Worker)
```

## Edit it

- `src/content.ts` holds every string, price, guide, release and shortcut. Start there.
- `src/styles.css` holds the tokens. Each phosphor (orange, amber, green) is one
  block of `--ph*` variables keyed by `data-phosphor`; add a block to add a colour.
  `--ph-faint` is for rules only, never text.
- `src/lib/commands.tsx` is the demo shell behind the prompt; `src/lib/ascii.ts`
  rasterises the illustrations from simple shapes.
- `src/components/*` are the design-system parts; `/styleguide` renders all of
  them in every state (also linked from the footer).
- `src/worker/index.ts`: `GET /api/health`, and `POST /api/signup` which
  validates and acknowledges. Connect it to your email provider or a D1 table.
- Saved in localStorage: colour, effects, billing period, the prompt session
  and the sign-up confirmation.

Images: the site uses no photographs; every picture is ASCII art or SVG. If you
add photography, route it through one constant in `src/content.ts`.

Motion: scanline drift, flicker (dips of 4% at most), the signal packet and the
typing reveal are decoration. `F` turns them off, and `prefers-reduced-motion`
keeps them off.

## Agent environment (MCP)

`agent-env-mcp-server/` is a separate package: an MCP server that gives a
coding agent durable memory, reusable skills, workspace file tools and a
command sandbox. It does not affect the site build.

```sh
cd agent-env-mcp-server && npm install && npm run setup
```

`npm run setup` builds it, runs the end-to-end test, then prints ready-to-paste
registration for Claude Code, Claude Desktop, Cursor and VS Code. The full
documentation lives in [`agent-env-mcp-server/docs/`](agent-env-mcp-server/docs/README.md)
— getting started, configuration, tool reference, security, architecture and
troubleshooting.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy
it with the `sites_deploy` tool (or the Sites API) from this directory.
# mcp-aio
