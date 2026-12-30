# Release note — mcp-aio 0.1.76

Date: 2026-12-30. Status: **release materials prepared, not published** — no
`npm publish`, no GitHub release and no tag were created; publishing is an
owner decision.

## Highlights

- **osiris next-round brief history**: `osiris_round_results` in `brief` mode
  now saves each round as `osiris-round-brief-R<round>.json`, updates
  `osiris-round-brief.json` and writes `osiris-round-brief-index.json`
  (`mcp.osiris-round-brief-index/v1`). Every brief includes a comparison with
  the previous round: new items (`added`), disappeared items (`removed`),
  changed items with `changed_fields`/`before`/`after`, and
  `unchanged_count`. History keeps the newest 20 round files and removes older
  files; the 50-item, 4 MiB, schema, loopback and no-secret rules stay.
- **Audit console history in six languages**: `GET /api/audit/osiris-round-brief-history`
  serves the validated index; the Audit view renders history rows with
  added/removed/changed counts and latest comparison details in en/pl/de/es/fr/uk
  (8,943 console keys, 0 gaps, Polish diacritics checked). SSR tests cover the
  history component in all six languages plus empty and error states.
- **Bug fixes and consistency**: context-cost constants and the live-prefix
  table are derived from measured `tasks.json` data; tool snapshot, surface
  pin, capability map, host schema scan, profile cost, eval and site data were
  refreshed; stale version/count expectations in tests were aligned.
- **Vite 8.4 compatibility**: the root Vite config keeps React/motion/icon packages in a client `vendor` chunk so the built HTML retains its 6 `modulepreload` links (and the Worker stays single-file for Sites upload).
- **Root dependencies**: safe patch/minor updates applied from `bun outdated`:
  `lucide-react 1.97.0`, `motion 14.14.0`, `@cloudflare/workers-types
  5.20261227.1`, `@types/react 19.3.4`, `@vitejs/plugin-react 6.4.0` and
  `vite 8.4.6`. `bun run security:audit` is green (0 advisories).
- **Root audit gate**: the root site runs `bun run security:audit`
  (`scripts/root-audit.mjs`, wrapping `bun audit --json`) in CI after
  `bun install --frozen-lockfile`.

## Larger updates left with risk notes

| Package | Current | Available | Why not now |
| --- | --- | --- | --- |
| `hono` | 4.13.28 | 5.0.7 | Major breaking release; 4.13.28 has no known advisories and the Worker routes match the 4.x API. |
| `motion` | 14.14.0 | 15.0.4 | Major animation library change; site hero/motion behaviour needs a visual regression pass. |
| `@cloudflare/vite-plugin` | 1.72.4 | 2.2.3 | Major build plugin/Wrangler integration change; needs a separate Workers build verification. |
| `typescript` | 5.9.3 | 7.1.2 | Major compiler jump; the codebase is pinned to TypeScript 5.x behaviour and strict settings. |

## Upgrade notes

- Existing `osiris-round-brief.json` files remain valid: a brief without
  `comparison` reads as `comparison: null`; the next save creates the history
  index and versioned file.
- Version stays `0.1.76` in root `package.json`, `console/package.json`,
  `console/package-lock.json`, runtime fallbacks, README badge and site facts.
  The standalone `agent-env-mcp-server` package keeps its separate `0.2.0`
  identity.
