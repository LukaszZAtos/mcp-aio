# R346 — Round 33 research (proof)

Date: 2026-12-19. Measured `main`: `c13d021b` after `git pull --rebase origin main`
(includes R332–R343, R342 final `c13d021b`, R347 blocker proof `d115aaf9` and
Codex commits `80ee4ca0` / `cfae6ae4`). Two more Codex commits (`d52fd7cb`,
`eb7c4441`) landed after measurement; this commit was rebased onto them and
refreshed generated `src/build-id.ts` (`a7bed548507018cb`) and the scan line
count (180,919 lines, same 340 files). Other chats' work was kept. Product
version stays **0.1.72**; no server or tool code, test, threshold, workflow,
dependency, publish, tag or force push was changed by R346. Added/changed:
`console/docs/research/round33-2026-12.md`, this proof,
`console/docs/continuous-improvement-tasks.json` (round 32 statuses and round
33 rows), and the two generated refresh files after rebase. No new test file
was added by R346; suites stay 88.

## KPI table before and after (round 32 entry → measured `c13d021b`)

| KPI | Before (round 32 on `296e3918`) | After (measured `c13d021b`) | Pass/threshold and verdict |
| --- | --- | --- | --- |
| Cold start median (5 fresh processes) | 600.34 ms | **413.62 ms** (samples 446.68, 417.82, 410.47, 413.62, 410.44; min 410.44, max 446.68, spread 36.24, stdev 15.32) | Limit 675 ms: **PASS**, 261.38 ms headroom; **better** (−186.72 ms) |
| Memory | RSS after start 127.89 MB; after 100 calls 179.60 MB | **126.78 MB** after start (limit 218); **178.60 MB** after 100 calls (limit 270); speed bench 127.80 / 179.79 MB | **PASS**; better by about 1 MB; speed-bench cold 563.84 ms (limit 3000) |
| p95 at 50 clients, startup gate run | 198.24 ms, regression −19.81% | **169.48 ms**, trials 179.18, 157.57, 173.00, 165.80, 169.48; regression **−31.44%** | Limit 1000 ms, allowed median 259.57 ms: **PASS**, 90.09 ms under; **better** (−28.76 ms) |
| p95 at 50 clients, speed bench run | 171.98 ms, regression −30.43% | **201.93 ms**, trials 207.02, 201.93, 214.46, 197.62, 190.94; spread 23.52, stdev 8.96; regression **−18.32%** | Limit 1000 ms, allowed median 259.57 ms: **PASS**, 57.64 ms under; **worse** (+29.95 ms) |
| Context cost / 7 prefix hashes | gateway 2,533 tokens / 9,030 bytes; full 190,601 / 669,622; 7 hashes matched | gateway **2,525 / 9,006**; minimal 11,360 / 39,943; coding 20,293 / 70,826; orchestrator 32,171 / 113,851; research 87,378 / 306,663; ops 110,947 / 388,434; full **186,561 / 651,598**; all 7 byte-identical and matching `context-cost-prefix-hashes.json` | CI live + claims success on `c13d021b`; **better** (full −4,040 tokens / −18,024 bytes; hashes refreshed) |
| Tools / groups / profiles / suites / languages | 382 / 52 / 7 / 88; 20 hosts; 6 languages | **382 / 52 / 7 / 88; 20 hosts; 6 languages**; standalone 0.2.0 = 88 / 22 | `check:facts` PASS; **unchanged** |
| Security | high 0; medium 92; 330 files; 178,639 lines; 266 registerTool; 107 fetch(; 40 child-process files | **high 0; medium 96; 340 files; 180,864 lines; 266 registerTool; 110 fetch(; 42 child-process files**; poisoning 382/6, 0 blocking / 0 warnings; surface pin/manifest match | Gate **PASS** (high 0); medium +4, files +10, lines +2,225 |
| Check-runs on main | 26 checks, 26 success on `296e3918` | **28 checks, 26 success, 2 failure, 0 pending on `c13d021b`**; failures are `Deploy production site` and `Page against the repository` only | Deploy credential missing (Freebuff Sites); both are expected deploy red, all code gates green; **worse by 2 deploy checks** |
| Conformance | 37/37 and 30/30; fixture 192/1 and 82/0; extensions 15/1/3, 115/1/10; baseline 1 entry | Same on SDK 2.6.0 (R341 skills/events tests green) | **Unchanged**; R347 reruns conformance when 2.6.1 is on npm |

CI evidence: startup-memory run `50552101293` job `155983276552`; speed/CI run
`50552101324` job `155983277679`; context live job `155983277355`; red jobs
`155983276606` (`Deploy production site`) and `155983602125` (`Page against the
repository`). Earlier intermediate `cfae6ae4` / `fb550d9e` had stale build-id
and scan failures; `c13d021b` refreshed them.

## Round 32 delivery and reconciliation

- Round 32 planned 5 / landed **5**: T95/R335 (`34663d29`), T96/R336
  (`b8e5b9ce`), T97/R340 (`0cf58edf`), T98/R341 (`08001e21`), T99/R342
  (`fb550d9e` / `c13d021b`). R342 delivered the hash-chain ledger, not the
  dated v1.8.37–v1.8.40 release ledger; the v1.8.41 dated rule remains T108/R348.
- Parallel landed: T100/R331, T101/R332, T102/R333, T103/R337, T104/R338,
  T105/R339, and unplanned R343 (`e23a3afe`, R340 table 13 verified / 1
  unverified U1 under D30). R347 (`d115aaf9`) is a blocker proof for SDK 2.6.1;
  npm latest is still 2.6.0.
- R344 is absent on measured main (no commit, proof or row) and is not claimed.
  R345 is reserved for the third gateway self-use findings. R346 is this
  research; R347 is owned by the existing blocker proof; new keys start at
  R348; T IDs continue at T106. Codex `80ee4ca0` and `cfae6ae4` have no R-number
  row and are not counted as fixes.

## Round 33 task list (5 planned tasks, T106–T110)

| Task | Class | R | Goal / proof file | Standard gates / acceptance |
| --- | --- | --- | --- | --- |
| T106 | `defect-fix` | R345 | Third gateway self-use findings; proof `r345-gateway-self-use-3.md` | Drive `/mcp?profile=gateway` with official client, fix reproduced findings with before/after; standard gates; 88 suites; no tool/count/threshold change |
| T107 | `metadata/adopt` | R347 | Reopen SDK 2.6.1 upgrade when npm publishes; delayed async extension setup test before `server/discover`; blocker proof exists at `r347-sdk-2-6-1.md` | Focused skills/events/transport tests + standard gates + 7-hash live check + recall gate + startup/p95; lock resolves 2.6.1; currently open/blocked by npm |
| T108 | `guard/test` | R348 | Registry v1.8.41 known-malware website-reference manual-review rule and dated v1.8.40/v1.8.41 ledger; proof `r348-registry-v1-8-41.md` | Extend existing `server-card.test.ts` offline (refusal cannot approve; pin evidence; R324/R340/R343 still pass); update `discovery-readiness.md`; standard gates; no live call |
| T109 | `metadata/adopt` | R349 | Federation decision brief: other remote MCP servers behind one URL with per-user OAuth; proof `r349-federation-decision.md` | Brief/threat model only; names D36 OAuth provider, keys/secret owner, tenancy/consent; no code/dependency/tool; `verify:docs`, `check:facts` |
| T110 | `metadata/adopt` | R350 | Per-user app connectors decision brief (Composio/Arcade/Pipedream/Zapier); proof `r350-app-connectors-decision.md` | Brief only; names D37 provider, keys, scopes, retention/redaction; no code/dependency/tool; `verify:docs`, `check:facts` |

Round 33 planned count is 5; landed count is **0** (no round 33 task has a
landed proof yet; R347 has only a blocker proof and stays open). Classes:
1 `defect-fix`, 1 `guard/test`, 3 `metadata/adopt`, 0 `evidence/docs`/`process/CI`
(within the cap of two). Negative-path work from this week's releases: R347
delayed async setup (SDK 2.6.1) and R348 malware-reference refusal (registry
v1.8.41). Market gaps R349/R350 wait on Lukasz for OAuth provider/keys and
connector provider/keys; no implementation.

## Gates

Verified on the final tree:

- `npm test` — exit 0 on the final rebased tree (includes the parallel Codex tests); 88 suites; no new test file was added by R346.
- `npm run lint` — exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0; includes the R326 task-loop check on the updated JSON and proofs.
- `npm run check:facts` — exit 0 (0.1.72, 388 tools / 52 groups, 88 suites, 7 profiles).
- `cd console && npm run verify:generated` — exit 0 (6/6 fresh after refreshing `src/build-id.ts` to `a7bed548507018cb` on the rebased tree; measured scan lines 180,919 after rebase).
- `cd console && npm run security:scan` — exit 0 (high=0, medium=96, files=340, packages=391; `dependency-scan.md` refreshed +55 lines from post-measurement Codex changes).
- Focused loop-rule check (`checkTaskLoopRules(repoRoot)`) — 0 problems; round 32 planned 5 / landed 5; round 33 planned 5 / landed 0; T106–T110 unique; R345/R347–R350 unique; proof headers consistent.
- `git diff --check` — clean.
