# Cloudflare Pages

`pages_deploy` publishes a built static site — HTML, CSS, JS, images — to Cloudflare Pages and returns its public address, `https://<project>.pages.dev`. It is the other host in this server: [`app_deploy`](apps.md) runs anything that needs a container and answers only while this machine is on; a Pages project is served by Cloudflare, for anyone, with the machine off.

The upload goes straight to Cloudflare's HTTP API. No `wrangler`, no Node build step, no Git repository.

## Credentials

Two values, from the environment or from the encrypted secret store (the store is the safer one: values are encrypted at rest and redacted from every result):

| Value | Environment | Secret name |
| --- | --- | --- |
| API token | `AGENT_ENV_CLOUDFLARE_TOKEN` | `cloudflare-api-token` |
| Account id | `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` | `cloudflare-account-id` |

- Create the token in the Cloudflare dashboard: **My Profile → API Tokens → Create Token**, with the **Cloudflare Pages: Edit** permission for the account. Account Settings: Read is useful for the account list but is not required here.
- The account id is the hex string in the dashboard URL, `dash.cloudflare.com/<account-id>`.
- The environment wins when both are set. `pages_list` and `pages_deploy` say which one is missing, by name, and how to set it.
- Neither value is ever returned by a tool, written into `pages.json`, put in a trace or printed in an error. An error message shows the account id as `{account}`.

```jsonc
// with the secret store; the value is encrypted and never shown again
{"name": "cloudflare-api-token", "value": "…"}
{"name": "cloudflare-account-id", "value": "…"}
```

## Quick start

1. Build the site. This server runs commands with `sandbox_exec`:

   ```jsonc
   {"command": "npm run build", "workdir": "workspace"}
   ```

2. Point `pages_deploy` at the folder the build wrote:

   ```jsonc
   {"directory": "dist", "project": "my-site"}
   ```

3. Open the returned `url`. A first deploy also creates the Pages project (on the branch you pass, default `main`):

   ```json
   {
     "project": "my-site",
     "url": "https://my-site.pages.dev",
     "deployment_url": "https://1a2b3c4d.my-site.pages.dev",
     "deployment_id": "b1f2…",
     "alias": "https://my-site.pages.dev",
     "environment": "production",
     "branch": "main",
     "project_created": true,
     "files": 42,
     "uploaded": 39,
     "cached": 0,
     "bytes": 1843200,
     "skipped": ["node_modules/", ".DS_Store", "_routes.json (only used with a Pages Function bundle)"],
     "stage": "deploy",
     "stage_status": "success",
     "warning": null
   }
   ```

`files` counts paths, `uploaded` counts the distinct contents sent and `cached` the distinct contents Cloudflare already had: three files with identical bytes go up once.

## What is uploaded

Every regular file under `directory`, with these rules:

| Path | What happens |
| --- | --- |
| `index.html` at the root | Served at `/`. Not required, but a folder without one is reported in `skipped` as a note — `/` will answer 404 |
| `_headers`, `_redirects` at the root | Sent as Cloudflare's configuration fields, not as assets |
| `_routes.json` at the root | Ignored: Cloudflare applies it only together with a Pages Function bundle, and this tool builds none |
| `_worker.js` at the root | **Refused.** This tool publishes static files and does not bundle a Pages Function; remove it or deploy that project with `npx wrangler pages deploy` |
| `node_modules/`, `.git/`, `.wrangler/`, `functions/` | Skipped, and listed in `skipped` |
| `.DS_Store` | Skipped |
| A symlink | Skipped: the upload never follows one out of the folder |
| A file over 25 MiB | Refused: that is Cloudflare's per-file ceiling |
| More than `AGENT_ENV_PAGES_MAX_FILES` files (default 2000) | Refused. Cloudflare accepts 20000; raise the variable if you need to |
| More than 100 MiB in total | Refused, so a deploy cannot read the machine out of memory |

Paths are read relative to `AGENT_ENV_WORKSPACE_DIR`; `..` and absolute paths are refused before anything is read.

## The upload itself

It follows the Direct Upload flow wrangler implements — six requests, in this order:

| # | Request | Auth |
| --- | --- | --- |
| 1 | `GET /accounts/{account}/pages/projects/{project}` (then `POST …/projects` when it is missing) | API token |
| 2 | `GET /accounts/{account}/pages/projects/{project}/upload-token` | API token |
| 3 | `POST /pages/assets/check-missing` with `{hashes}` — Cloudflare answers with the keys it does not have | upload JWT |
| 4 | `POST /pages/assets/upload` with a JSON array `[{key, value: base64, metadata: {contentType}, base64: true}]` | upload JWT |
| 5 | `POST /pages/assets/upsert-hashes` with `{hashes}` — every path's key, so the cache map stays complete | upload JWT |
| 6 | `POST /accounts/{account}/pages/projects/{project}/deployments` — multipart `manifest`, `branch`, `commit_message`, `_headers` and `_redirects` files | API token |

This is the shape wrangler sends today (`packages/wrangler/src/pages/upload.ts` and `api/pages/deploy.ts`), and the deployment request is the one in Cloudflare's OpenAPI schema for `POST /pages/projects/{project_name}/deployments` (`multipart/form-data`, `manifest` as `application/json`). Assets are uploaded in JSON batches of at most 200 files or 20 MiB, with the content type derived from the extension (`text/html`, `text/css`, `text/javascript`, `image/svg+xml`, …; `application/octet-stream` otherwise) so Cloudflare serves each file as itself. A cache check that cannot be read is not fatal: every file is uploaded instead, which is always correct and only slower.

The asset key is the part that is easy to get wrong and hard to notice:

```
blake3( base64(file bytes) + extension-without-the-dot ).hex().slice(0, 32)
```

Not a hash of the raw bytes, and not SHA-256. Cloudflare accepts any key it is given and then fails to serve the asset, so a hash computed differently uploads cleanly and every page 404s. This server uses the pure-JS `@noble/hashes` BLAKE3; `npm test` checks the official empty-input vector (`af1349b9…`) and the base64+extension formula.

The manifest maps absolute paths to keys, e.g. `{"/index.html": "e5e943…", "/assets/app.js": "9c02…"}`. `commit_message` is truncated to the 384 UTF-8 bytes Cloudflare keeps, exactly as wrangler does.

## URLs, branches and environments

- `url` is the project's stable address, `https://<project>.pages.dev` (Cloudflare's `subdomain` when the API reports one). It keeps answering across deploys.
- `deployment_url` is this deployment's own address, useful to check a build before it reaches the stable one.
- When the tool creates a project, `branch` (default `main`) becomes its production branch. A later deploy on that branch is `production`; a deploy on another branch is a `preview` deployment. The project's real production branch is read back from Cloudflare, so an existing project keeps its own.
- `alias` is Cloudflare's own `*.pages.dev` alias for the deployment when the API reports one.
- `wait_ms` (default 15000) is how long the tool waits for the deployment's `latest_stage`. The result carries `stage` (the stage name, usually `deploy`) and `stage_status` (`success`, `failure`, `active`, …). A deployment that has not reached `success` when the wait ends comes back with a `warning` and the stage Cloudflare reported.

## Managing projects

- `pages_list` reads the account from Cloudflare — projects created in the dashboard or by another machine appear too — and marks the ones this home deployed with the workspace folder they came from, read from `AGENT_ENV_PAGES_FILE` (default `$AGENT_ENV_HOME/pages.json`).
- `pages_remove {project, confirm: true}` deletes the project and its `pages.dev` address. `alreadyGone: true` means Cloudflare no longer had it; the local record is cleared either way. The files in the workspace are never touched.
- The dashboard's **Pages** tab (`agent-env-mcp --ui`) is the same calls through the same client: a deploy form, the project list with the folder each local deploy came from, a history panel per project, a rollback button behind a confirmation, and a delete button behind a confirmation. The API token and account id are never rendered, returned or traced; a deploy from the console goes through `POST /api/pages/deploy` (scope `apps:write`), the list through `GET /api/pages` (`apps:read`), the history through `GET /api/pages/{project}/deployments` (`apps:read`), the rollback through `POST /api/pages/{project}/rollback` (`apps:write`) and the delete through `DELETE /api/pages/{project}` (`apps:write`).
- A project connected to a Git repository is refused: Cloudflare does not accept Direct Upload deployments for those. Use the dashboard's Git integration for it, or pick another project name.

## Deployments and rollback

A published site is not finished work until a bad publish can be undone. Two tools cover the other half of a deploy.

**`pages_deployments {project}`** reads the newest deployments through `GET /accounts/{account}/pages/projects/{project}/deployments?page=1&per_page=10` — the endpoint `pages-deployment-get-deployments` in Cloudflare's OpenAPI schema. It returns at most 10, newest first:

```json
{
  "project": "my-site",
  "count": 2,
  "deployments": [
    {
      "id": "f64788e9-…",
      "shortId": "f64788e9",
      "url": "https://1a2b3c4d.my-site.pages.dev",
      "environment": "production",
      "createdAt": "2026-12-03T00:00:00Z",
      "stage": "deploy",
      "status": "success",
      "commitMessage": "fix the footer",
      "isSkipped": false
    }
  ]
}
```

`commitMessage` is `deployment_trigger.metadata.commit_message`, cut to 200 characters for the result; `isSkipped` is Cloudflare's `is_skipped`, true for a deployment it did not build. `stage` and `status` come from `latest_stage`, as everywhere else.

**`pages_rollback {project, deployment_id?, confirm: true, wait_ms?}`** moves production back through `POST …/deployments/{deployment_id}/rollback` (`pages-deployment-rollback-deployment`), with no request body — the deployment id is the whole request. Without `deployment_id` it lists the production deployments, skips the one currently live, and restores the newest one whose `latest_stage.status` is `success` and which was not skipped: that is what "undo the last publish" means. Cloudflare validates the target itself, so an id that does not exist comes back as its own `404` (`8000009`).

The result is `{project, url, deployment_url, deployment_id, rolled_back_to, environment, stage, stage_status, warning}`. `rolled_back_to` is the deployment that was restored; `deployment_id` is the new deployment Cloudflare recorded for it. The site keeps its URL, the newer deployment stays in the history, and rolling forward again is another `pages_rollback`. Confirmation is required because this changes what production serves; the files in the workspace are never touched.

Both tools need the same credentials as `pages_deploy`, and the token is masked exactly the same way. In the console, **history** on a project row lists the deployments and offers **roll back** on every older successful production deployment.

## Custom domains

A project answers on `<project>.pages.dev` from the first deploy. Serving it on your own hostname is a separate, explicit step — and the one most often missing between "it is published" and "it is live". Three tools cover it.

**`pages_domains {project}`** reads the attached domains through `GET …/pages/projects/{project}/domains` (`pages-domains-get-domains`), paged at the 25 Cloudflare allows per page:

```json
{
  "project": "my-site",
  "count": 1,
  "domains": [
    {
      "id": "dom_1",
      "name": "www.example.com",
      "status": "pending",
      "createdAt": "2026-12-03T00:00:00Z",
      "certificateAuthority": "lets_encrypt",
      "zoneTag": null,
      "validation": { "status": "pending", "method": "txt", "txtName": "_cf-custom-hostname.www.example.com", "txtValue": "…", "errorMessage": null },
      "verification": { "status": "pending", "errorMessage": null }
    }
  ]
}
```

`status` is Cloudflare's domain state: `initializing`, `pending`, `active`, `deactivated`, `blocked` or `error`. A domain serves only once it is `active`. `zoneTag` is present when the hostname belongs to a zone on this Cloudflare account, which means Cloudflare manages its DNS; otherwise `validation.txt_name` / `txt_value` name the TXT record the certificate authority is waiting for.

**`pages_domain_add {project, domain}`** attaches a hostname through `POST …/domains` (`pages-domains-add-domain`) with `{"name": "<hostname>"}`. The hostname is trimmed, lowercased and a scheme, path or trailing dot is dropped, so `https://WWW.Example.com/` becomes `www.example.com`; anything that is not a hostname is refused before a request is made. When Cloudflare manages the zone, the DNS record and certificate are handled and `dnsSetup` is `null`; otherwise the result carries `dnsSetup: {type: "CNAME", name, target}`, where `target` is the project's `pages.dev` host, and a `warning` that repeats it until the domain is `active`.

**`pages_domain_remove {project, domain, confirm: true}`** detaches the hostname through `DELETE …/domains/{domain_name}` (`pages-domains-delete-domain`). The project keeps its `pages.dev` address, deployments and files; only that hostname stops serving it. `alreadyGone: true` means Cloudflare no longer had the domain attached, which is still a success.

When the hostname is not in a zone on this account, the CNAME `dnsSetup` names can be created from the same token with [`dns_record_create`](dns.md#creating-a-record) — `{zone: "example.com", type: "CNAME", name: "www", content: "<project>.pages.dev"}` — and read back with `dns_records`; when a new deployment changes the target, `dns_record_update` changes the record in place. A hostname in a zone that is not on the account still has to be pointed at the Pages target at its own DNS provider.

Adding is a create and needs no confirmation; detaching changes what a public hostname serves, so it requires `confirm: true` in the tool and `?confirm=true` on the console's route. Both use the same credentials and the same masking as every other Pages call: the API token and account id never appear in a result, a trace or a log line. In the console, **domains** on a project row lists the hostnames, shows the state and the TXT record to create, and offers **detach** behind a confirmation.

## Cancellation

A cancelled `pages_deploy` or `pages_rollback` aborts the in-flight Cloudflare request and stops between upload batches. The call returns `cancelled: true` with a hint. Uploaded assets stay in the project cache, and a deployment may already exist on Cloudflare: run `pages_deployments` before publishing again, because Cloudflare continues what it already accepted even after this machine stops waiting. Details: [Cancellation and progress](tools.md#cancellation-and-progress).

## Errors

| Message | Cause and next step |
| --- | --- |
| `No Cloudflare API token…` | Set `AGENT_ENV_CLOUDFLARE_TOKEN` or store `cloudflare-api-token` |
| `No Cloudflare account id…` | Set `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` or store `cloudflare-account-id` |
| `Cloudflare answered 403 …` | The token lacks **Cloudflare Pages: Edit** for that account |
| `Cloudflare answered 400 … 8000000: Invalid manifest` | The manifest Cloudflare received was rejected; run `pages_deploy` again and read the code it reports |
| `… is connected to a Git repository` | Direct Upload is not available for Git-connected projects |
| `No folder at …` / `holds no files to upload` | `directory` is wrong or the build wrote nothing |
| `escapes …` | The path left the workspace |
| `_worker.js is a Pages Function` | Remove it, or deploy that project with wrangler |
| `"…" is not a hostname` | Pass the bare domain — `www.example.com`, no scheme, port or path |
| `Cloudflare answered 409 …` on a domain | That hostname is already attached to this or another project |

## What was tested

Cloudflare was not contacted by this repository's test suite: it has no account. What `npm test` proves, against a local stand-in for the API in `scripts/smoke.mjs`:

- the BLAKE3 empty-input vector and the base64+extension key formula;
- the six requests, in order, with the upload JWT on the cache check, the asset upload and `upsert-hashes`, and the API token on the rest;
- a JSON asset batch whose entries carry `base64: true`, the file's base64 bytes and its content type (`text/html` for the page);
- a multipart deployment body whose `manifest` maps `/index.html`, `/assets/app.js` and two identical files to their keys, without `_headers`/`_redirects` or anything under `node_modules/` as assets;
- that identical files are uploaded once, `upsert-hashes` lists every path's key, and a cache check precedes the upload;
- that `_headers` and `_redirects` travel as their own form fields, `branch`/`commit_message` arrive as sent, and `_routes.json` is not sent without a Functions bundle;
- that the deployment result is read from `latest_stage` and `aliases`, and that the returned `stage`, `stage_status` and `alias` match what Cloudflare answered;
- that a missing project is created once and a second deploy reuses it;
- that `_worker.js`, an empty folder, a path outside the workspace, a Git-connected project, a Cloudflare `400` with its code, and the file ceiling are each refused with their reason;
- that the token is absent from every result and from the server's stderr, including when it is read from the encrypted store;
- that `pages_list` reports the account's projects — paged at the 10 entries Cloudflare allows — and the folder behind the local one, and that `pages_remove` clears both the project and the record;
- that `pages_deployments` reads the history newest first, asks for Cloudflare's page size of 10, and reports each deployment's id, short id, environment, stage, status and commit label;
- that `pages_rollback` posts to `…/deployments/{id}/rollback` for the deployment it chose, defaults to the previous successful production deployment, restores an explicit id as given, refuses without `confirm: true` before any request, names the project when there is nothing earlier to restore, and surfaces Cloudflare's `404`/`8000009` for an unknown id;
- that the dashboard's Pages tab exists, and that `GET /api/pages`, `POST /api/pages/deploy`, `GET /api/pages/{project}/deployments`, `POST /api/pages/{project}/rollback`, `GET /api/pages/{project}/domains`, `POST /api/pages/{project}/domains`, `DELETE /api/pages/{project}/domains/{domain}` and `DELETE /api/pages/{project}` perform the same operations over HTTP, with the token absent from every response and from the trace log, a missing `directory` answered with a 400 that names the field, an unconfirmed rollback and an unconfirmed detach each answered with a 400;
- that `pages_domains` starts empty, reports an attached domain with its state, `zoneTag` and TXT validation record, and stops reporting it once detached;
- that `pages_domain_add` normalizes `https://WWW.Example.com/` to `www.example.com`, names the CNAME to create when Cloudflare does not manage the zone, refuses a value that is not a hostname before any request, and never returns the token;
- that `pages_domain_remove` requires `confirm: true` before any request, detaches the domain, reports `alreadyGone` on a second call, and leaves the project and its deployments alone.

The CNAME it names is created by the DNS tools, covered separately in [Cloudflare DNS](dns.md#what-was-tested).

The custom-domain shapes follow Cloudflare's OpenAPI operations `pages-domains-get-domains`, `pages-domains-add-domain`, `pages-domains-get-domain` and `pages-domains-delete-domain`: list paged at 25, add with a JSON `{name}`, delete with an empty result. A real domain cannot be activated without an account (Cloudflare has to issue the certificate and see the DNS record), so this repository proves the requests and the state it reports, not a live certificate.

The request shapes follow wrangler's Direct Upload implementation, whose key formula and endpoint list are quoted in [the wrangler source](https://github.com/cloudflare/workers-sdk) and in the Cloudflare API reference for [Create a Pages deployment](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/methods/create/). The first deploy against a real account is therefore the one thing this repository cannot show you; if it fails, the status and Cloudflare's error code are in the result.

## Security

- The token is read per call and kept in memory. It is not written to `pages.json`, a trace, a log line or any result.
- A token or account id kept in the secret store is redacted from every surface (`«redacted:cloudflare-api-token»`), because that is what the store does to every stored value.
- `pages_deploy`, `pages_rollback`, `pages_domain_add`, `pages_domain_remove` and `pages_remove` reach the network and change state: an agent with these tools can publish, roll back, attach or detach hostnames and delete sites. Give the API token only the permissions the account needs, and review a deploy the way you would review `git push`.
- Attaching a domain makes the project reachable at that hostname for anyone. The API token needs **Cloudflare Pages: Edit**; when the zone is on the same account, Cloudflare edits its DNS, so the token's Zone permissions on that account matter too.
- The files read are the folder you name, inside the workspace. Nothing else is uploaded.
