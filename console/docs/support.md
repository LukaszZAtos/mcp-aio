# Support bundle

`npx agent-env-mcp-server support` builds one local file that you can attach to
a problem report. When something is wrong, run `doctor` first, then `support`.

```sh
npx agent-env-mcp-server support                  # tar.gz on stdout, summary on stderr
npx agent-env-mcp-server support --out support.tar.gz
npx agent-env-mcp-server support --out support.tar.gz --yes
```

The output is always one `tar.gz` archive. Extract it with
`tar -xzf support.tar.gz`.

## What goes into the archive

| Entry | Contents |
| --- | --- |
| `README.txt` | What the archive is, how it was created, the file list and what the secret scan replaces. |
| `system.json` | Server version, Node version, OS platform/release/arch/type, tool count, group count and names, client profiles, and the list of log files used (with scanned names). |
| `doctor.json` | The result of `doctor --json`, with the same `ok`, `exitCode`, `checks`, `state` and `next` fields. |
| `state-files.json` | Every state file in `AGENT_ENV_HOME` with its kind, size in bytes, schema version, target version and migration action. File contents are not included. |
| `logs.txt` | The last 200 log lines from local log files (`*.log` under the home, files under `logs/`, and `AGENT_ENV_LOG_FILE` when set). Empty when there are no logs. |
| `config.json` | Resolved configuration and relevant environment overrides, after the secret scan. |

## Secret scan

Every string, object key, file name and JSON payload passes through a local
scan before the archive is written. Sensitive values are replaced with a
`sha256:<hex>` digest; raw values are not stored:

- tokens and keys with known shapes: `aenv_` tokens, OpenAI and Anthropic
  `sk-` keys, GitHub `ghp_`/`github_pat_` tokens, AWS `AKIA` keys, Google
  `AIza` keys, Slack `xox*` tokens;
- `Bearer` and `Basic` authorization values;
- `api_key=...`, `token: ...`, `secret=...`, `password=...` and similar
  key/value pairs in logs and text;
- fields named like secrets in configuration and environment overrides
  (`secretKey`, `uiToken`, `githubToken`, `cloudflareToken`, `OPENAI_API_KEY`
  and similar), including the whole value;
- private network addresses: `10.0.0.0/8`, `172.16.0.0/12`,
  `192.168.0.0/16`, `169.254.0.0/16`, loopback and private IPv6;
- secrets inside state file names, log file names and other paths.

State file contents are never put in the archive, only metadata. The README
inside the archive states what was redacted.

## Output and exit codes

- Before writing, the command prints the archive entry list to stderr with the
  size of each entry in bytes, and the archive size. With `--out <file>` it then
  writes the file. Without `--out` the binary tar.gz goes to stdout, so the
  summary always goes to stderr and never corrupts the stream.
- `--out <file>` writes the archive to that path (creating parent folders).
- `--yes` skips the summary; stdout or `--out` still receives the archive.
- Exit `0` means the archive was built and written. Exit `1` means a local
  error (for example a bad argument or an unwritable path), with a short
  message and no stack trace.

## Privacy

Support makes no upload, opens no support ticket and sends no telemetry. It
sends nothing anywhere. `doctor --json` only probes the configured local
`/mcp` endpoint (the same check `doctor` runs). The archive exists only in
memory, on stdout, or in the file named by `--out`.

## Tests

`agent-env-mcp-server/scripts/support-cli.test.mjs` runs in `npm test` in the
package, offline:

- a prepared home with fake secrets in a token, an API key in configuration
  and logs, a private address, a key/value log line and a secret inside a
  skill folder name; the archive has exactly the six entries above, the
  summary lists every item with a byte size, the last 200 log lines are kept,
  and every raw secret is absent while its `sha256:` digest is present;
- `--out` writes the archive with an empty stdout, prints the summary unless
  `--yes` is passed, and `--yes` skips it for both file and stdout output;
- stdout without `--out` is a readable gzip/tar stream;
- an empty state directory still builds a valid archive with an empty state
  list and empty logs.
