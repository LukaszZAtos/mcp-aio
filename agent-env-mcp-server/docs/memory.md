# Memory at scale: ranking, archives and the benchmark

A memory store starts small and ends up holding everything a project learned.
This page is about the two questions that shows up: *which note do I read?* and
*how do I move the store somewhere else?* — plus the numbers that say what it
costs.

## Ranking

`memory_search` does not return a list of matches; it ranks them. Every word of
the query has to match the same note somewhere, and each match adds to a score:

| What matched | Points |
| --- | --- |
| The key, exactly | 100 |
| The key starts with the word | 30 |
| The key contains the word | 20 |
| A tag is the word, exactly | 25 |
| A tag contains the word | 12 |
| The body contains the word | 8, plus 2 when it lands in the first 120 characters |
| An author label contains the word | 3 |

The points are summed over the query's words, and the newest note wins a tie.
So `deploy backoff` finds the note that says both, and `deploy kubernetes`
returns nothing — a two-word query does not degrade into "either word".

A hit carries a **snippet**, not the note: a window around the first match of at
most 200 characters with `…` where it was cut. `matched` says which parts of the
record the words landed in (`key`, `tag`, `value`, `author`), so a caller can
tell "this note is *about* the topic" from "this note *mentions* it".

```json
{"total":2,"count":2,"offset":0,"query":"alpha/release",
 "hits":[
   {"key":"alpha/release","tags":["ops","release"],"author":"planner",
    "updatedAt":"2026-12-05T12:40:01.120Z","score":125,
    "matched":["key","tag"],"snippet":"release runbook: step step step …"},
   {"key":"notes/rollout","tags":["ops"],"author":"planner",
    "updatedAt":"2026-12-05T12:40:01.118Z","score":8,
    "matched":["value"],"snippet":"Deploy the worker first, then flip the flag; retry backoff is 30 s and …"}
 ]}
```

Read the winner with `memory_get`; that is the only call that returns a value
whole.

## Export and import

`memory_export` writes one `.tar.gz` into the workspace — `manifest.json` plus
one JSON file per note under `notes/`:

```json
{"path":"backups/memory-2026-12-05.tar.gz"}
```

```json
{"exported":true,"path":"backups/memory-2026-12-05.tar.gz",
 "absolute_path":"/work/app/backups/memory-2026-12-05.tar.gz","bytes":8124,
 "notes":37,
 "manifest":{"format":"agent-env-memory","version":1,
   "createdAt":"2026-12-05T12:44:10.004Z","notes":37,
   "source":"/home/you/.agent-env/memory","tool":"agent-env 0.2.0"}}
```

It is a real tarball, not a private format:

```sh
tar -tzf backups/memory-2026-12-05.tar.gz     # manifest.json, notes/…
tar -xzf backups/memory-2026-12-05.tar.gz      # a folder of JSON files
```

`memory_import` reads it back into whatever memory directory the current server
uses:

```json
{"path":"backups/memory-2026-12-05.tar.gz","overwrite":false}
```

```json
{"imported":35,"skipped":2,"overwritten":0,"invalid":0,"total":37,
 "directory":"/home/you/.agent-env/memory",
 "manifest":{"format":"agent-env-memory","version":1,"notes":37,"…":"…"}}
```

- **The key is the identity**, not the file name: an archive from another
  machine or another home imports the same way, and a key whose slug would
  collide gets the same hashed suffix it would get from `memory_set`.
- **Existing notes are kept** unless `overwrite: true`. There is no merge of two
  values — replacing is explicit.
- **One bad note does not abort the import**: it is counted as `invalid`.
- The manifest's `format` and `version` are checked first, so a `.tar.gz` that
  is not a memory archive is refused with the reason instead of half-imported.
- The archive is plain text inside. Treat it like the memory directory itself:
  no commits, no public buckets. Values stored with `secret_set` are *not* in
  the memory directory, so a memory export never contains a secret.

## The benchmark

```sh
npm run bench:memory          # 10 000 notes, 30 searches
npm run bench:memory -- 1000  # a smaller store
```

The fixture is written into a temporary directory and removed afterwards, so it
never touches real memory. It goes through `MemoryStore.search`, the same path
the tool uses.

Measured on the development machine used for this release (Linux x86-64, Node
24, ext4, 32 concurrent reads):

| Notes | p50 | p95 | Searches/sec |
| --- | --- | --- | --- |
| 1 000 | 97 ms | 163 ms | 10.1 |
| 10 000 | 1 010 ms | 1 153 ms | 1.0 |

What that means in practice:

- Up to about a thousand notes a search is faster than a round trip to a model,
  and there is nothing to tune.
- At ten thousand it is about a second, because a search reads and parses every
  note: the directory is the source of truth and there is no index to go stale.
  Narrow the query with `tags` and it stays cheap.
- Writing is not the problem — ten thousand notes were written in 851 ms — and
  `memory_list` pays the same read cost, which is why it returns previews.

There is **no vector index** yet, and that is deliberate: ranking fixes
relevance at the sizes a session reaches, an index would be a second source of
truth to keep correct, and the numbers above say the cost is linear and
predictable rather than catastrophic. Semantic recall is a separate decision
that needs an embedding provider, and it is tracked in the roadmap rather than
half-built here.

## What is not included

- No semantic or fuzzy matching: a typo does not match, a synonym does not
  match. Exact words, case-insensitively.
- No incremental index and no cache between calls, so another process writing a
  note is visible on the next search — which is the property that makes a shared
  store trustworthy.
- No partial import: a note is written whole or skipped whole.

## What the tests prove

`npm test` covers the contract above: an exact key outranks a note that only
mentions it and reports `matched: ["key"]`; a hit's snippet stays at or under
200 characters and is not the whole note; a two-word query needs both words
(`deploy backoff` hits, `deploy kubernetes` does not); `memory_export` refuses a
path outside the workspace, and the archive it does write is read back by the
system `tar` (`manifest.json` plus `notes/…`, with the manifest's note count
matching the result); `memory_import` restores the notes into a store that never
had them; a second import skips what exists until `overwrite: true` replaces it;
and a plain text file passed as an archive is refused with "not a gzip archive".
The benchmark itself is run by hand, because timings on a shared CI runner are
not a gate.
