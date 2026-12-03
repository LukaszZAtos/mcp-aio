# Cloudflare DNS

`pages_domain_add` can put a Pages project on a custom hostname, but only a hostname inside a zone on the same Cloudflare account is wired up automatically. For every other domain it returns the CNAME to create:

```json
"dnsSetup": { "type": "CNAME", "name": "www.example.com", "target": "my-site.pages.dev" }
```

That left the last step to a human in a DNS panel. The four `dns_*` tools close it: an agent with the token can read the zones it can see, read a zone's records, create the CNAME and delete a record again.

They are ordinary Cloudflare DNS calls, not a second provider integration: the same account id and API token used for Pages, with two more permissions.

## Credentials

| Value | Environment | Secret name |
| --- | --- | --- |
| API token | `AGENT_ENV_CLOUDFLARE_TOKEN` | `cloudflare-api-token` |
| Account id | `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` | `cloudflare-account-id` |

- The token needs **Zone: Read** for `dns_zones` and `dns_records`, and **DNS: Edit** for `dns_record_create` and `dns_record_delete`. The Pages permission and these can live on one token.
- The environment wins over the secret store. A missing value is named by the error, with the variable to set.
- Neither value is returned, traced, logged or written into any file. The account id is shown as `{account}` inside an error path.
- `AGENT_ENV_CLOUDFLARE_API` points the client at another base (a proxy, a stand-in in the tests).

## Reading the zones

`dns_zones` calls `GET /zones` (`zones-get`) filtered to `account.id`, ordered by name and paged at the 50 Cloudflare allows:

```json
{
  "count": 1,
  "zones": [
    {
      "id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      "name": "example.com",
      "status": "active",
      "type": "full",
      "paused": false,
      "plan": "Free Website",
      "account": { "id": "…", "name": "Example" },
      "nameServers": ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"],
      "createdAt": "2026-01-02T00:00:00Z",
      "modifiedAt": "2026-01-02T00:00:00Z"
    }
  ],
  "hint": "Pass a zone name or id to dns_records, dns_record_create and dns_record_delete."
}
```

`status` is Cloudflare's zone state — `active`, `pending`, `moved`, `initializing`. A zone that is not active does not answer queries yet, whatever records it holds. `nameServers` are the ones the registrar has to point at.

A domain whose DNS is hosted somewhere else is **not** a zone here. The tool says so in `hint` instead of pretending: create the CNAME at that provider, with the `target` `pages_domain_add` named.

## Reading a zone's records

`dns_records {zone, name?, type?, limit?}` calls `GET /zones/{zone_id}/dns_records` (`dns-records-for-a-zone-list-dns-records`).

- `zone` is a zone **name** or its 32-character **id**. A name is looked up with `GET /zones?name=…`; an id with `GET /zones/{zone_id}`. A name that is not on the account is refused with a sentence naming `dns_zones`, not with an empty list.
- `name` is normalized before the request: `@` becomes the zone apex, `www` becomes `www.example.com`, and a full name has to end in the zone. Underscores are allowed — certificate validation records need them.
- `type` filters by record type.
- `limit` (default 200, maximum 500) bounds the result; Cloudflare's page size is 100.

```json
{
  "zone": { "id": "a1b2…", "name": "example.com" },
  "count": 1,
  "records": [
    {
      "id": "ffeeddccbbaa99887766554433221100",
      "type": "CNAME",
      "name": "www.example.com",
      "content": "example.com",
      "proxied": false,
      "proxiable": true,
      "ttl": 1,
      "priority": null,
      "comment": null,
      "tags": [],
      "createdAt": "2026-01-02T00:00:00Z",
      "modifiedAt": "2026-01-02T00:00:00Z"
    }
  ],
  "truncated": false
}
```

`ttl: 1` is Cloudflare's "automatic". `proxied` means Cloudflare answers with its proxy instead of the origin; `proxiable` says whether the type could be proxied at all. A record with a structured `data` map (SRV, CAA, HTTPS, …) is returned with `content: null` — read that one in the Cloudflare dashboard.

## Creating a record

`dns_record_create {zone, type, name, content, ttl?, proxied?, priority?, comment?}` calls `POST /zones/{zone_id}/dns_records` (`dns-records-for-a-zone-create-dns-record`).

Supported types are the ones whose value is a single `content` string: **A, AAAA, CNAME, TXT, MX, NS, PTR**. A type that needs a structured `data` map is refused here by name, before a request, with a pointer to the dashboard — better than a payload Cloudflare would reject.

Everything that can be checked locally is checked before the request:

| Field | Rule |
| --- | --- |
| `type` | One of the seven above; case-insensitive |
| `name` | `@` for the apex, a label (`www`) completed with the zone, or a full name inside the zone; at most 255 characters; underscores allowed |
| `content` | A needs an IPv4 address, AAAA an IPv6 address, CNAME/NS/PTR/MX a hostname, TXT any text; at most 2048 characters |
| `ttl` | `1` (automatic) or 60–86400 |
| `proxied` | Only A, AAAA and CNAME; a TXT record cannot be proxied |
| `priority` | Required for MX, 0–65535; lower is preferred |
| `comment` | Up to 100 characters stored with the record |

The Pages loop, end to end:

```jsonc
// 1. attach the hostname to the project
{"project": "my-site", "domain": "www.example.com"}

// 2. its answer names the record
//    dnsSetup: {type: "CNAME", name: "www.example.com", target: "my-site.pages.dev"}

// 3. create that record
{"zone": "example.com", "type": "CNAME", "name": "www", "content": "my-site.pages.dev", "proxied": true}

// 4. read the domain until Cloudflare has issued the certificate
{"project": "my-site"}   // pages_domains -> status: "active"
```

`proxied: true` is fine for a Pages custom domain; so is leaving it off. The result carries a `warning` reminding that the domain is live only when `pages_domains` says `active`, because the certificate is Cloudflare's step, not this tool's.

Creating needs no `confirm`: it adds a record and replaces nothing. Cloudflare refuses a CNAME on a name that already has an A/AAAA record, a second CNAME on the same name, and an NS record shared with another type; its status and error code come back unchanged.

## Deleting a record

`dns_record_delete {zone, record_id, confirm: true}` calls `DELETE /zones/{zone_id}/dns_records/{dns_record_id}` (`dns-records-for-a-zone-delete-dns-record`).

- Without `confirm: true` nothing is sent.
- `record_id` comes from `dns_records`.
- `alreadyGone: true` means Cloudflare no longer had the record; that is still a success, so a retry is not an error.
- Deleting the CNAME behind a Pages custom domain takes that hostname off the internet while the domain stays attached to the project. Detach it too with `pages_domain_remove` if it should not come back.

## The console

The **DNS** tab lists the zones the token can read, lets you pick one, and shows its records with type, name, content, TTL and proxy state.

- **add record** posts type, name, content, TTL and the proxied flag; the type list is the seven this client creates.
- **delete** asks for confirmation, then calls the route with `?confirm=true`.
- A token needs `dns:read` to open the tab and `dns:write` to add or delete. Neither route ever renders the API token or the account id.

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/dns/zones` | `dns:read` |
| GET | `/api/dns/zones/{zone}/records?name=&type=&limit=` | `dns:read` |
| POST | `/api/dns/zones/{zone}/records` | `dns:write` |
| DELETE | `/api/dns/zones/{zone}/records/{id}?confirm=true` | `dns:write` |

`POST` takes `{type, name, content, ttl?, proxied?, priority?, comment?}` and answers with the record Cloudflare stored. The delete route answers `400` without `?confirm=true`, before any Cloudflare call.

## Errors

| Message | Cause and next step |
| --- | --- |
| `No Cloudflare API token…` | Set `AGENT_ENV_CLOUDFLARE_TOKEN` or store `cloudflare-api-token`; the token needs Zone: Read and DNS: Edit |
| `No Cloudflare account id…` | Set `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` or store `cloudflare-account-id` |
| `Cloudflare answered 403 …` | The token lacks Zone: Read (or DNS: Edit for a write) for that account |
| `No zone named "…" on this Cloudflare account` | The domain's DNS is elsewhere, or the token cannot see the zone; `dns_zones` lists what it can |
| `"…" is not inside the zone …` | Pass `@`, a label, or a full name ending in the zone name |
| `"…" is not a record type this tool creates` | Use A, AAAA, CNAME, TXT, MX, NS or PTR; structured types belong in the dashboard |
| `An A record needs an IPv4 address…` | Check the value; the request was not sent |
| `An MX record needs priority…` | Add `priority` (0–65535) |
| `Only A, AAAA and CNAME records can be proxied…` | Leave `proxied` off for the other types |
| `ttl must be 1 … or between 60 and 86400` | Use 1 for automatic |
| `"…" is not a DNS record id` | Copy the id from `dns_records` |
| `Cloudflare answered 400 … 81044: Record not found` | Delete answers `alreadyGone` on a `404`; another `400` is Cloudflare's own rule, read its message |

## What was tested

No Cloudflare account is available to this repository, so no live record, certificate or propagation was observed. `npm test` runs against a local stand-in for the Cloudflare API in `scripts/smoke.mjs`, and proves:

- `dns_zones` asks with `account.id`, pages at Cloudflare's 50, and reports id, name, state, plan and nameservers;
- `dns_records` accepts a zone name (with a scheme and trailing slash stripped) and a 32-character zone id, sends `type` and the **complete** name as filters, and reports `ttl`, `proxied`, `proxiable` and `priority`;
- an unknown zone is refused with a sentence naming `dns_zones`, and no record request follows;
- `dns_record_create` completes `docs` to `docs.example.com`, lowercases a CNAME target, creates `@` at the zone apex, sends `ttl: 1` and omits `proxied` when it was not asked for;
- the SRV/data-map type, a non-IPv4 A record, an MX without priority, a proxied TXT record, a TTL of 30 and a name outside the zone are each refused **before any request** — the fake API's call count proves it;
- `dns_record_delete` refuses without `confirm: true` before any request, deletes by id with the zone resolved from either a name or an id, and reports `alreadyGone` on a second call;
- the token never appears in a result;
- the console's DNS tab and its four routes work over HTTP, the delete route answers `400` without `?confirm=true`, and a token minted with only `dns:read` can read records but gets `403` on a create.

The request shapes follow Cloudflare's OpenAPI operations `zones-get`, `zones-zone-details`, `dns-records-for-a-zone-list-dns-records`, `dns-records-for-a-zone-create-dns-record` and `dns-records-for-a-zone-delete-dns-record`, including `per_page` limits (50 for zones, 1–5 000 000 for records, of which this client asks 100) and the `content`/`priority` fields on create.

Not shown here: DNS propagation, a real certificate entering `active`, or the effect of a record on live traffic. Point a test domain at a zone, run `dns_record_create`, and read it back with `dig` if those matter.

## Limits

- **No zone lifecycle.** Creating a zone, changing nameservers, activation and DNSSEC belong to the Cloudflare dashboard and the registrar; these tools assume an active zone.
- **No bulk edits.** One record per call. There is no batch, no zone import and no update-in-place: to change a value, delete the record and create it again with the same name, or edit it in the dashboard.
- **No structured record types.** SRV, CAA, HTTPS, SVCB, TLSA and the other `data`-map records are read-only here; create them in the Cloudflare dashboard.
- **No propagation or certificate wait.** `dns_record_create` returns when Cloudflare has stored the record. Whether resolvers see it, and whether a Pages certificate has been issued, is answered by `dns_records` and `pages_domains` a moment later.
- **The token is the limit.** It can only see and change the zones its permissions allow, on the account id it is paired with.
