# Deploy tools (`deploy_*`)

Three tools read and change one thing: the console deployment on Cloudflare
Workers. A person always approves the change. `deploy_plan` only reads,
`deploy_run` needs `confirm: true` plus a fresh plan, and `deploy_status` reads
the history that `deploy_run` writes.

The group stays out of the 40-tool `coding` profile and uses the `net` glyph the
P8 icon set already ships.

| Tool | Writes | What it does |
| --- | --- | --- |
| `deploy_plan` | no | Branch, commit, three last commits, clean tree, the three versions, CI runs, `wrangler.jsonc` assets folder, which secrets are set, `wrangler deploy --dry-run` |
| `deploy_run` | yes | `npm run build` in the folder that produces the assets folder `wrangler.jsonc` uploads (the repository root for `./dist/client`), then `wrangler deploy`; needs `confirm: true` and a fresh plan |
| `deploy_status` | no | The last deploys and the version the live site answers now |

## Step 1: read the plan

```json
{ "name": "deploy_plan", "arguments": {} }
```

```json
{
  "planId": "dpl_m4x1_a8f3k2",
  "createdAt": "2026-12-14T18:02:11.000Z",
  "expiresAt": "2026-12-14T18:12:11.000Z",
  "repo": {
    "root": "/srv/mcp-aio",
    "isRepo": true,
    "branch": "main",
    "commit": "8306a127fdc9704ab34517c71f691db21177ea86",
    "shortCommit": "8306a12",
    "clean": true,
    "dirtyFiles": [],
    "recentCommits": [{ "hash": "8306a12", "subject": "feat(mcp): pull request tools" }]
  },
  "versions": { "console": "0.1.59", "facts": "0.1.59", "product": "0.1.59", "consistent": true, "expected": "0.1.59" },
  "ci": { "checked": true, "green": true, "runs": [{ "id": 49410833433, "name": "CI", "status": "completed", "conclusion": "success" }], "note": "2 run(s), all green." },
  "wrangler": { "path": "/srv/mcp-aio/wrangler.jsonc", "exists": true, "main": "src/worker/index.ts", "assetsDirectory": "./dist/client", "assetsSource": "deploy.json" },
  "secrets": { "CLOUDFLARE_API_TOKEN": true, "CLOUDFLARE_ACCOUNT_ID": true, "AGENV_UI_TOKEN": true },
  "dryRun": { "ran": true, "ok": true, "exitCode": 0, "summary": "Total Upload: 812.40 KiB / gzip: 210.11 KiB\nDry run: no changes were made" },
  "blocked": [],
  "recommendation": "Ready: call deploy_run with confirm: true and planId \"dpl_m4x1_a8f3k2\" within 10 minutes."
}
```

The plan names the block instead of guessing. A dirty tree gives:

```json
{ "blocked": [{ "code": "DIRTY_TREE", "detail": "2 file(s) not committed: notes.md, src/app.tsx" }] }
```

A wrangler file with no folder to upload gives `NO_ASSETS_DIRECTORY`.
`assets.directory` in `wrangler.jsonc` wins; when it is absent the tools read
`assetsDirectory` from `deploy.json`, the file the Cloudflare Vite plugin writes.

## Step 2: deploy

```json
{ "name": "deploy_run", "arguments": { "confirm": true, "planId": "dpl_m4x1_a8f3k2", "confirmedBy": "local" } }
```

```json
{
  "deployed": true,
  "deploymentId": "dep_9f3c1a7b",
  "url": "https://your-server.example",
  "commit": "8306a127fdc9704ab34517c71f691db21177ea86",
  "branch": "main",
  "version": "0.1.59",
  "confirmedBy": "local",
  "durationMs": 41230,
  "build": { "ok": true, "durationMs": 18900, "log": "vite v8.3.0 building for production...\ndist/client/index.html  1.24 kB" },
  "deploy": { "ok": true, "durationMs": 12100, "log": "Uploaded mcp-aio-console\nDeployment ID: dep_9f3c1a7b" },
  "historyFile": "/home/agent/.agent-env/deployments.jsonl"
}
```

`deploy_run` refuses, with a code, in these cases:

| Code | When |
| --- | --- |
| `CONFIRM_REQUIRED` | `confirm` is not `true` |
| `PLAN_REQUIRED` | `deploy_plan` was never called in this process |
| `PLAN_STALE` | the plan is older than 10 minutes (`AGENT_ENV_DEPLOY_PLAN_TTL_MS`) |
| `PLAN_COMMIT_MISMATCH` | the plan belongs to another commit, or `planId` is not the last plan |
| `DIRTY_TREE` | the working tree has uncommitted files; the message lists them |
| `CLOUDFLARE_TOKEN_MISSING` | `CLOUDFLARE_API_TOKEN` is not in the environment |
| `CLOUDFLARE_ACCOUNT_MISSING` | `CLOUDFLARE_ACCOUNT_ID` is not in the environment |
| `NO_WRANGLER_CONFIG` | no `wrangler.jsonc` |
| `NO_ASSETS_DIRECTORY` | neither `assets.directory` nor `deploy.json` names a folder |
| `BUILD_FAILED` | `npm run build` in `console/` exited non-zero |
| `DEPLOY_FAILED` | `wrangler deploy` exited non-zero |

The tool never passes `--force`, never deletes a deployment, never creates a tag
and never touches DNS or domains.

## Step 3: read the history and the live version

```json
{ "name": "deploy_status", "arguments": { "limit": 5 } }
```

```json
{
  "total": 3,
  "latest": { "at": "2026-12-14T18:03:02.000Z", "commit": "8306a12", "version": "0.1.59", "ok": true, "deploymentId": "dep_9f3c1a7b", "url": "https://your-server.example", "confirmedBy": "local" },
  "live": { "url": "https://your-server.example", "version": "0.1.58", "reachable": true, "note": "Version from /api/health." },
  "repoVersion": "0.1.59",
  "needsDeploy": true,
  "note": "The live site answers version 0.1.58 and the repository is at 0.1.59: it needs a deploy."
}
```

## Secrets

The three secrets come from the environment only:

| Name | Used for |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | `wrangler deploy`, Workers Scripts: Edit |
| `CLOUDFLARE_ACCOUNT_ID` | the account the Worker belongs to |
| `AGENV_UI_TOKEN` | the console UI token the Worker expects |

The answer says `true` or `false` for each name. A value never appears in an
answer, a hint, a log line, a trace or the history file. The wrangler process
receives the values in its environment, never on a command line.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_DEPLOY_URL` | `https://your-server.example` | the site `deploy_status` asks for its version |
| `AGENT_ENV_DEPLOYMENTS_FILE` | `$AGENT_ENV_HOME/deployments.jsonl` | the deploy history |
| `AGENT_ENV_WRANGLER_CONFIG` | `<repo>/wrangler.jsonc` | the file `wrangler deploy --config` reads |
| `AGENT_ENV_WRANGLER_CMD` | `npx --no-install wrangler` | the wrangler command, useful on Windows and in tests |
| `AGENT_ENV_DEPLOY_REPO_ROOT` | the workspace | the folder that holds `console/` and `wrangler.jsonc` |
| `AGENT_ENV_DEPLOY_PLAN_TTL_MS` | `600000` | how long a plan stays usable |
