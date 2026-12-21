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

## Derived index (SQLite WAL + FTS5)

Notes and traces stay in their plain files; SQLite is only a **derived index**
that can be deleted at any time and is rebuilt from those files:

- `<memory>/.index/memory.sqlite` — records, tags, and an FTS5 trigram index
  over keys, tags and authors. Values are matched by SQLite `instr`, so the
  index stays near the size of the JSON source instead of tripling it.
- `<traces>/.index/traces.sqlite` — one row per trace event with expression
  indexes for the filters and retention compaction.

On Node 22.13+ / 24 with `node:sqlite` and FTS5 trigram support, the index is
used automatically after the first read. The first read builds it if missing
(one-time cost: about 0.1 s for 1k, 1.6 s for 10k, 13 s for 100k notes on the
machine below). On Node 20, or if the builtin or FTS5 is unavailable, the stores
fall back to the JSON/JSONL path without failing. Set
`AGENT_ENV_STORAGE_BACKEND=json` to force the JSON path, or `=sqlite` to request
the index explicitly (it still falls back when unavailable).

Ranking and snippets are still computed in JS from the candidate records, so
hits, scores, ordering and `memory_list` output match the JSON path. The index
checks the source directory mtime on each read and re-reads only files whose
mtime/size changed, so another process using the repo's atomic write helper
(including the console's server copy) is visible on the next read. If you edit
files in place while the server is stopped, delete `.index/` to force a clean
rebuild. Migration needs no rewrite: existing JSON files are the backup; an
optional `cp -a memory memory.bak` before first start is enough. A corrupt or
unreadable index is discarded and rebuilt once, and a failed index operation
degrades to JSON for that process.

## The benchmark

```sh
npm run bench:storage                # 1k, 10k, 100k notes: JSON vs hybrid
npm run bench:storage -- 10000       # one size
npm run bench:memory                 # the older search-only benchmark
```

The fixtures are written into a temporary directory and removed afterwards, so
they never touch real memory. `bench:storage` uses the real `MemoryStore` and
`TraceStore`; the JSON side runs with `AGENT_ENV_STORAGE_BACKEND=json`. Results
from the reference run are saved in `proof/storage-bench-before.json` and
`proof/storage-bench-after.json`; pass `--out <file>` to write a new run or
save raw JSON results.

Measured on the development VM (Linux x86-64, Node 24.22.1, shared runner,
1000/10000/100000 notes; timings are noisy on a shared runner):

| Notes | JSON search p50 / p95 | Hybrid search p50 / p95 | p95 speedup | `memory_list` page p50 (JSON → hybrid) | Memory index / source | Trace index / source |
| --- | --- | --- | --- | --- | --- | --- |
| 1 000 | 98 ms / 137 ms | 2.3 ms / 4.7 ms | 29× | 88 ms → 3.2 ms | 2.36× | 2.08× |
| 10 000 | 1 418 ms / 1 984 ms | 31 ms / 45 ms | 44× | 2 213 ms → 5.0 ms | 1.98× | 1.81× |
| 100 000 | 11 749 ms / 16 931 ms | 323 ms / 407 ms | 42× | 11 220 ms → 94 ms | 1.86× | 1.82× |

Other numbers from the same run:

- Trace read p50 at 100k: **186 ms JSON → 8.8 ms hybrid**; summary follows the
  same index.
- Ten writer processes × ten notes: **0 failed, 0 lost, 100/100 stored** at every
  size, on both backends.
- Write diagnostics (not an activation gate): set p50 was 2.29 → 5.55 ms (1k),
  3.99 → 3.11 ms (10k), 2.38 → 4.51 ms (100k); trace append of 100 events was
  noisy on both paths (tens of milliseconds).
- Index size is about 2× or less at 10k/100k; 1k is dominated by fixed SQLite
  page overhead, hence the 2.36× / 2.08× figures. The size check allows
  ≤2.05× at 10k/100k and ≤2.5× at 1k.

What that means in practice:

- At ten thousand notes a search drops from about a second to tens of
  milliseconds; at one hundred thousand from ten seconds to a few hundred
  milliseconds.
- `memory_search` and `memory_list` keep their JSON ranking and output. The
  index is not a second source of truth: deleting `.index/` and letting the
  first read rebuild it is always safe.
- Writes still update the JSON file first; the SQLite update adds a small
  constant cost and never drops a concurrent writer.

There is **no vector index** yet, and that is deliberate: ranking fixes
relevance at the sizes a session reaches, and semantic recall is a separate
decision that needs an embedding provider. This index only removes the linear
file-read cost; it does not change what matches.

## Stale workspace path hints (R428)

`memory_get` and `memory_search` check workspace paths cited in a note value
(backticked paths such as a workspace source file, plus plain relative paths
with a file extension). Existing paths keep the result fresh: `memory_get` returns
`stale: false` and `staleHint: null`, and every compact and full
`memory_search` hit carries the same two fields next to its existing fields.

When a cited path no longer exists, the result sets `stale: true` and gives one
plain sentence in `staleHint`. The sentence names the nearest current path when
the move is obvious: a same-name file under the workspace with the same stored
size and SHA-256 content fingerprint, or a rename recorded in local git. A
same-name file with different content is never called the same file. When
nothing matches, the sentence says the stored path is gone; the stored value
and the search snippet stay intact and the path is never invented.

The lookup is read-only and offline: it uses only the local workspace and local
git, with no network, and it does not change ranking, tool count, the frozen
recall set or its thresholds. `memory_set` refreshes the stored path when the
same note is saved again from the new location (including saving the same text
after the path moved). Internal path fingerprints live only in the memory
record on disk; tool results keep all existing fields unchanged.

## What is not included

- No semantic or fuzzy matching: a typo does not match, a synonym does not
  match. Exact words, case-insensitively.
- No cross-process cache coherency guarantee for in-place edits that preserve
  the directory mtime; use atomic writes (the repo convention) or remove
  `.index/` after offline edits.
- No partial import: a note is written whole or skipped whole.

## What the tests prove

`npm test` covers the contract above: an exact key outranks a note that only
mentions it and reports `matched: ["key"]`; a hit's snippet stays at or under
200 characters and is not the whole note; a two-word query needs both words
(`deploy backoff` hits, `deploy kubernetes` does not); `memory_export` refuses a
path outside the workspace, and the archive it does write is read back by the
system `tar` (`manifest.json` plus `notes/…` with the manifest's note count
matching the result); `memory_import` restores the notes into a store that never
had them; a second import skips what exists until `overwrite: true` replaces it;
and a plain text file passed as an archive is refused with "not a gzip archive".
`scripts/storage-index.test.mjs` additionally checks hybrid-vs-JSON search,
list and page parity, external atomic writes, deletion, corrupt-index rebuild,
10 concurrent writer processes, trace read/summary/analyze/compaction parity,
and the Node 20 JSON fallback (CI runs the suite on Node 20, 22 and 24). The
benchmark itself is run by hand, because timings on a shared CI runner are not
a gate.
