# R212 — Agent panel in the console (G4 / Z4 round 26)

## Summary

- Added `console/src/views/AgentPanelView.tsx` and
  `console/src/lib/agent-panel.ts`: one admin-only view per token/host at
  `?view=agent-panel`, with the navigation entry `nav.agent-panel` and icon
  `Bot` in `console/src/App.tsx`, and `'agent-panel'` in `NavSection` in
  `console/src/types.ts`.
- The view shows:
  - token selector and host selector;
  - identity: label, role, scopes, MCP profile, allowed groups, default session,
    created, expires, last activity and uses;
  - usage from `/api/costs` (`report.byToken`) and the R210 period budget from
    `/api/token-budgets` (tokens and USD usage, remaining amounts, progress
    bars, state, period, mode, warning threshold, reset);
  - pending out-of-band approvals for the selected token with Approve and
    Reject actions;
  - active tasks from the operator queue, active MCP streams for the selected
    token, Events subscriptions and recent deliveries, recent errors with a
    derived error code;
  - copyable host configuration for all 14 hosts documented in
    `console/docs/hosts/`: `claude-code`, `codex`, `cursor`, `vscode`,
    `windsurf`, `gemini-cli`, `copilot-cli`, `goose`, `inspector`,
    `claude-desktop`, `zed`, `continue`, `hermes`, `kiro`;
  - token creation (agent/admin role, scopes, profile; one-time raw token
    banner with Copy and Dismiss) and token revocation of the selected active
    token with inline confirmation.
- Existing routes only: `/api/access`, `/api/token-budgets`, `/api/costs`,
  `/api/consents/oob?all=1`, `/api/tasks?jobFilter=active&jobLimit=20`,
  `/api/mcp/sessions`, `/api/events/subscriptions`,
  `/api/events/deliveries?limit=10`, `/api/traces?status=error&limit=100`,
  `POST /api/tokens`, `DELETE /api/tokens/:id` and
  `POST /api/consents/oob/:id/decide`.
- Defensive parsers in `console/src/lib/agent-panel.ts` keep only safe display
  fields; raw tokens, secrets, digests, request payloads and extra fields never
  enter the view model. Host templates are OAuth-first and contain no token
  value: from the docs `/api/access` supplies `mcpHttpBaseUrl`, tokens supply
  the profile and the template contains the URL with `?profile=<profile>`; the
  fallback is an environment variable reference only.
- No new MCP tools, no server route changes, no dependency changes, no gate or
  test threshold changes, no version change (0.1.72), no `npm publish`, tag or
  force push. Facts stay 397 tools / 53 groups / 88 suites / 7 profiles.
- New i18n keys (122 entries: `nav.agent-panel`, `navShort.agent-panel` and
  `agentPanel.*`) in `console/scripts/i18n-base.json` and
  `console/scripts/i18n-de/part-r212.json`,
  `console/scripts/i18n-es/part-r212.json`,
  `console/scripts/i18n-fr/part-r212.json`,
  `console/scripts/i18n-uk/part-r212.json`; rebuilt
  `console/src/lib/locales/{pl,en,de,es,fr,uk}.ts` (7,795 keys, 0 gaps).
  The 8 themes are unchanged (Phosphor, Paper, Graphite, Sand, Nord, Contrast,
  Solarized, Pastel; Retro terminal remains in the theme set).

## Admin gate and route isolation

- `console/src/App.tsx` passes
  `isAdmin={session.role === 'admin' || session.scopes.includes('admin')}` to
  `AgentPanelView`. For a non-admin session the view renders only the
  `agentPanel.adminOnlyTitle` / `adminPanel.adminOnlyBody` notice and does not
  call any admin route.
- Browser check with a non-admin token (`nonadmin-proof`, scopes `traces:read`
  and `mcp:call`) at `?lang=en&view=agent-panel`: the `Admin only` notice is
  shown; Identity, Pending OOB approvals and Period budget sections are absent.
- Direct checks with the same non-admin token returned `403` for:
  `GET /api/token-budgets`, `GET /api/consents/oob?all=1`,
  `GET /api/mcp/sessions` and `POST /api/tokens`.

## Browser UI proof

Method: final source served by a fresh local proof console (`npm run dev`,
`PORT=3000`) with a temporary `AGENT_ENV_HOME` (`/tmp/r212-ui-home`), seeded
with an admin token, a selected agent token (`claude-code`) with a day period
budget (12,000 tokens / USD 3, warning 80%, enforce), a Persisted counter at
10,250 tokens and USD 1.93, two pending OOB approvals for that token plus one
for another token, two active task records, a live MCP Streamable HTTP session
for that token, one active Events webhook subscription with three delivery
attempts (two delivered, one failed), three error trace events with codes
(`TOKEN_BUDGET_EXCEEDED`, `INVALID_ARGUMENTS`, `UPSTREAM_TIMEOUT`), two OK trace
events, and a non-admin token for the gate check. Login used the operator
token `AGENT_ENV_UI_TOKEN`; `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1` and
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` enabled the OOB and Events sections.

- Matrix: 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) x 3 widths (`1024`,
  `1440`, `391` px) x 8 themes (`phosphor`, `paper`, `graphite`, `sand`,
  `nord`, `contrast`, `solarized`, `pastel`) = **144 checks**.
- axe-core (WCAG 2.0/2.1 A + AA): **0 violations** in all 144 checks. During
  the run one German approval-button accessible-name mismatch was found and
  fixed (`agentPanel.oob.approveAria` and `rejectAria` now start with the
  visible German verbs); the affected language was re-checked and the final
  full matrix passed with 0 violations.
- Horizontal overflow: **0 px** in all 144 checks
  (`document.documentElement.scrollWidth - clientWidth`).
- Missing translation keys (`agentPanel.` in DOM) and Polish guard strings
  (`Panel agenta`, `Tożsamość`, `Zużycie`, `Oczekujące`, `Odwołaj token`,
  `Utwórz token`, `Ostatnie błędy`, `Brak aktywnych`) were **absent** from
  `en`, `de`, `es`, `fr`, `uk` and present in `pl`.
- The selected token card shows a warning budget state (10,250 / 12,000 tokens,
  85.4%; USD 1.93 / 3.00), two pending OOB rows, two active tasks, one active
  MCP stream, Events subscription `task.finished` with deliveries 2 / 3
  (failed: 1), and three recent errors with codes; the host section renders the
  Codex TOML template with `[mcp_servers.mcp-aio]` and a `url = "..."`
  endpoint built from `/api/access` `mcpHttpBaseUrl` with `?profile=gateway`
  (the proof uses the local preview base URL), and the config path
  `~/.codex/config.toml`.
- Interactive checks in the cloud browser:
  - host selection to `codex` shows the TOML template; `Copy configuration`
    shows `Host configuration copied.`
  - keyboard Tab from `#agent-panel-new-label` moves to
    `#agent-panel-new-role` (native select, focus-visible ring).
  - creating `r212-ui-final` switches the token selector to
    `r212-ui-final · active`, shows the one-time banner with a 37-character
    `aenv_...` token, `Copy token` and `Dismiss`; Dismiss removes the banner
    and the raw token leaves the DOM.
  - revoking `r212-ui-final` shows `Token r212-ui-final was revoked.`, the
    option changes to `r212-ui-final · revoked`, and the selection moves to
    `claude-code · active`.
  - OOB Approve and Reject on the seeded rows show `Approval granted.` and
    `Approval rejected.` and leave the section empty for the selected token;
    the other token's approval is not shown.
- Earlier seeded approvals expired during the long proof session; they were
  refreshed with a future expiry before the Approve/Reject action check. The
  matrix and screenshots were captured while the seeded rows were pending.

## Screenshots

All screenshots are 1440 x 1100 unless noted, except the 391 px shot which is
391 x 1500. They were captured from the final UI with the proof seed data.

### Languages (1440 px, Phosphor)

- `console/docs/proof/r212/r212-en-1440.png`
- `console/docs/proof/r212/r212-pl-1440.png`
- `console/docs/proof/r212/r212-de-1440.png`
- `console/docs/proof/r212/r212-es-1440.png`
- `console/docs/proof/r212/r212-fr-1440.png`
- `console/docs/proof/r212/r212-uk-1440.png`

### Widths (English, Phosphor)

- `console/docs/proof/r212/r212-en-1024.png`
- `console/docs/proof/r212/r212-en-390.png`

### Themes (English, 1440 px)

- `console/docs/proof/r212/r212-theme-phosphor-1440.png`
- `console/docs/proof/r212/r212-theme-paper-1440.png`
- `console/docs/proof/r212/r212-theme-graphite-1440.png`
- `console/docs/proof/r212/r212-theme-sand-1440.png`
- `console/docs/proof/r212/r212-theme-nord-1440.png`
- `console/docs/proof/r212/r212-theme-contrast-1440.png`
- `console/docs/proof/r212/r212-theme-solarized-1440.png`
- `console/docs/proof/r212/r212-theme-pastel-1440.png`

The English 1440 and 391 screenshots were visually inspected: the header,
token selector, identity and budget cards, OOB table, host description and
focusable controls render without clipping or overlap at both widths.

## Files changed

- `console/src/views/AgentPanelView.tsx` (new)
- `console/src/lib/agent-panel.ts` (new)
- `console/src/App.tsx` (lazy view import, `Bot` icon, nav item, render gate)
- `console/src/types.ts` (`NavSection` adds `'agent-panel'`)
- `console/scripts/i18n-base.json`
- `console/scripts/i18n-de/part-r212.json` (new)
- `console/scripts/i18n-es/part-r212.json` (new)
- `console/scripts/i18n-fr/part-r212.json` (new)
- `console/scripts/i18n-uk/part-r212.json` (new)
- `console/src/lib/locales/{pl,en,de,es,fr,uk}.ts` (rebuilt)
- `console/docs/operator-runbook.md` (section 56)
- `console/CHANGELOG.md` (R212 entry under 0.1.72)
- `console/docs/proof/r212-agent-panel.md` (this proof) and
  `console/docs/proof/r212/*.png` (16 screenshots, added with `git add -f`
  because `console/docs/proof/` is ignored)

## Gates

All gates were run after the final changes:

- `npm run lint` in `console/`: exit 0.
- `npm run build` in `console/`: exit 0 (client and server builds).
- `npm run i18n:gate` in `console/`: exit 0 (107 UI files + server files,
  98 allowlisted texts, 4 allowlisted paths).
- full `npm test` in `console/`: exit 0 (88 suites).
- `npm run security:scan` in `console/`: exit 0 (`high=0 medium=74 files=294
  packages=394`).
- `npm test` in `agent-env-mcp-server/`: exit 0 (557 passed, 0 failed).
- `npm run check:facts` in root: exit 0 (0.1.72, 397 tools in 53 groups,
  88 suites, 7 profiles).
- `npm run verify:docs` in `agent-env-mcp-server/`: exit 0 (29 files; 170
  relative and repository links, 59 with anchors; 88 documented tools for 88
  registered; every cited path and number matches).
