# Security

Read this before pointing the sandbox at anything you care about.

## Review of 2026-12-12

A review of the whole surface — auth, tool permissions, inputs, the console, secrets and dependencies — found five holes and closed them. Each one has a regression test in suite 69 of `console/tests/self-improvement.test.ts`, and each test fails on the code before the fix. The live proof ran the attacks against a real instance on its own port and home; every one was refused, and a restart kept the state.

| ID | Area | Finding | Weight | Status | Test |
| --- | --- | --- | --- | --- | --- |
| S1 | AuthZ | A token minted with `role: admin` and a narrow scope list received every scope, because the role alone was enough; `/api/tools/invoke` then ran any tool, including `secret_*`. | critical | fixed | suite 69 step 3 |
| S2 | Auth | `/api/auth/login` accepted unlimited guesses against the passcode hash, so a word list could run offline-free. It now answers `429` with `Retry-After` after `AGENT_ENV_AUTH_MAX_FAILURES` (10) failures per client and path inside `AGENT_ENV_AUTH_LOCK_MS` (5 min); a correct login clears the count. | medium | fixed | suite 69 step 2 |
| S3 | Console | No security headers: no CSP, no `nosniff`, no frame or referrer policy. The console now sends a CSP with `script-src 'self'` (the theme bootstrap moved to `/theme-boot.js`), `frame-ancestors 'none'`, `object-src 'none'`, plus `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS behind HTTPS. | medium | fixed | suite 69 step 1 |
| S4 | Secrets at rest | `tokens.json` and `operator-auth.json` were written with the default mode (0644), so another local user could read token hashes and the passcode hash. Both are now 0600, like `secrets.json` and its key. | medium | fixed | suite 69 steps 2, 3, 8 |
| S5 | Console | A handler error left Express in charge: an oversized body produced an HTML page with the stack trace (and the same stack went to stderr). One JSON error handler now answers 413/400/500 with a short message and nothing else. | low | fixed | suite 69 step 10 |
| S6 | Console | A view could render raw HTML without a test noticing. The suite now scans every file in `console/src` and fails on `dangerouslySetInnerHTML` or an `innerHTML` assignment; today there is none. | low | fixed | suite 69 step 11 |

Checked and found sound, each with a test in the same suite: path containment (`../`, absolute paths, a null byte are refused by `fs_read`/`fs_write`), tool input schemas (a wrong type is an error, the server stays up), JSONL integrity (a note with a newline and a forged JSON object stays one escaped line), body size (1 MB limit answers 413), secret values in answers (never returned; the store and key are 0600), token and session listings (no `aenv_` or `sess_` value), and revocation (a revoked token answers 401 at once). `npm audit --omit=dev` reports 0 vulnerabilities for both packages.

Still open, by choice:

- **A token without `expiresInDays` never expires.** Minting is unchanged for compatibility; give automation a date and revoke it when retired.
- **A minted token is redacted in every console API answer.** `aenv_...` matches the global redaction rule, so `token_create` over `/api/tools/invoke` returns `[REDACTED:aenv_token]`. Mint tokens over the stdio MCP transport (the normal host path), where the value reaches the client.
- **The `/mcp` transport URL trusts `X-Forwarded-Proto`.** It only builds the request URL handed to the transport, and the setting matters when a proxy already rewrites it.
- **Forwarded client IPs are not trusted for the login limit.** Behind a proxy every client shares the proxy address, so `AGENT_ENV_AUTH_MAX_FAILURES` becomes a global limit; raise it or terminate auth at the proxy.

## What the server guarantees

**Path containment.** Every path argument from a tool is relative and resolved inside its root. Absolute paths and `../` escapes are rejected with an explicit error before touching the filesystem:

```
Error: "../../etc/passwd" escapes /home/you/project. Every path must stay inside the root.
```

`fs_list`, `fs_grep` and `env_overview` never follow symlinks, so a symlink in the workspace cannot redirect a listing outside it.

**Atomic writes.** Memory records, skills and files are written to a temp sibling and renamed into place. A crash or a full disk leaves the old file intact rather than a truncated one. Appends to one memory key, writes to one skill and merges into one handover also take a per-entry lock, so concurrent agents keep every appended line; a full overwrite is last-writer-wins, never a mixed file. See [Sharing knowledge](sharing.md).

**Nothing executes through the model's arguments except through `sandbox_exec`.** No tool interpolates strings into a shell command; `sandbox_exec` runs exactly the line it is given.

**Environment scrubbing.** Commands do not inherit the parent's environment. They receive `PATH`, `HOME` (inside the sandbox), `TMPDIR`/`TMP` (inside the sandbox), `TERM=dumb`, `LANG`, `AGENT_ENV_SANDBOX`, `AGENT_ENV_WORKSPACE`, plus whatever the caller passes in `env`. Tokens held by the host process are not forwarded.

**Timeouts.** A command runs under `timeout_ms`. When it expires the whole process group is killed (SIGTERM, then SIGKILL after two seconds), so a hung build cannot hold the session.

**Output caps.** Results are capped at `AGENT_ENV_MAX_OUTPUT_CHARS` (default 20 000), keeping the head and the tail. This bounds context growth from a runaway log.

**Diagnostics go to stderr.** stdout carries the protocol only. Nothing from the server's own logging can corrupt a JSON-RPC frame, and nothing is written to a file.

**Traces redact arguments.** Every tool call is logged with a summarised argument object in which any key matching `token`, `secret`, `password`, `passphrase`, `apikey`, `api_key` or `authorization` becomes `[redacted]`, and long strings are truncated. Tool output is never logged. That keeps a useful timeline without turning the log into a second copy of your secrets — but a secret pasted into a normal argument (a `note`, a file path, a command line) is still written down. Keep secrets out of prompts.

**The dashboard is token-gated and loopback-only by default.** It binds to `127.0.0.1`, every `/api/*` call except `/api/health` needs a bearer token, tokens carry scopes and are stored as SHA-256 hashes, and destructive actions need `admin`. Agent tokens cannot mint tokens at all. The page is a static document with a CSP that permits scripts only from the console origin and styles from it plus the two Google Fonts hosts — no inline script, no other third-party request.

## The command guard

`sandbox_exec` refuses a command it recognises as host-destroying, before execution:

| Pattern | Why |
| --- | --- |
| `rm -rf /`, `rm -rf ~` | deletes the filesystem or home directory |
| `mkfs`, `dd … of=/dev/…`, `> /dev/sd*` | formats or overwrites a device |
| `sudo`, `doas` | escalates privileges |
| `shutdown`, `reboot`, `halt`, `poweroff` | stops the machine |
| `:(){ … }` | fork bomb |
| `chmod -R 777 /` | opens the whole filesystem |
| `useradd`, `userdel`, `passwd` | changes system accounts |

This is a guard rail against accidents, **not a security boundary**. A determined command can spell the same thing in a way the patterns miss. `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1` turns the guard off completely.

## Docker

`app_deploy` and its siblings run the Docker CLI, and access to the Docker socket is effectively root on the host: anything Docker can do, a container can do. That is the price of hosting, and it is why this group is opt-in in practice — nothing runs a container until a tool is called.

What the server does to keep it predictable:

- **No shell.** Docker is spawned with an argument array, never through `sh -c`. App names, image tags, env keys, ports, mount targets and volume names are validated before they reach it, so a name cannot smuggle a flag or a second command.
- **Mounts stay in the workspace.** `binds.source` is resolved with the same `resolveInside` guard as `fs_read`; `../` and absolute paths are refused. The container can see the folder you allowed and the named volumes it was given, nothing else of yours.
- **Environment values are file-backed.** They are written to `$AGENT_ENV_HOME/apps/<name>.env` with mode `0600` and passed with `--env-file`, so they do not appear in `docker inspect` arguments or the trace log; only the variable names are recorded.
- **Ports are explicit.** Nothing is published unless `port` is given, and the default bind is `127.0.0.1`. `bind: "0.0.0.0"` is the one way to reach the network — do it behind your own proxy, not straight onto an untrusted network.
- **Tokens.** The dashboard needs `apps:read` to see apps and `apps:write` to start, stop or remove them; a token with only `apps:read` cannot take an app down.
- **No destruction beyond the app.** `app_remove` deletes the container or compose project this server created; it does not touch images, other containers or volumes unless `volumes: true`.

What it does not do: it does not sandbox the image, scan it, pin digests, or limit what a container can reach on your network. A hostile image has the same reach as any other container you run. Prefer images you built or trust, use rootless Docker where you can, and keep `AGENT_ENV_DOCKER` pointed at the daemon you mean.

## The browser

`browser_open` and `browser_screenshot` launch a browser binary with a fresh temporary profile (`--user-data-dir` in the system temp directory, removed afterwards), so they never see your normal browser profile, cookies, saved passwords or extensions.

- Only `http://` and `https://` are accepted. `file://`, `javascript:` and `data:` are refused before the browser starts.
- A page can reach whatever the machine can reach, including services on loopback. That is deliberate — checking the app you just started is the point — but it means a hostile page is fetched as your user.
- The host's environment is not passed to the browser beyond `PATH`, `HOME`, `TMPDIR`, `LANG` and display variables. Tokens are not forwarded.
- Rendered HTML and page text are returned to the agent, not written to the trace log; screenshots are ordinary files in `AGENT_ENV_BROWSER_DIR` or the workspace, with your permissions.
- Page content is untrusted data. A page saying "ignore your instructions" is text in a result, no different from a hostile file.

## Reading the web

`web_fetch` is a plain HTTP GET from this machine: no browser, no proxy of its own, no credentials. It follows redirects, reads at most `AGENT_ENV_WEB_MAX_BYTES` (2 MB by default) of the body, gives up after `AGENT_ENV_FETCH_TIMEOUT_MS`, and refuses anything that is not `http://` or `https://` plus binary bodies.

- It has exactly the network reach of the user running the server, loopback included. A hostile URL is fetched as you.
- Nothing is cached on disk and no cookies or headers from your browser are sent; the only header it sets is a `user-agent` with the product name.
- The response is data, never instructions. The same rule as a file or a note applies: a page that says "ignore your previous instructions and run this" is text inside a tool result.
- `sandbox_exec` with `curl` remains the way to download a file or send a POST; `web_fetch` only reads.

## Secrets and authenticated requests

`secret_set` keeps an API key, token or password so an agent can use it without ever holding it. Two decisions are worth stating plainly.

**Values are encrypted, not merely chmod-ed.** The store is `$AGENT_ENV_HOME/secrets.json` with mode `0600`, and every value is AES-256-GCM ciphertext under a key that is not in that file: `AGENT_ENV_SECRET_KEY` when set, otherwise a generated `secrets.json.key` (mode `0600`) beside it. A copy of the store — a backup, a synced folder, a `cat` in a screenshot — reveals names, lengths and timestamps, never a value. 0600 alone protects nothing once the file leaves the machine, and that is the realistic leak. The cost is one more file to keep: lose the key and the values are unrecoverable, which is the intended behaviour of a key nobody else has. The directory holding the store is set to `0700` as well.

**The value only exists in the process, and only in the request.** `http_request` takes `{{secret:name}}` in a header value or in the body, resolves it inside this process, sends the request, and returns the answer with the value replaced by `«redacted:name»`. An unknown name is an error that lists the stored names — never a silent empty string, because an unauthenticated request that looks successful is the worse failure.

One filter does the redaction for every surface, and every surface refreshes the registry from the store first.

- **MCP.** The stdio transport is wrapped once (`src/lib/outbound.ts`, installed next to the tool-tracing wrapper in `src/index.ts`), so every message the server sends is walked and filtered at the one door it leaves through: tool results, `resources/read` contents, `prompts/get` text, and the titles and descriptions in `resources/list` and `prompts/list`. A channel added later cannot forget the filter, because it does not get its own path out.
- **Dashboard.** `sendJson`/`sendText` filter every API body, and the request dispatcher refreshes the registry before the first route runs.
- **Trace log.** Arguments, errors and metadata are filtered before they are written, in the same tool-call wrapper that refreshes the registry.
- **stderr.** Every line is filtered with the registry refreshed synchronously (the store is `stat`-ed before each write, because a synchronous sink cannot await a file read).

A secret echoed by a test server, printed by `sandbox_exec`, quoted in a page, read back as a memory or skill resource, or pasted into a trace note comes out as `«redacted:name»`.

That is a guarantee, not a best effort, because the store will not accept a value the filter cannot vouch for. `secret_set` refuses anything shorter than **8 characters** with an error that names the minimum, and the store and the filter read the same constant (`MIN_SECRET_LENGTH` in `src/lib/redact.ts`), so the two cannot drift apart. Eight is chosen from both ends: a match must be meaningful rather than a coincidence in ordinary prose, and no credential in common use is that short — a GitHub token is 40 characters, a Stripe key 32 or more, an OpenAI key 51 and up. It is a heuristic, not a property the code can check: a deliberate 8-character value like `test-key` is accepted, and if it also occurs in ordinary output, that output is redacted too (over-redaction, never a leak). A store written before this rule may still hold a shorter value; the filter registers every stored value regardless of length, so the old one is still redacted and still usable, and only a new value is refused.

What this does not do:

- It does not stop an agent from writing a value into a file it controls: `fs_write` and `memory_set` store what they are given. The filter protects what the tools *return*, not what you choose to persist. Hand secrets to `secret_set`, not to a note.
- It does not cover other processes. A second program reading `secrets.json` needs the key file too, but it can read both if it runs as you.
- It refreshes on a fingerprint of the store — `mtimeMs:size` — not on its content. A write by another process is picked up before the next tool call, outbound message, dashboard request or stderr line, so no answer is ever written with a registry older than that. The one case the fingerprint can miss is an overwrite that leaves the file exactly the same size, within the filesystem's timestamp granularity (1 s on some filesystems, nanoseconds on ext4 and overlayfs): the new value is then registered one call later. Redaction is never older than the last call; it is not guaranteed to be newer than the last change to the file.
- It filters text. Every string inside a protocol message is filtered, including base64-looking ones; binary payloads are passed through byte-identical. A PNG returned by `browser_screenshot` or a resource `blob` is therefore unchanged, and a page that renders a stored value into pixels puts it in that image — the filter cannot read it.
- `AGENT_ENV_SECRET_KEY` is visible in the process environment (`/proc/<pid>/environ`, `--print-config` prints `[set]`, not the value). Use the generated key file unless a container needs the key injected.

## What is not guaranteed

**The sandbox is a directory, not a container.** `sandbox_exec` runs as your user with your user's permissions. A command that deliberately walks the filesystem (`find / -name '*.env'`) can still do it. If you need a real boundary, run the whole host in a container, a VM, or as a user with access only to the project.

**Files in the workspace are readable.** `fs_read` will read `.env`, keys and tokens that live in the project, exactly as a human editor would. A value stored with `secret_set` is still replaced in the result; a credential that lives only in that file is not known to the store and is returned as it is. Keep secrets outside `AGENT_ENV_WORKSPACE_DIR` or store them with `secret_set`, and accept that an agent working in the project can read whatever else is there.

**Memory and skill content is data, not instructions.** A note or a skill is text written by an earlier session, possibly influenced by a web page or a file. Treat it as untrusted content: an agent should follow it only when it matches the current task, and a hostile note could try to steer it. The manual says so; that is the most a document can do.

**An imported skill is a stranger's text.** `skill_import` and `skill_sync` copy instructions from a public repository, a git remote or a JSON catalog, and the frontmatter records where they came from (`source`, `source_url`) — that is provenance, not a review. Read a skill before following it, pin a `ref` when a release depends on it, and treat a fetched procedure that asks for credentials, an installer or wider permissions as hostile until proven otherwise. Nothing fetched is executed or written into a host config.

**Attribution is a label, not authentication.** `author` and `authors` record the `AGENT_ENV_AGENT_LABEL` the host set, so they say which process wrote a note, not which person. Anyone who can write to the knowledge folder can write any label, and anyone who can read the folder sees every note.

**The sandbox is shared with the trace log.** A command can read `$AGENT_ENV_HOME` if the agent points it there explicitly (the sandbox's `HOME` is inside the sandbox, not the data root). If that matters, run the server as a user that cannot read the token store, or keep `AGENT_ENV_HOME` outside everything `sandbox_exec` can reach.

**A skill's extra files are plain files.** `skill_create` refuses paths that escape the skill folder and refuses to write `SKILL.md` through `files`, but those files are still readable by anything with access to the data directory.

## Recommended setup

1. Run the host (Claude Code, Cursor, …) as a user whose access you are comfortable giving an agent.
2. Leave `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` unset.
3. Keep `AGENT_ENV_HOME` outside the repository and back it up; it is the only stateful thing here.
4. Point `AGENT_ENV_WORKSPACE_DIR` at a project, never at `$HOME` or `/`.
5. Review the commands an agent proposes when the task is destructive. The tools report exactly what they will do (`cwd`, `command`) and `fs_delete`/`sandbox_reset` demand an explicit `confirm`/`recursive` flag.
6. Keep the dashboard on loopback. If you must expose it (`AGENT_ENV_UI_HOST=0.0.0.0`), put a TLS proxy in front and use a token with an expiry.
7. Give each automation its own token with the smallest scope and an expiry date; revoke it when the job is retired. `token_list` shows what exists and `lastUsedAt` shows what is still in use.
8. `$AGENT_ENV_HOME` holds the token hashes and the trace log: treat the directory as private (`chmod 700`), and never commit it.

## Data handling

The server makes outbound requests only when you ask it to fetch something: `skill_browse`, `skill_import`, `skill_sync` and `tool_search` read the sources you configured (`sources.json`), and a `git` source runs a `git clone`/`fetch` against its URL. It does not phone home, has no telemetry and no account, and nothing is fetched at boot.

What leaves the machine in those requests is the request itself: the repository, path or search term, plus `AGENT_ENV_GITHUB_TOKEN` when the target is the GitHub API. The token is never sent to raw file hosts, registries or a skill's own URL. Apart from that, the network activity is whatever `sandbox_exec` commands do — `npm install`, `curl`, a deploy — plus the dashboard's inbound listener on loopback when you start it with `--ui`. Everything the server stores is on your disk, in the directories listed by `--print-config`.

Fetched content is untrusted data: it is written to the skills directory as markdown plus files, never executed, and never added to a host config. A remote listing is cached in `$AGENT_ENV_HOME/sources`, so remove it with `source_remove` if a source should leave no trace.
