import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { CloudflareDns } from '../dns/cloudflare.js'
import { describeError, fail, okJson } from '../lib/result.js'

export function registerDnsTools(server: McpServer, dns: CloudflareDns): void {
  server.registerTool(
    'dns_zones',
    {
      title: 'List the DNS zones on the Cloudflare account',
      description: `Read the zones this Cloudflare token can see: the domains whose DNS Cloudflare serves, with the id and name the record tools take.

Args: none.

Returns: JSON {count, zones: [{id, name, status, type, paused, plan, account: {id, name} | null, nameServers, createdAt, modifiedAt}], hint}.
status is Cloudflare's zone state (active, pending, moved, initializing). nameServers are the nameservers the registrar must point at; a zone that is not active does not answer queries yet. The list comes from Cloudflare itself, filtered to AGENT_ENV_CLOUDFLARE_ACCOUNT_ID.

Use it before dns_records: a record call takes the zone name (example.com) or its 32-character id. A domain whose DNS is hosted elsewhere is not a zone here — create the CNAME at that provider instead; pages_domain_add names the target.

Credentials: AGENT_ENV_CLOUDFLARE_TOKEN and AGENT_ENV_CLOUDFLARE_ACCOUNT_ID, or the encrypted secrets "cloudflare-api-token" and "cloudflare-account-id". The token needs "Zone: Read". Neither value is returned, traced or logged.

Errors: a missing token or account id; a non-2xx answer from Cloudflare with its status and code (403 means the token lacks Zone: Read).`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () => {
      try {
        return okJson(await dns.zones())
      } catch (error) {
        return fail(describeError(error), 'Store the token with secret_set, give it "Zone: Read", then call dns_zones again.')
      }
    },
  )

  server.registerTool(
    'dns_records',
    {
      title: 'List the DNS records of a zone',
      description: `Read a zone's DNS records — what a hostname resolves to, whether Cloudflare proxies it, and the id to delete.

Args:
  - zone (string): the zone's domain name (example.com) or its id from dns_zones.
  - name (string): optional exact name to read: "@" for the apex, a label ("www") or a full name ("www.example.com").
  - type (string): optional record type filter, e.g. "CNAME" or "TXT".
  - limit (number): 1-500, most records to return. Default 200.

Returns: JSON {zone: {id, name}, count, records: [{id, type, name, content, proxied, proxiable, ttl, priority, comment, tags, createdAt, modifiedAt}], truncated}.
ttl 1 means automatic. proxied is true when Cloudflare answers with its proxy instead of the origin. Records with a structured data map (SRV, CAA, HTTPS, …) appear with content null: read them in the Cloudflare dashboard.

This is also how the Pages custom-domain loop is checked: pages_domain_add returns dnsSetup {type: "CNAME", name, target}; after dns_record_create, read the zone here to see the record, then read pages_domains until the domain is active.

Errors: a missing token or account id; an unknown zone (the message says to run dns_zones); an invalid name; any non-2xx answer from Cloudflare with its status and code.`,
      inputSchema: z.object({
        zone: z.string().min(1).max(255).describe('Zone domain name or id'),
        name: z.string().min(1).max(255).optional().describe('Exact record name, "@" for the apex'),
        type: z.string().min(1).max(20).optional().describe('Record type filter, e.g. CNAME'),
        limit: z.number().int().min(1).max(500).optional().describe('Most records to return, default 200'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        return okJson(
          await dns.records({
            zone: args.zone,
            ...(args.name ? { name: args.name } : {}),
            ...(args.type ? { type: args.type } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
          }),
        )
      } catch (error) {
        return fail(describeError(error), 'Run dns_zones to see the zone names and ids this token can read.')
      }
    },
  )

  server.registerTool(
    'dns_record_create',
    {
      title: 'Create a DNS record in a Cloudflare zone',
      description: `Add one DNS record to a zone — most usefully the CNAME that puts a Cloudflare Pages project on a custom hostname.

Args:
  - zone (string): the zone's domain name or id from dns_zones.
  - type (string): A, AAAA, CNAME, TXT, MX, NS or PTR. A record whose value is a structured data map (SRV, CAA, HTTPS, …) is refused here and belongs in the Cloudflare dashboard.
  - name (string): "@" for the zone apex, a label ("www"), or a full name ("www.example.com"). A label is completed with the zone name.
  - content (string): the value. A and AAAA need an address of the right family; CNAME, NS, PTR and MX need a hostname; TXT takes any text.
  - ttl (number): 1 (automatic, the default) or 60-86400 seconds.
  - proxied (boolean): only A, AAAA and CNAME; true puts Cloudflare's proxy in front. A Pages custom domain is verified either way — a proxied CNAME is fine.
  - priority (number): 0-65535, required for MX; lower is preferred.
  - comment (string): up to 100 characters stored with the record.

Returns: JSON {zone: {id, name}, created: true, record, warning}. warning reminds you that a Pages hostname is active only once pages_domains reports it; the record is still created.

Nothing is confirmed: this creates a record and replaces nothing. Cloudflare refuses a CNAME on a name that already has an A/AAAA record, a second CNAME on the same name, and an NS record shared with another type — its error comes back with the status and code.

Credentials: the token needs "DNS: Edit" (and "Zone: Read") for the account. Neither the token nor the account id is ever returned.

Errors: an invalid type, name, content, ttl or priority (all checked before a request); an unknown zone; a missing token or account id; any non-2xx answer from Cloudflare.`,
      inputSchema: z.object({
        zone: z.string().min(1).max(255).describe('Zone domain name or id'),
        type: z.string().min(1).max(20).describe('A, AAAA, CNAME, TXT, MX, NS or PTR'),
        name: z.string().min(1).max(255).describe('Record name: "@", "www" or a full name'),
        content: z.string().min(1).max(2048).describe('The record value'),
        ttl: z.number().int().min(1).max(86_400).optional().describe('1 for automatic, or 60-86400 seconds'),
        proxied: z.boolean().optional().describe('Proxy through Cloudflare (A, AAAA, CNAME only)'),
        priority: z.number().int().min(0).max(65_535).optional().describe('MX priority, lower is preferred'),
        comment: z.string().max(100).optional().describe('Note stored with the record'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const result = await dns.create({
          zone: args.zone,
          type: args.type,
          name: args.name,
          content: args.content,
          ...(args.ttl !== undefined ? { ttl: args.ttl } : {}),
          ...(args.proxied !== undefined ? { proxied: args.proxied } : {}),
          ...(args.priority !== undefined ? { priority: args.priority } : {}),
          ...(args.comment ? { comment: args.comment } : {}),
        })
        return okJson({
          ...result,
          hint: `Read it with dns_records {zone: "${result.zone.name}", name: "${result.record.name}"} · remove it with dns_record_delete {zone: "${result.zone.name}", record_id: "${result.record.id}", confirm: true}`,
        })
      } catch (error) {
        return fail(describeError(error), 'Run dns_zones for the zone name, and check the record type and value the error names.')
      }
    },
  )

  server.registerTool(
    'dns_record_update',
    {
      title: 'Change an existing DNS record',
      description: `Change one field or several of a record that already exists — point a hostname somewhere else, change its TTL, turn the proxy on, or change its type.

Args:
  - zone (string): the zone's domain name or id from dns_zones.
  - record_id (string): the record id, as dns_records shows it.
  - confirm (boolean): must be true. This changes what the record answers with.
  - type (string): a new type: A, AAAA, CNAME, TXT, MX, NS or PTR.
  - name (string): a new name: "@" for the apex, a label ("www") completed with the zone, or a full name inside it.
  - content (string): a new value; the same rules as dns_record_create (IPv4 for A, IPv6 for AAAA, a hostname for CNAME/NS/PTR/MX, text for TXT).
  - ttl (number): 1 (automatic) or 60-86400 seconds.
  - proxied (boolean): only A, AAAA and CNAME.
  - priority (number): 0-65535, the MX preference. Required when type changes to MX.
  - comment (string): up to 100 characters stored with the record.

Returns: JSON {zone: {id, name}, updated: true, record, changed, warning}. changed lists the fields that were sent — an argument you leave out keeps its current value, so a TTL or proxy flag is never reset by accident. warning reminds that a Pages hostname is live only once pages_domains reports it.

The tool reads the record first with GET …/dns_records/{id} so it can validate against the record's current type, then sends PATCH /zones/{zone_id}/dns_records/{dns_record_id} (Cloudflare's dns-records-for-a-zone-patch-dns-record) with only the fields you named. All the checks from dns_record_create run before any request: the type list, the name rules, the value for that type, the TTL range, proxy on A/AAAA/CNAME only, and priority on MX. A record of a type this tool does not edit (SRV, CAA, HTTPS, …) is refused by name unless you give it one of the supported types.

A CNAME cannot share a name with an A/AAAA record and an NS record cannot share a name with anything; Cloudflare's own error comes back with its status and code.

Credentials: the token needs "DNS: Edit" (and "Zone: Read") for the account. Neither the token nor the account id is ever returned.

Errors: confirm missing or false; nothing to change; an invalid record id, type, name, content, ttl, priority or proxy flag (all before any request); an unknown zone or record; a missing token or account id; any non-2xx answer from Cloudflare.`,
      inputSchema: z.object({
        zone: z.string().min(1).max(255).describe('Zone domain name or id'),
        record_id: z.string().min(1).max(64).describe('DNS record id from dns_records'),
        confirm: z.boolean().describe('Must be true'),
        type: z.string().min(1).max(20).optional().describe('New type: A, AAAA, CNAME, TXT, MX, NS or PTR'),
        name: z.string().min(1).max(255).optional().describe('New name: "@", "www" or a full name'),
        content: z.string().min(1).max(2048).optional().describe('New record value'),
        ttl: z.number().int().min(1).max(86_400).optional().describe('1 for automatic, or 60-86400 seconds'),
        proxied: z.boolean().optional().describe('Proxy through Cloudflare (A, AAAA, CNAME only)'),
        priority: z.number().int().min(0).max(65_535).optional().describe('MX preference, lower is preferred'),
        comment: z.string().max(100).optional().describe('Note stored with the record'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to change the DNS record: whatever it points at starts resolving differently.')
      try {
        const result = await dns.update({
          zone: args.zone,
          recordId: args.record_id,
          ...(args.type !== undefined ? { type: args.type } : {}),
          ...(args.name !== undefined ? { name: args.name } : {}),
          ...(args.content !== undefined ? { content: args.content } : {}),
          ...(args.ttl !== undefined ? { ttl: args.ttl } : {}),
          ...(args.proxied !== undefined ? { proxied: args.proxied } : {}),
          ...(args.priority !== undefined ? { priority: args.priority } : {}),
          ...(args.comment !== undefined ? { comment: args.comment } : {}),
        })
        return okJson({
          ...result,
          hint: `Read it with dns_records {zone: "${result.zone.name}", name: "${result.record.name}"} · delete it with dns_record_delete {zone: "${result.zone.name}", record_id: "${result.record.id}", confirm: true}`,
        })
      } catch (error) {
        return fail(describeError(error), 'Run dns_records for the record id and its current type, then pass only the fields to change.')
      }
    },
  )

  server.registerTool(
    'dns_record_delete',
    {
      title: 'Delete a DNS record from a Cloudflare zone',
      description: `Remove one DNS record by id. Whatever it pointed at stops resolving — a hostname, a mail route, a verification entry.

Args:
  - zone (string): the zone's domain name or id from dns_zones.
  - record_id (string): the record id, as dns_records shows it.
  - confirm (boolean): must be true.

Returns: JSON {removed: true, zone: {id, name}, recordId, alreadyGone}. alreadyGone is true when Cloudflare no longer had the record, which is still a success.

Removing the CNAME that serves a Pages custom domain takes that hostname off the internet while the domain stays attached to the project (detach it with pages_domain_remove as well). The zone, its other records and the files in the workspace are untouched.

Errors: confirm missing or false; an id that cannot be a record id; an unknown zone; a missing token or account id; any non-2xx answer other than 404.`,
      inputSchema: z.object({
        zone: z.string().min(1).max(255).describe('Zone domain name or id'),
        record_id: z.string().min(1).max(64).describe('DNS record id from dns_records'),
        confirm: z.boolean().describe('Must be true'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      if (!args.confirm) return fail('Pass confirm: true to delete the DNS record: whatever it points at stops resolving.')
      try {
        return okJson(await dns.remove(args.zone, args.record_id, args.confirm))
      } catch (error) {
        return fail(describeError(error), 'List the zone with dns_records and pass record_id of the record to remove.')
      }
    },
  )
}
