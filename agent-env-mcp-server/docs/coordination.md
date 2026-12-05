# Coordination: leases on tasks and mail between agents

Two agents sharing `AGENT_ENV_HOME` share a plan, a memory store and a skills
library. Sharing is only half of it: without a rule, both read the same `todo`
task, both start it, both report success. This page is the rule.

- **`task_claim`** takes one task for a while. A live lease blocks every other
  agent; an expired lease is free again.
- **`agent_inbox`** leaves another agent a short note, so a hand-off does not
  need a shared context window.

Both are plain files under `AGENT_ENV_HOME`, written under the same `mkdir` lock
as the memory store, so a change is atomic and a restart loses nothing.

## The lease

A lease is three fields on the task, not a separate table:

```json
{"id":"t_ab12cd","title":"Add the retry to the upload path","status":"doing",
 "agent":"planner",
 "lease":{"owner":"planner","sessionId":"s_mxaf6z11_e8c640","ttlMinutes":30,
          "claimedAt":"2026-12-05T13:00:37.463Z",
          "renewedAt":"2026-12-05T13:00:37.463Z",
          "expiresAt":"2026-12-05T13:30:37.463Z"}}
```

`task_claim` writes it:

```json
{"id":"t_ab12cd","ttl_minutes":30}
```

```json
{"status":"claimed","id":"t_ab12cd","task":{"…":"…","status":"doing","lease":{"owner":"planner","active":true,"expired":false,"secondsLeft":1799}},
 "lease":{"owner":"planner","active":true,"secondsLeft":1799},
 "counts":{"total":3,"todo":1,"doing":1,"done":1,"dropped":0,"open":2}}
```

The one rule that matters: **a claim never breaks a live lease.** A second
agent's claim is refused and names the holder and the expiry, and nothing is
written:

```
"Add the retry to the upload path" is leased by planner until 2026-12-05T13:30:37.463Z.
Nothing was changed. Work on another task, or claim this one again after the lease expires (1799s left).
```

| `status` | When |
| --- | --- |
| `claimed` | The task had no lease, or the previous one expired. |
| `renewed` | You already hold it: the expiry moved out, `claimedAt` stayed. |
| `took-over` | The previous lease had expired; `previous_owner` names who left it. |

**Renewing is claiming again.** A long job claims with a short TTL and renews
as it goes; that is what keeps a crashed session from holding work forever.

**Releasing** is `task_release`: the lease is cleared, and a task that was
`doing` goes back to `todo`. Releasing what nobody holds is a no-op
(`released: false`), so a retry after a timeout is safe. A non-holder cannot
release a live lease; once it has expired, anyone can clear it.

**Expiry is lazy.** Nothing runs a timer: `active` is computed from
`expiresAt` when a claim or a list reads the file. That is why a lease survives
a restart — the expiry is a timestamp, not a live process — and why the clock
that matters is the local clock of whoever reads it.

`task_list` returns the lease on every task, so the state is visible without a
second call:

```json
{"id":"t_ab12cd","title":"…","status":"doing",
 "lease":{"owner":"planner","expiresAt":"2026-12-05T13:30:37.463Z","active":true,"secondsLeft":1799}}
```

Claims are serialized by a lock on the tasks file, so two processes claiming
the same task at the same instant end with **exactly one** `claimed` and one
refusal. `t_ttl` accepts `0.01`–`1440` minutes; below a minute is for a test,
not for work.

Setting a task `done` or `dropped` with `task_update` also drops its lease: the
work is over, and the next agent should not have to wait.

## The inbox

One file (`AGENT_ENV_INBOX_FILE`, default `$AGENT_ENV_HOME/inbox.json`) holding
messages for every label. The agent label is the identity: `AGENT_ENV_AGENT_LABEL`
says who you are, and you can read only mail addressed to it.

```json
{"action":"send","to":"reviewer","subject":"migration done",
 "body":"Tests are green; take t_ab12cd — the lease is released."}
```

```json
{"sent":true,"message":{"id":"msg_ab12cd34ef","from":"planner","to":"reviewer",
 "subject":"migration done","body":"Tests are green; take t_ab12cd — the lease is released.",
 "sessionId":"s_mxaf6z11_e8c640","createdAt":"2026-12-05T13:02:11.002Z","readAt":null,"unread":true}}
```

Reading it, from the `reviewer` session:

```json
{"action":"list","status":"unread","limit":20}
```

```json
{"for":"reviewer","status":"unread","total":1,"unread":1,"count":1,
 "messages":[{"id":"msg_ab12cd34ef","from":"planner","subject":"migration done","unread":true,"…":"…"}]}
```

```json
{"action":"read","id":"msg_ab12cd34ef"}
```

```json
{"message":{"id":"msg_ab12cd34ef","readAt":"2026-12-05T13:02:40.511Z","unread":false,"…":"…"},"already_read":true}
```

- `status` filters the list: `unread` is the queue, `read` is the archive, `all`
  (the default) is both. `total` is the count after the filter; `unread` is the
  mailbox's unread count either way.
- **Isolation is enforced twice**: `list` reads only messages whose `to` is your
  label, and `read` refuses an id addressed to somebody else with "not addressed
  to". Naming another agent in `as` is refused outright, so a typo cannot turn
  into a leak. A sender cannot read back its own message through the inbox —
  the same label sees it only if it was addressed to itself.
- Messages are plain text in one JSON file, like memory notes: no secrets
  (`secret_set` values are not in the inbox), and nothing is encrypted.
- The newest 500 messages are kept; older ones are dropped.
- No delivery callback, no presence, no threads: an inbox is a queue with a
  `readAt`, not a chat. Two agents that need a conversation leave each other
  messages and read the plan.

## What the tests prove

`npm test` runs two server processes with the same `AGENT_ENV_HOME`:

- one claims a task, and the other's claim is refused with the holder's label
  and leaves the file untouched;
- the holder renews (the expiry moves out) and then releases (the task returns
  to `todo`); a non-holder's release is refused;
- a `0.02`-minute lease expires, reads back as inactive, and the other agent
  takes it over with `previous_owner: "planner"`;
- a fresh server process still sees the lease and the read message — the state
  is in the files, not in the process;
- two processes claim the same new task concurrently: exactly one wins, and the
  plan shows a single holder;
- the inbox delivers to the recipient only: the sender's own inbox stays empty,
  the recipient's `unread` list has one message, a sender's `read` is refused,
  marking it read flips `unread` 1 → 0 and `read` 0 → 1, and naming another
  label in `as` is refused.

## What is not here

- **No sessions view or Agents tab.** The roadmap wanted "which agents are
  running, on which workspace, since when". A lease answers *who holds this
  task*; the trace log answers *who was active* (`trace_query`). A live
  presence view would need heartbeats, and a stale heartbeat is exactly the
  problem a TTL lease already solves — so it is deferred rather than half-built.
- **No trace-based reclaim.** The roadmap mentioned reclaiming a lease whose
  owner stopped writing traces. Expiry is the rule instead: it is predictable,
  it needs no cross-store read, and a renewing agent keeps its lease. Reclaim on
  silence would punish an agent that is thinking rather than calling tools.
- **No push.** Nobody is woken by a message or a freed lease; the other agent
  sees it on its next `agent_inbox` or `task_list`.
- **No change notifications or dashboards in the console.** The Tasks tab shows
  the plan; the lease fields are in the JSON the API returns, not rendered as a
  column yet.
