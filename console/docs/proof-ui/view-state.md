# View state in the URL on every route (0.1.48)

The console keeps the screen in the address bar. Three parameters carry it, and
this release connects every route that owns a search box or a tab group to the
same mechanism that 0.1.47 built for the Overview and the coordination hub.

Commit: `2aa43d8` on `main` (0.1.48).
Previous step: 0.1.47 in [`README.md`](README.md), section "View state in the URL".

## What is in the URL

| Parameter | Meaning | Leaves the URL when |
| --- | --- | --- |
| `view` | the route, one of the 38 navigation ids | the route is `overview` |
| `q` | the text of the list or table search | the text is blank after trimming |
| `tab` | the open tab of the route | it is the route's default tab, or the route does not offer it |

```text
/?view=skills&q=diff&tab=evals
/?view=coordination-hub&q=lock&tab=blackboard_locks
/?view=workspace&tab=sweeper
```

A parameter the console does not own (`lang`, a campaign tag) stays where it was
through every write. Each writer copies the parameters it does not own, so a
search and a tab never overwrite one another.

## What is restored

- **A link**: the route opens with its search text in the field and its tab
  selected. A deep link survives the login screen, which used to drop to the
  Overview.
- **A reload**: the same three values are read again from the address. Nothing
  about the view depends on memory.
- **Back and Forward**: a route change pushes one history entry and carries a
  snapshot of the parameters; a search or a tab change replaces the current
  entry, so Back returns to the previous route, not to the previous keystroke.

## What disappears

- An empty search (after trimming) leaves no `q=`. A blank `q=` in a pasted link
  reads as no search.
- The default tab of a route leaves no `tab=`: `?view=skills` and
  `?view=skills&tab=instructions` are the same screen.
- A route change clears `q` and `tab`, because the previous route's filter and
  tab mean nothing on the new one.
- An unknown `tab` falls back to the route's default and is dropped on the next
  write. An unknown `view` reads as `overview`.

## Routes that carry a search (`?q=`)

Twenty routes own a list or a table filter. The field keeps its look, its place
and its filter rule; only the storage changed, from component state to the URL.

| Route | Search filters | Notes |
| --- | --- | --- |
| `overview` | tool groups, runs, reflections | header field, 0.1.47 |
| `agent-efficiency` | the pillar report tables | 10 tabs share one search |
| `automations` | cron jobs, webhooks, history | per tab |
| `batches` | the batch list | next to the status filter |
| `cloudflare` | the projects and deployments tables | |
| `coordination-hub` | the blackboard entries | 0.1.47, 7 tabs |
| `cost-attribution` | the cost table | also sent as `q` to the API |
| `graph` | the graph node list | |
| `heatmap` | the skill cells | |
| `interaction-log` | the event table | next to project, kind and speaker filters |
| `knowledge-vault` | the vault entries | the tabbed vault panel |
| `mcp-catalog` | the tool catalog | 7 tabs |
| `mcp-fleet` | the fleet tool table | |
| `memory-fusion` | the memory entries | |
| `optimization-journal` | the journal entries | skill filter |
| `reflections` | the trace list | report and session filters stay local |
| `sandboxes` | the executions list | |
| `skills` | the skill list | 3 tabs |
| `timeline` | the sessions list | memory filter stays local |
| `workspace` | the file browser | 6 tabs |

A route that keeps a second filter on another rule (a session id, a report kind,
a step search) leaves that filter local, so one URL value never has two meanings.

## Routes that carry a tab (`?tab=`)

Six route groups, 48 tabs. The list is `ROUTE_TABS` in `src/lib/view-tabs.ts`,
and it is what both the console and the test validate against.

| Route | Tabs | Default |
| --- | --- | --- |
| `agent-efficiency` | `fuzzy_ast_patch`, `symbol_skeleton_indexer`, `pre_exec_dry_run`, `hypothesis_ledger`, `budgeted_context_packer`, `anti_hallucination_grounding`, `adaptive_model_tier_router`, `malformed_json_auto_repair`, `resumable_checkpoint_cursor`, `idempotency_side_effect_guard` | `fuzzy_ast_patch` |
| `automations` | `cron`, `webhooks`, `history`, `browser` | `cron` |
| `coordination-hub` | `environment`, `blackboard_locks`, `consensus`, `bundles`, `presence_handoff`, `playbooks`, `universal_registry` | `environment` |
| `mcp-catalog` | `catalog`, `universal_registry`, `bridge`, `scaffolder`, `resources`, `guards`, `booster` | `catalog` |
| `skills` | `instructions`, `diff`, `evals` | `instructions` |
| `workspace` | `goals`, `tasks`, `snapshots`, `files`, `sources`, `sweeper` | `goals`, or `snapshots` for a snapshot deep link |

## History

| Action | History | Why |
| --- | --- | --- |
| typing in a search box | `replaceState`, one entry for the route | a keystroke is not a place to go back to |
| clicking a tab | `replaceState` | a tab is a state of this screen, not a new screen |
| changing the route | `pushState` | Back returns to the previous screen with its search and tab |
| opening the console | no write | the address already holds the state |

The 250 ms debounce means one write per pause in typing, not one per key. `Esc`
clears the focused search box at once and removes `q=` without waiting.

## Unit tests (no browser)

Suite 80 in `console/tests/agent-control-suite.ts` covers the pure functions in
`src/lib/view-url.ts` and the route table in `src/lib/view-tabs.ts`:

- every tab of every route group is read back from a link and survives a composed
  link; the default tab leaves no parameter; a route refuses a tab it does not
  have;
- all 20 search routes survive a round trip with Polish letters, spaces, quotes,
  `%`, `&` and `+`, and the search never moves the route;
- a tab click keeps `q=`, a search keeps `tab=`, a blank search leaves `tab=`
  alone, and a parameter the console does not own (`lang`) survives;
- an empty URL, an unknown route, an unknown tab and a blank search fall back to
  the defaults.

Run it:

```bash
cd console
npm test                 # all 83 suites, suite 80 covers the URL
npx tsc --noEmit         # types
```

## Checked in a browser (1440×900, headless Chromium, 0.1.48)

A scripted run against the production build (`npm run build` then `tsx server.ts`)
signed in and read the address after each step:

| Step | Address after the step |
| --- | --- |
| open `?view=workspace&tab=sweeper`, then reload | `?lang=en&view=workspace&tab=sweeper` (the sweeper panel was on screen) |
| open `?view=mcp-catalog&tab=guards`, then reload | `?lang=en&view=mcp-catalog&tab=guards` (the guard panel was on screen) |
| open `?view=automations&tab=history`, then reload | `?lang=en&view=automations&tab=history` |
| open `?view=agent-efficiency&tab=hypothesis_ledger`, then reload | `?lang=en&view=agent-efficiency&tab=hypothesis_ledger` |
| open `?view=skills&tab=diff`, then reload | `?lang=en&view=skills&tab=diff` |
| open `?view=coordination-hub&q=lock&tab=blackboard_locks`, then reload | `?lang=en&view=coordination-hub&q=lock&tab=blackboard_locks` |
| type `zazolc gesla jazn` in the search box of `automations` | `?lang=en&view=automations&q=zazolc+gesla+jazn`, the field held the text, history stayed at 9 |
| press `Esc` in that field | `?lang=en&view=automations`, the field was empty |
| click the third tab of the coordination hub | `?lang=en&view=coordination-hub&q=lock&tab=consensus`, history stayed at 10 |
| open another route from the navigation | `?lang=en&view=agents`, no `q` and no `tab` |
| press Back | `?lang=en&view=coordination-hub&q=lock&tab=consensus` |

## Repeat in a browser (1440×900)

```bash
cd console
npm run build && npm start
```

1. Open `/?view=skills&q=diff&tab=evals`: the Skills route, the search field
   holds `diff`, the evals tab is open.
2. Reload: the same screen.
3. Type in the field: the URL changes after a pause, the history length does not.
4. Press `Esc`: the field empties and `q=` leaves the URL.
5. Click another tab: `tab=` changes in place.
6. Go to another route and press Back: the previous route returns with its search
   and its tab.
