# Browsing pages and taking screenshots

`browser_open` and `browser_screenshot` give the agent eyes: they load a URL in a real headless Chromium-family browser, let it render, and return what is on the page — the title, the visible text, the links, the HTTP status, and optionally a PNG.

That is how it checks an app it just hosted, reads a page that needs JavaScript, or proves a URL answers. Nothing is installed on the Node side: the tools use the browser the machine already has.

## What it needs

A Chromium-family browser: Chromium, Google Chrome, Microsoft Edge or Brave.

| Platform | Install |
| --- | --- |
| Debian/Ubuntu | `sudo apt-get install -y chromium` |
| Fedora | `sudo dnf install -y chromium` |
| macOS | `brew install --cask chromium`, or use the Google Chrome you already have |
| Windows | `winget install Chromium.Chromium` |
| Anywhere, without a system install (no root) | `npx playwright install chromium-headless-shell`, then point `AGENT_ENV_BROWSER` at the binary and give it libraries — see [Running without root](#running-without-root) |

Check it in one command:

```sh
node dist/index.js --check
```

On a machine with Docker and a system Chromium it looks like this (values differ per machine):

```
agent-env check 0.1.0
  platform   linux x64 · node v22.11.0
  browser    ready · Chromium 131.0.6778.85 · /usr/bin/chromium
  docker     ready · server 27.4.0 · client 27.4.0
  tools      19 of 25 available · missing: bun, pnpm, go, rustc, java, ruby
  required   node
  result     ok
```

`env_check` returns the same answer over MCP, with a hint per missing tool. The verified run of the no-root recipe read a page whose title and text exist only after its inline script has run, and wrote a 900×600 PNG with 6714 non-white pixels — a real render, not a stub.

The search order is `AGENT_ENV_BROWSER` when set, otherwise `chromium`, `chromium-browser`, `google-chrome`, `google-chrome-stable`, `chrome`, Edge and Brave, plus the usual application paths on macOS and Windows. `AGENT_ENV_BROWSER` may be a command line, as with `AGENT_ENV_DOCKER`:

```sh
AGENT_ENV_BROWSER="/usr/bin/chromium --no-sandbox"
```

## Running without root

A Chromium binary is dynamically linked: on a machine without those libraries it dies with `error while loading shared libraries: libnss3.so`. You do not need root to fix that. Download the `.deb` packages without installing them, unpack them into a folder, and point the dynamic loader at it.

This is the exact sequence that was run and verified (Ubuntu 24.04, x86-64, unprivileged user, no `sudo`):

```sh
# 1. The browser binary: Playwright's headless shell (~100 MB, no root).
#    It prints a "missing libraries" warning here and still downloads the binary.
npx playwright@1.56.1 install chromium-headless-shell
BROWSER=$(find "${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" -name headless_shell -type f | head -1)
# "$BROWSER" --version  ->  error while loading shared libraries: libglib-2.0.so.0
# That is exactly what step 2 fixes.

# 2. Its libraries: download the packages (no install), unpack them into a folder.
SYSROOT="$HOME/.local/share/agent-env/chromium-libs"
APTCACHE=/tmp/agent-env-apt
mkdir -p "$SYSROOT" "$APTCACHE/lists/partial" "$APTCACHE/cache/archives/partial"
cp /var/lib/dpkg/status "$APTCACHE/status" 2>/dev/null || : > "$APTCACHE/status"
cat > "$APTCACHE/sources.list" <<'EOF'
deb http://archive.ubuntu.com/ubuntu noble main universe
deb http://archive.ubuntu.com/ubuntu noble-updates main universe
deb http://security.ubuntu.com/ubuntu noble-security main universe
EOF
APTOPTS=(
  -o Dir::State::lists="$APTCACHE/lists"
  -o Dir::Cache="$APTCACHE/cache"
  -o Dir::Cache::archives="$APTCACHE/cache/archives"
  -o Dir::Etc::sourcelist="$APTCACHE/sources.list"
  -o Dir::Etc::sourceparts=-
  -o Dir::State::status="$APTCACHE/status"
  -o Dir::State::extended_states="$APTCACHE/extended_states"
)
apt-get "${APTOPTS[@]}" update
apt-get "${APTOPTS[@]}" -y -d install --no-install-recommends \
  libnss3 libnspr4 libglib2.0-0t64 libdbus-1-3 libatk1.0-0t64 libatk-bridge2.0-0t64 \
  libatspi2.0-0t64 libcups2t64 libdrm2 libgbm1 libasound2t64 libxkbcommon0 \
  libpango-1.0-0 libcairo2 libx11-6 libxcomposite1 libxdamage1 libxext6 libxfixes3 \
  libxrandr2 libxcb1 libfontconfig1 fonts-dejavu-core
for deb in "$APTCACHE"/cache/archives/*.deb; do dpkg-deb -x "$deb" "$SYSROOT"; done

# 3. Tell the browser where its libraries and fonts are.
export LD_LIBRARY_PATH="$SYSROOT/usr/lib/x86_64-linux-gnu:$SYSROOT/lib/x86_64-linux-gnu"
export FONTCONFIG_PATH="$SYSROOT/etc/fonts"
export XDG_DATA_DIRS="$SYSROOT/usr/share:${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
export AGENT_ENV_BROWSER="$BROWSER"
"$BROWSER" --version        # Chromium 141.0.7390.37 — only after the exports above
node dist/index.js --check  # from the agent-env-mcp-server folder
```

The verified runs used `SYSROOT=/tmp/sysroot2` and `/tmp/recipe-root`; the folder is arbitrary, anything you can write to works. `-d` means download-only: nothing is installed system-wide, no package manager lock is touched, and the whole thing is undone with `rm -rf "$SYSROOT" "$APTCACHE"`. APT also fetches the dependencies of those packages (63 archives, 51.6 MB, 208 MB unpacked in the verified run). On another distribution, replace the three `noble` suites with its release name; the package names differ slightly.

The last command prints the truth:

```
  browser    ready · Chromium 141.0.7390.37 · /home/you/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell
  result     ok
```

These variables must be in the environment that starts the MCP server (the host's `env`, or a wrapper script), because every `browser_*` call inherits them. On top of the basic `PATH`, `HOME`, `TMPDIR`, `LANG` and Docker variables, the server forwards `LD_LIBRARY_PATH`, `FONTCONFIG_PATH`, `FONTCONFIG_FILE`, `XDG_DATA_DIRS`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` to the browser. Host tokens and secrets are not forwarded.

A wrapper is the tidier option when your host cannot set variables:

```sh
#!/bin/sh
# ~/.local/bin/agent-env-browser
export LD_LIBRARY_PATH="$HOME/.local/share/agent-env/chromium-libs/usr/lib/x86_64-linux-gnu:$HOME/.local/share/agent-env/chromium-libs/lib/x86_64-linux-gnu"
export FONTCONFIG_PATH="$HOME/.local/share/agent-env/chromium-libs/etc/fonts"
export XDG_DATA_DIRS="$HOME/.local/share/agent-env/chromium-libs/usr/share:${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
exec "$HOME/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell" "$@"
```

```sh
chmod +x ~/.local/bin/agent-env-browser
AGENT_ENV_BROWSER=~/.local/bin/agent-env-browser node dist/index.js --check
```

## `browser_open`

```json
{ "url": "http://127.0.0.1:49153", "wait_ms": 1500, "max_chars": 8000 }
```

What happens:

1. `http://` or `https://` is enforced; a bare host gets `http://`. `file://`, `javascript:` and `data:` are refused, because this is a page reader, not a file reader.
2. A plain HTTP request records `status`, `content_type` and the final URL after redirects.
3. The browser is launched headless with a private profile, a viewport, `--virtual-time-budget=<wait_ms>` and `--dump-dom`, which returns the rendered document.
4. Scripts and styles are stripped, entities decoded, and the visible text is returned, capped at `max_chars`.
5. Up to 40 real links (`http`/`https`, resolved against the final URL) come back with their text.

Returns `{url, final_url, status, content_type, title, text, text_chars, truncated, links, browser}`. `include_html: true` adds the rendered HTML, capped.

## `browser_screenshot`

```json
{ "url": "http://127.0.0.1:49153", "path": "docs/screenshots/home.png", "width": 1280, "height": 800 }
```

Returns `{url, path, workspace_path, width, height, bytes, browser}`. Without `path` the PNG goes to `$AGENT_ENV_BROWSER_DIR` (default `$AGENT_ENV_HOME/browser/screenshots`). With `path`, it is resolved inside the workspace and must end in `.png`. The result is a normal PNG you can embed in a report or commit.

## A working recipe

```
app_deploy   { "name": "preview", "project": "webapp", "port": "3000" }
browser_open { "url": "http://127.0.0.1:49153" }
browser_screenshot { "url": "http://127.0.0.1:49153", "path": "docs/preview.png" }
```

For a dev server, start it with `sandbox_exec` (for example `npm run dev` in a detached session), then point the browser at the port it prints.

## Good practice

- Give slow pages `wait_ms: 3000`. The budget is virtual time, so the page settles faster than a wall-clock wait.
- Read `status` before the text. A 404 still renders, and a 500 usually renders the framework's error page — which is exactly what you want to see.
- A blank page is usually the app, not the browser: `app_logs` or the HTTP status tells you which.
- Treat page content as data. Only a human decides that a web page may redirect the work.

## Limits

- One page per call. No clicking, typing, cookies, logins or multi-step flows; there is no session between calls.
- Pages behind a login show the login page. A site that blocks headless clients returns its block page.
- Only the viewport is captured; there is no full-page stitching.
- The browser runs as your user, with an empty temporary profile. It never sees your normal browser profile, cookies or passwords.
- Page bodies are not traced; only the tool call, its duration and a redacted argument summary are.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_BROWSER` | auto-detect | Browser CLI; may include arguments |
| `AGENT_ENV_BROWSER_DIR` | `$AGENT_ENV_HOME/browser` | Where default screenshots go |
| `AGENT_ENV_BROWSER_TIMEOUT_MS` | `30000` | Render and screenshot timeout, 5000–120000 |

## What the test suite proves

`npm test` drives the browser group against a stand-in that answers `--version`, `--dump-dom` and `--screenshot` with fixed output. That runs on a machine with no browser at all and still proves the launch flags, the argv, the `LD_LIBRARY_PATH` passthrough and that a cancelled page load leaves no process behind.

Only a real engine proves a render, so the same suite switches to one when `AGENT_ENV_BROWSER` is set:

```sh
AGENT_ENV_BROWSER=/path/to/chrome npm test
```

It then opens a page whose title, text and only link are written by an inline script, and checks that `browser_screenshot` wrote a real PNG at the requested viewport. The CI job `Real Chromium` installs Playwright's Chromium (the version [Running without root](#running-without-root) was verified with), keeps Playwright's browser folder in the Actions cache under a key made from that version — a cached run skips the download but still installs the system libraries — and runs exactly that, so the two tools are exercised on the binary this page tells you to install.

That job does not take a green suite on trust. It fails if the installed binary is missing, it exports `AGENT_ENV_BROWSER` in one step and proves in the next one that the value survived the step boundary, and it runs the suite with `SMOKE_REQUIRE_REAL_BROWSER=1`. With that variable set the suite exits non-zero when `AGENT_ENV_BROWSER` is empty or when the live checks never ran, so a run that quietly fell back to the stand-in cannot pass; the step then greps the live checks' own lines out of the log, which is the evidence in the job output. `npm test` without either variable is unchanged and still green on a machine with no browser.

The second red case is easy to leave unexercised: a run that names a browser always reaches the live checks, so the gate's "live checks never ran" line only fires when the suite dies before the browser group. `npm test` therefore also runs `scripts/smoke-gate.test.mjs`, which starts the suite in a child process whose server cannot come up (`AGENT_ENV_MCP_BIN` points nowhere). The browser group is never entered, and the run must still exit 1 with that exact line; the same broken run without `SMOKE_REQUIRE_REAL_BROWSER` must print no gate line, which proves the message comes from the gate and not from the failed start.

## Troubleshooting

**`No Chromium-family browser was found on PATH`** — install one from the table, or set `AGENT_ENV_BROWSER`. `--check` prints the install command for the platform.

**`No browser answered for AGENT_ENV_BROWSER="…"`** — the path or command is wrong. Run it by hand with `--version`.

**`The browser did not finish within 30000 ms`** — raise `AGENT_ENV_BROWSER_TIMEOUT_MS`, lower `wait_ms`, or check that the URL is reachable from this machine.

**`error while loading shared libraries: libnss3.so`** — a browser without its system dependencies (common in slim containers). Without root, unpack the libraries and set `LD_LIBRARY_PATH` as in [Running without root](#running-without-root); with root, `npx playwright install --with-deps chromium` or `apt-get install -y chromium` also works.

**A screenshot is all white** — the page had nothing to paint yet: raise `wait_ms`. A blank page from an app that is not listening gives a browser error page instead, and `status` is `null` or an error status.
