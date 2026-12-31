# Proof P9: `/.well-known/*` answers JSON, not the console page

Captured on 2026-12-14 from the console server on this machine, not from the
deployed site: `AGENT_ENV_HOME=/tmp/p9-home PORT=5399 npx tsx server.ts` in
`console/`, version 0.1.60. There was no deploy in this stage (no Cloudflare
secrets), so the live host `https://your-server.example` still answers the old build.

## `/.well-known/oauth-protected-resource`

```
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=300
Content-Length: 100

{"error":"not_found","detail":"This server does not use OAuth. Send Authorization: Bearer <token>."}
```

## `/.well-known/oauth-authorization-server`

```
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=300
Content-Length: 100

{"error":"not_found","detail":"This server does not use OAuth. Send Authorization: Bearer <token>."}
```

## `/.well-known/mcp-server`

```
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=300
Content-Length: 103

{"name":"agent-env","version":"0.1.60","transport":"streamable-http","endpoint":"/mcp","auth":"bearer"}
```

## `/.well-known/mcp-registry-auth`

```
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=300
Content-Length: 78

{"serverName":"io.github/LukaszZAtos/agent-env-mcp-server","version":"0.1.60"}
```

## `/.well-known/security.txt`

```
HTTP/1.1 404 Not Found
Content-Type: application/json; charset=utf-8
Cache-Control: public, max-age=300
Content-Length: 21

{"error":"not_found"}
```

## The page still answers HTML

```
HTTP/1.1 200 OK
Content-Type: text/html
Cache-Control: no-cache
Content-Length: 1756

<!doctype html>
<html lang="pl" data-theme="phosphor" data-phosphor="orange" data-fx="on">
  <head>
    <script type="mo ...
```
