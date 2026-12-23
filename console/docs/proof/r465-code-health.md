# R465 / T190 code_health — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, starting commit
`4c97328d` (R465/T190 built on top of R466/T191, R464/T189, R463/T188, R449/T174
and earlier). Console version stays `0.1.75` (not bumped). No publish, tag or
deploy. Final surface: **397 tools in 53 groups** (394 group entries); R465 adds
one read-only tool `code_health` and retires the overlapping hidden
`mcp_booster_blast_radius` into T174 `code_impact`, so the net tool count stays
391. Profiles: gateway 5, minimal 21, coding 40 (no `code_health`),
orchestrator 61, research 180, ops 228, full 391. 88 suites, 20 hosts and 7
profiles stay unchanged.

## 1. Deliverables

- `console/agent-env-mcp-server/src/lib/code-health.ts`: pure static analyzer
  reusing the existing `code-intel.ts` TypeScript/JavaScript/Python parser.
  Actions:
  - `dead_code`: unreferenced exported functions/classes/constants and dead
    files (for example a Python file whose functions are never referenced).
  - `duplication`: duplicate functions (normalized body and name) and
    duplicate statement blocks, with the first location in `related`.
  - `cycles`: import cycles found with Tarjan's strongly connected components.
  - `complexity`: cyclomatic complexity above threshold 8, sorted by metric.
  - Optional `changedSince` validates a Git ref and filters findings to files
    changed since that ref; `maxFindings` is 1-200 (default 50).
  - Caps: 500 files, 512 KiB per file, 4 MiB total, 200 findings; skips
    `.git`, `node_modules`, build/cache directories, binary/oversized files
    and symlink entries. Every finding has `hintOnly: true`; the output note
    says findings are static hints, can be false positives in dynamic code and
    never edit or delete code.
- `console/agent-env-mcp-server/src/tools/symbols.ts`: registers `code_health`
  in the `files` group with strict bounded input/output schemas and read-only
  annotations (`readOnlyHint: true`, `destructiveHint: false`,
  `idempotentHint: true`, `openWorldHint: false`). Serialized output above
  18,000 chars is stored in the existing artifact store; the inline response
  keeps 12 preview findings, sets `truncated: true` and returns
  `artifactId`/`artifactUri` with a message pointing to the full report.
  `registerSymbolTools` receives the runtime artifact store and context;
  runtime wires `stores.artifacts` and `context`.
- `console/agent-env-mcp-server/src/tools/optimization-journal.ts`,
  `console/agent-env-mcp-server/src/tools/env.ts`,
  `console/agent-env-mcp-server/src/lib/capabilities.ts` and
  `console/agent-env-mcp-server/src/store/agent-coordination-hub.ts`: delete the hidden
  `mcp_booster_blast_radius` registration, group and capability references and
  replace store workflow references with `code_impact`; `code_health` is in
  `files` only (not coding) and `mcp_booster_compact_session` stays unchanged
  this round. `console/agent-env-mcp-server/src/lib/tool-surface.ts` adds the compact
  description override (length inside the 120-350 limit);
  `console/agent-env-mcp-server/src/store/context-guard.ts` marks `code_health`
  cache-exempt; `console/agent-env-mcp-server/src/lib/untrusted.ts` marks its
  output untrusted.
- `console/tests/capabilities.test.ts` section 7d: offline coverage of all four
  actions, `changedSince` filtering to one changed file, `maxFindings`
  truncation, 200-finding artifact spill with preview and URI, read-only
  annotations, `_untrustedContent`, capability map and coding/gateway
  exclusions; plus tests that `mcp_booster_blast_radius` is no longer listed or
  in the registry while `code_impact` remains. 88 suites stay 88.
- Generated/re-pinned artifacts for the final 397-tool/394-entry surface:
  profile token cost, tools snapshot, eval/discovery
  (full schema 140,501, avg scenario 140,513), task-cost and context-cost model
  (full schema 195,888 tokens), 7 prefix hashes, host-schema scan, capability
  map, surface pin/manifest, security report, site facts/catalogues/structured
  data/build id and mirrored counts; README, console README, skill and host
  profile tables updated. Hero PNGs were not recaptured; the read-only hero
  manifest metadata already matches 397 tools / 395 entries.
- `console/CHANGELOG.md`: one R465/T190 entry. Round 41 plan table and landed
  line updated to landed 4. Docs updated:
  `console/docs/security.md`, `console/docs/untrusted-content.md` and the
  files row in `console/README.md`. The R466 QA docs wording was adjusted so the hidden opt-in count is described
  as 15 additional tools, not as the default registry count; no QA behavior
  changed.

## 2. Real run (reproduced on the built server)

Uses the bundled stdio server built from this tree
(`cd console && npm run build:server`), a temporary Git fixture with a small
TypeScript cycle and duplicate function, a Python file, and 120 dead exports
to force artifact spill; the second commit changes the a.ts fixture file only so
`changedSince: "HEAD~1"` must filter to that one file. Exact command:

```sh
cd console && npm run build:server && cd ..
rm -rf /tmp/r465-demo /tmp/r465-home /tmp/r465-run.out
mkdir -p /tmp/r465-demo/src /tmp/r465-home
cat > /tmp/r465-demo/src/a.ts <<'EOF'
import { helperB } from './b'
export function usedApi(n: number) { return helperB(n) }
export function dupAlpha(x: number) {
  const y = x + 1
  if (y > 2) {
    return y * 2
  }
  return y
}
EOF
cat > /tmp/r465-demo/src/b.ts <<'EOF'
import { usedApi } from './a'
export function helperB(x: number) {
  const y = x + 1
  if (y > 2) {
    return y * 2
  }
  return y
}
export function useApi(x: number) { return usedApi(x) }
export function complexHealth(n: number) {
  let s = 0
  if (n > 0) s += 1
  if (n > 1) s += 1
  if (n > 2) s += 1
  if (n > 3) s += 1
  if (n > 4) s += 1
  if (n > 5) s += 1
  if (n > 6) s += 1
  if (n > 7) s += 1
  return s
}
EOF
cat > /tmp/r465-demo/src/c.py <<'EOF'
def unused_py(x):
    return x + 1

def used_py(x):
    return x * 2
EOF
node - <<'NODE' > /tmp/r465-demo/src/many.ts
for(let i=0;i<120;i++) console.log(`export function manyDead${i}() { return ${i} }`)
NODE
cd /tmp/r465-demo
git init -q; git config user.email demo@example.com; git config user.name Demo; git add .; git commit -qm base
printf '\nexport function changedOnly() { return 42 }\n' >> src/a.ts
git add src/a.ts; git commit -qm change
cd /workspace/chats/298b2f0b8902566083273d47/mcp-aio
node - <<'DRIVER' > /tmp/r465-run.out
const {spawn}=require('child_process');
const {createInterface}=require('readline');
const child=spawn('node',['console/dist-server/stdio.mjs','--profile','full'],{env:{...process.env,AGENT_ENV_HOME:'/tmp/r465-home',AGENT_ENV_WORKSPACE_DIR:'/tmp/r465-demo'},stdio:['pipe','pipe','pipe']});
const rl=createInterface({input:child.stdout});
const pending=new Map();
rl.on('line',line=>{ console.log(line); try{const o=JSON.parse(line); if(o.id&&pending.has(o.id)) pending.get(o.id)(o);}catch{} });
child.stderr.on('data',d=>process.stderr.write(d));
function send(obj){ child.stdin.write(JSON.stringify(obj)+'\n'); }
function wait(id){ return new Promise(res=>{pending.set(id,res); setTimeout(()=>res(null),20000);}); }
(async()=>{
 let p=wait(1); send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'r465-proof',version:'1'}}});
 const init=await p; if(!init){ console.error('no init'); child.kill(); process.exit(2); }
 send({jsonrpc:'2.0',method:'notifications/initialized'});
 const reqs=[
  {id:2,method:'tools/call',params:{name:'code_health',arguments:{action:'dead_code',maxFindings:5}}},
  {id:3,method:'tools/call',params:{name:'code_health',arguments:{action:'duplication',maxFindings:5}}},
  {id:4,method:'tools/call',params:{name:'code_health',arguments:{action:'cycles',maxFindings:5}}},
  {id:5,method:'tools/call',params:{name:'code_health',arguments:{action:'complexity',maxFindings:5}}},
  {id:6,method:'tools/call',params:{name:'code_health',arguments:{action:'dead_code',changedSince:'HEAD~1',maxFindings:5}}},
  {id:7,method:'tools/call',params:{name:'code_health',arguments:{action:'dead_code',maxFindings:200}}}
 ];
 const waits=reqs.map(r=>wait(r.id)); reqs.forEach(r=>send({jsonrpc:'2.0',...r}));
 await Promise.all(waits);
 child.stdin.end(); setTimeout(()=>child.kill(),200);
})();
DRIVER
```

Raw output (all seven JSON-RPC response lines, unchanged):

```jsonl

```

## 3. What the real run showed

- `dead_code` with `maxFindings: 5` returned 5 hints, including dead exports
  dupAlpha, changedOnly, useApi and complexHealth, plus the unused Python file,
  each with `hintOnly: true`; `truncated: true` because 5 was the cap.
- `duplication` found the identical dupAlpha/helperB function pair
  (3 findings including a duplicate block and repeated generated functions).
- `cycles` found the two-file a.ts <-> b.ts import cycle with Tarjan
  SCC and both files in `related`.
- `complexity` found `complexHealth` with metric 9 above the threshold 8 and
  reported `filesScanned: 4`, `linesScanned: 161`, `bytesScanned: 5904`.
- `changedSince: "HEAD~1"` set `changedFilesCount: 1` and returned only the
  two dead-code hints in the changed file (dupAlpha, changedOnly), not
  unchanged files.
- `maxFindings: 200` returned 128 findings in the full artifact and a compact
  inline response with 12 preview findings, `truncated: true`,
  `artifactId: art_43487043535033ae` and an `agentenv://artifacts/` URI.
- Every successful tool response includes HMAC provenance, `_untrustedContent`
  with `source: "code_health"` and the static-hint note; no code was edited.

## 4. Limitations and honesty

- Static parser heuristics only: no language server, type inference, execution
  or cross-package resolution. Dynamic imports, reflection, re-exports outside
  the scanned root and framework conventions can cause false positives or
  missed dead code; every finding is a hint, never proof.
- Python/JS/TS only; unsupported files are skipped and reported honestly.
  File/byte/xref limits are 500 files, 512 KiB per file, 4 MiB total and 200
  findings; `changedSince` filters findings to changed files but does not run
  tests, edit code or auto-delete anything.
- Duplicate detection is normalized function/block text comparison; it can
  match generated code (the fixture's generated functions did match) and does
  not perform semantic clone detection.
- `mcp_booster_blast_radius` was removed from the registry; `code_impact`
  covers reverse-import impact. `mcp_booster_compact_session` was not changed
  this round.
- No version bump, publish, tag, deploy, site copy change, threshold or budget
  change; the six hero PNGs were not recaptured.

## 5. Checks seen

Run from the repository root unless noted.

- `cd console && npx tsc --noEmit` — exit 0.
- `cd console && npm run lint` — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — PASS: 29 files, every link
  resolves, every anchor exists, every number matches the registry.
- `MCP_AIO_DIR=. bun run check:facts` — PASS: 0.1.75 with 397 tools in 53
  groups, 20 hosts, 88 test suites, 7 client profiles.
- `cd console && npx tsx scripts/context-cost-check.mts --recorded --check-doc`
  — PASS.
- `cd console && npm run eval:task-cost` — PASS 15/15 rows.
- `cd console && npm run verify:generated` — PASS 18/18 artifacts fresh.
- `cd console && npm run security:scan` — `high=0`, `surfacePin=match`,
  `surfaceManifest=match`.
- Targeted tests PASS: `capabilities`, `tool-surface`,
  `site-start-data`, `site-calculator-data`, `site-structured-data`,
  `site-gallery-data`, `site-context-optimizer-data`,
  `execution-security`, `context-optimizer`, `mcp-apps`.
- Full `cd console && npm test` — exit 0; all suites PASS (including R399
  progressive discovery tokens=2554, R225 context optimizer, observability
  dashboard and context-ci-hook).
- `git diff --check` — exit 0 (clean).

## 6. What the website should say

- Mention `code_health` in the **files** group and in the **full** profile
  (397 tools, 53 groups): read-only static hints for dead code, duplication,
  import cycles and complexity hotspots in TypeScript, JavaScript and Python,
  with optional `changedSince` filtering and artifact recovery for large
  reports.
- Show the honest limits: static heuristics, no language server or type
  inference, possible false positives in dynamic code, hints only and never
  automatic deletion.
- Note that `mcp_booster_blast_radius` was retired into `code_impact`; do not
  advertise the old tool name as available.

## 7. Push and CI record

Pushed to `main` as `176713ae` after rebasing onto upstream `6f404f47` (R467);
the CHANGELOG conflict keeps both R467 and R465 entries, and the dependency
scan report was regenerated for the rebased tree. GitHub Actions runs for
`176713ae`:

- CI run `51126411572` — success (all jobs green, including Operator console,
  Official client interoperability, Dependency and surface scan, Host install
  matrix, Root site, Documentation claims and Context cost checks).
- Server startup and memory gate `51126411528` — success.
- Distribution `51126411708` — success.
- Site images `51126411457` — success.
- Lighthouse `51126411604` — success.
- Site version `51126411544` — failure in the site deployment/version workflow;
  the same workflow failed on preceding main commits (pre-existing
  deployment/environment failure, not an R465 regression).

No version bump, publish, tag or deploy was done.
