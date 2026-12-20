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
