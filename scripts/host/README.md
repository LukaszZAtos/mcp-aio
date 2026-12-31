# Console assets on a systemd host

This optional timer assumes a DynamicUser deployment with releases under
`/var/lib/private/mcp-aio-updates/versions`. Install from a trusted checkout
as root in this directory.

```sh
python3 -B -m unittest
install -Dm644 retain_assets.py /usr/local/lib/mcp-aio/retain_assets.py
install -m644 mcp-aio-assets.service mcp-aio-assets.timer /etc/systemd/system/
install -d -m755 /srv/mcp-aio-static/live/assets
systemctl daemon-reload
systemctl start mcp-aio-assets.service
systemctl enable --now mcp-aio-assets.timer
```

Keep the destination root-owned and writable only by root. The first run
copies the confirmed release. Prepopulate any older public chunks needed
by existing tabs before switching Caddy. Place this handler before proxying
the remaining requests. Keep the upstream fallback for new files between
activation and the next timer tick.

```caddyfile
@retainedChunks {
    method GET HEAD
    path /assets/*.js /assets/*.css
    file {
        root /srv/mcp-aio-static/live
    }
}
route @retainedChunks {
    header X-Content-Type-Options nosniff
    header Cache-Control "public, max-age=3600"
    header Referrer-Policy no-referrer
    header X-Frame-Options DENY
    header Content-Security-Policy "default-src 'none'; frame-ancestors 'none'"
    file_server {
        root /srv/mcp-aio-static/live
    }
}
```

Validate and reload Caddy. Check the timer with
`journalctl -u mcp-aio-assets.service`. Each minute the job reads currentSha
only when it matches lastSuccessSha. After seven days of absence a file
expires on the next successful sweep. A rollback resets that interval.
Conflicting bytes for a hashed name stop the sweep. Inspect both releases
before changing the cache. To revert, restore the former Caddy handler and
disable the timer with `systemctl disable --now mcp-aio-assets.timer`.

## Abandoned update staging directories

On a host with one supervisor and StateDirectory=mcp-aio-updates, install
the optional startup hook from this directory. It runs under the service
identity before a new build can start. Do not share that state directory
between supervisors.

```sh
python3 -B -m unittest
install -Dm644 prune_staging.py /usr/local/lib/mcp-aio/prune_staging.py
install -Dm644 prune-staging.conf /etc/systemd/system/mcp-aio.service.d/prune-staging.conf
systemctl daemon-reload
```

A forced termination can leave both tmp/SHA.tgz and tmp/SHA-src behind.
The hook only removes matching regular archive and directory pairs older
than 24 hours, excluding the current link target and all SHAs in state.json.
It skips symlinks and incomplete pairs. Cleanup failure does not block
startup. Running the script without arguments only counts eligible pairs.

## Hourly updates under systemd

`updater-catalog.mjs` is the supervisor that runs the console on
your-server.example. It is a bundled script, kept here so the host can be rebuilt.
Merging a change here does not change the host: install both files by hand.

On start it boots the last confirmed release, then checks `main`. After that it
checks at the configured interval. `green-release.mjs` picks the newest commit
whose latest `CI` run on `main` passed. Commits with a failed, running or
missing run are skipped, and the release never moves back to an older commit.
If GitHub does not answer, the running release stays. The log names the commit
that is waiting. Set `AGENT_ENV_AUTO_UPDATE_REQUIRE_CI=0` only to ship the tip
of `main` without waiting for CI. A new release is built in a staging
directory, probed, and started. If it does not become healthy, the previous
release is started again. The supervisor removes the in-process update schedule
from `server.ts` in each release. All other source files stay as in the commit.

It needs `AGENT_ENV_AUTO_UPDATE=1`, an absolute `AGENT_ENV_AUTO_UPDATE_DIR` and
`PORT`. Run it once with `--bootstrap` before the first start. To check
without waiting for the interval, restart the unit.

```sh
node --test green-release.test.mjs
install -Dm644 -t /opt/mcp-aio/supervisor updater-catalog.mjs green-release.mjs
systemctl restart mcp-aio
```

Point `WorkingDirectory` and `ExecStart` of the unit at the installed file.
