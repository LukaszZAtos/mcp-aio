# R472 symbol trace and ranked code impact proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`. Starting point:
`c3347b0a` (Round 43) after `git pull --rebase origin main`. Remote advanced
with the R461 console health and tool-cost view during the work; the change was
rebased onto `a8fe4dbf` before the commit and the generated files were
refreshed again (no tool code conflict). Console version stays **0.1.75**; no
publish, tag or deploy.

**Existing names, reshaped contract.** T174 (`symbol_trace` and `code_impact`)
had already landed in R449 with call-graph and diff-mapping behavior. This
round keeps the two existing tool names and has no new tool, so the surface
count stays **397 tools in 53 groups**, 7 profiles, 20 hosts and **88 suites**.
Both tools live in the existing `files` group (`code-intelligence` capability);
the repository has no separate `code` group. They remain excluded from the
40-tool `coding` and 5-tool `gateway` profiles. All generated files are
refreshed for the changed schemas and descriptions.

## 1. `symbol_trace`

- Inputs: `symbol`, optional `path` (default `.`), `scope`
  (`workspace`/`sandbox`, default workspace), `language`
  (`auto`/`typescript`/`javascript`/`python`) and `maxResults` 1-200
  (default 100).
- Output hits have `file`, `line`, `column`, `kind`
  (`definition`/`reference`/`import`/`export`), `symbolKind`, `language`,
  a short trimmed `text` line, `confidence` (`high`/`medium`/`low`) and
  `lowConfidence`. The result has counts before the cap, `found`, clear
  `partial`, `warnings`, unsupported language summaries, `coverage.reads`,
  `coverage.cannotSee` and a plain `note`.
- Static rules only: bounded token and regex classification on TypeScript,
  JavaScript and Python; multiline static imports and re-exports are handled;
  a property key such as `{ greet: 1 }` is marked low confidence; comments
  and string literals are masked before matching. No parser dependency.
- Bounds reuse `collectCodeSourceFiles`: workspace/sandbox roots through
  `resolveInsideReal`, no symlink traversal, shared ignore list
  (`node_modules`, `.git`, `dist`, `dist-server`, `coverage`, `__pycache__`,
  `.venv`, `venv`, `build`), 512 KiB per-file cap and a 16 MiB total scan cap;
  skipped or truncated scans set `partial: true` and add warnings.
- Oversized results spill to the existing artifact store above 18,000 chars
  with a bounded preview (the tool is still read-only in workspace terms).
- The output note states it cannot see dynamic imports, string-built or
  computed paths, path aliases, type inference, runtime values or generated
  code, and that a hit is a hint, not proof.
- Results are marked untrusted because they echo source text; `symbol_trace`
  is cache-exempt so edits are visible immediately.

## 2. `code_impact`

- Inputs: `symbol` or `file` (not both), optional `changedLines` array, `scope`
  and `maxResults` 1-200 (default 50). With neither `symbol` nor `file`, it
  reads the current working-tree changes (unstaged and staged Git diffs
  merged); changed lines map to enclosing definitions, and lines that enclose
  no definition become a file-level target. With `file` and no `changedLines`,
  it reads that file's working-tree diff; a clean tree gives an honest empty
  result. With `symbol`, all definitions of the symbol are targets; optional
  `changedLines` can narrow them to overlapping definitions.
- Each ranked `hit` has `rank`, `file`, `reason` (`direct_import`, `re_export`,
  `call_site` or `type_only_use`), plain `reasonText`, `targetFiles`,
  `targetSymbols`, `dependentSymbols` (with `exported` flags),
  `exportedSymbols`, `confidence`, `lowConfidence`, `score` and up to four
  evidence lines with file/line/text. Top-level `affectedFiles` and
  `affectedSymbols` keep rank order.
- Deterministic model `r472-impact-v1` is included as `rankingModel`:
  reason weights `re_export=55`, `direct_import=50`, `call_site=40`,
  `type_only_use=30`; confidence multipliers `high=1`, `medium=0.7`,
  `low=0.4`; `score = weight * multiplier` rounded to 2 decimals; tie-breakers
  are score descending, fixed reason order, codepoint file order, target
  file/symbol order and first evidence line. Repeated calls give deep-equal
  hits. No time, random value or filesystem order enters the score.
- Imports are resolved by bounded relative/workspace path rules, including
  multiline static imports, re-exports, `require` forms and Python relative
  imports. Bare call sites without a resolved import are low confidence;
  type-only imports and type positions use `type_only_use`; a barrel
  `export { name } from` is `re_export`.
- Results are capped by `maxResults` with `partial`/`truncated`, and reports
  above 18,000 chars spill to the artifact store with a bounded inline preview
  and artifact id/URI/read/grep fields. `code_impact` is cache-exempt because
  it reflects current working-tree changes.
- The result includes `coverage.reads`, `coverage.cannotSee` and a `note`
  stating no dynamic imports, computed/string-built paths, tsconfig aliases,
  package export maps, type inference, runtime values, generated code or
  skipped files; every hit is a hint, not certainty. Nothing writes workspace
  files or runs a build.

## 3. Real run on this repository

Built from this tree with `cd console && npm run build:server` and called over
the real stdio MCP server (`console/dist-server/stdio.mjs --profile full`) with
`AGENT_ENV_WORKSPACE_DIR` set to this repository root. Driver:

```sh
node console/dist-server/stdio.mjs --profile full   # initialize (2025-06-18), then tools/call:
# id 2: symbol_trace {symbol:"analyzeCodeHealth", path:"console/agent-env-mcp-server/src", maxResults:5}
# id 3: code_impact  {symbol:"analyzeCodeHealth", maxResults:5}
# id 4: code_impact  {file:"console/agent-env-mcp-server/src/lib/code-health.ts", changedLines:[417], maxResults:5}
# id 5: symbol_trace {symbol:"r472NoHit", path:"console/agent-env-mcp-server/src/tools", maxResults:5}
# id 6: code_impact  {symbol:"r472NoHit", maxResults:5}
```

Key observed results (all real responses were JSON-RPC `result` with
`isError` absent/false):

| Call | Observed result |
| --- | --- |
| id 2 `symbol_trace analyzeCodeHealth` | 295 files scanned, 3 hits: definition `console/agent-env-mcp-server/src/lib/code-health.ts:417` (high), import `console/agent-env-mcp-server/src/tools/symbols.ts:10` (high, multiline import), reference `.../tools/symbols.ts:640` (high); `partial: true` because the workspace scan hit its directory/entry and large-file bounds |
| id 3 `code_impact symbol analyzeCodeHealth` | 1 target, 1 ranked hit: `console/agent-env-mcp-server/src/tools/symbols.ts`, reason `direct_import`, high confidence, score 50, exported symbol `registerSymbolTools`, evidence lines 9, 10 and 640; `partial: true` (workspace scan bounds) |
| id 4 `code_impact file ... code-health.ts changedLines:[417]` | same target `analyzeCodeHealth:417` and same rank-1 `direct_import` hit for `registerSymbolTools`, `changedLinesSource: "input"` |
| id 5 `symbol_trace r472NoHit` | 0 hits, `found: false`, `partial: false`, counts all 0, 56 files scanned, message `No definitions or references found for "r472NoHit" in 56 scanned file(s).` |
| id 6 `code_impact symbol r472NoHit` | 0 targets, 0 hits, message `No definitions found for symbol "r472NoHit"; no dependents can be ranked.`, `partial: true` because the workspace scan bounds apply even when no target exists |

Raw JSON-RPC response lines (ids 2, 3, 5 and 6, unchanged):

```jsonl
{"result":{"_meta":{"provenance":{"version":1,"algorithm":"hmac-sha256","keyId":"98e6ab187b5923b0","subject":"marker:symbol_trace","contentHash":"0f9d7b89ae31576a2b7046d1336e505b480b509b60ea35e4907c000fb4c10f52","signature":"d6f35ad8d1e980840e0fa56020ed4b11f61dfd82f7a440a6b967ae1674dd9334"}},"content":[{"type":"text","text":"{\n  \"symbol\": \"r472NoHit\",\n  \"scope\": \"workspace\",\n  \"path\": \"console/agent-env-mcp-server/src/tools\",\n  \"language\": \"auto\",\n  \"filesScanned\": 56,\n  \"bytesScanned\": 1155102,\n  \"found\": false,\n  \"counts\": {\n    \"definitions\": 0,\n    \"references\": 0,\n    \"imports\": 0,\n    \"exports\": 0,\n    \"total\": 0,\n    \"returned\": 0\n  },\n  \"matches\": [],\n  \"partial\": false,\n  \"warnings\": [],\n  \"unsupported\": {\n    \"fileCount\": 0,\n    \"languages\": []\n  },\n  \"coverage\": {\n    \"reads\": \"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.\",\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"note\": \"Read-only static name scan of TypeScript, JavaScript and Python files, capped at 512 KiB per file and ignored paths. It reports definitions, imports, exports and references with a short source line. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package exports, type inference, runtime values or generated code, and a hit is a hint, not proof. Low-confidence hits are marked lowConfidence.\",\n  \"message\": \"No definitions or references found for \\\"r472NoHit\\\" in 56 scanned file(s).\",\n  \"_untrustedContent\": {\n    \"dataOnly\": true,\n    \"source\": \"symbol_trace\",\n    \"hash\": \"0f9d7b89ae31576a2b7046d1336e505b480b509b60ea35e4907c000fb4c10f52\"\n  }\n}"}],"structuredContent":{"symbol":"r472NoHit","scope":"workspace","path":"console/agent-env-mcp-server/src/tools","language":"auto","filesScanned":56,"bytesScanned":1155102,"found":false,"counts":{"definitions":0,"references":0,"imports":0,"exports":0,"total":0,"returned":0},"matches":[],"partial":false,"warnings":[],"unsupported":{"fileCount":0,"languages":[]},"coverage":{"reads":"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.","cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"note":"Read-only static name scan of TypeScript, JavaScript and Python files, capped at 512 KiB per file and ignored paths. It reports definitions, imports, exports and references with a short source line. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package exports, type inference, runtime values or generated code, and a hit is a hint, not proof. Low-confidence hits are marked lowConfidence.","message":"No definitions or references found for \"r472NoHit\" in 56 scanned file(s).","_untrustedContent":{"dataOnly":true,"source":"symbol_trace","hash":"0f9d7b89ae31576a2b7046d1336e505b480b509b60ea35e4907c000fb4c10f52"}}},"jsonrpc":"2.0","id":5}
{"result":{"_meta":{"provenance":{"version":1,"algorithm":"hmac-sha256","keyId":"98e6ab187b5923b0","subject":"marker:symbol_trace","contentHash":"27d7bdc7dc504a6dcc03d1b3278af808e5d7aa0c0a790a5dd2694f8bb0fee1bd","signature":"e8199212fa578fb4797d01ce0b7321eb185579c77c8804522686883c168a1856"}},"content":[{"type":"text","text":"{\n  \"symbol\": \"analyzeCodeHealth\",\n  \"scope\": \"workspace\",\n  \"path\": \"console/agent-env-mcp-server/src\",\n  \"language\": \"auto\",\n  \"filesScanned\": 295,\n  \"bytesScanned\": 5564623,\n  \"found\": true,\n  \"counts\": {\n    \"definitions\": 1,\n    \"references\": 1,\n    \"imports\": 1,\n    \"exports\": 0,\n    \"total\": 3,\n    \"returned\": 3\n  },\n  \"matches\": [\n    {\n      \"name\": \"analyzeCodeHealth\",\n      \"file\": \"console/agent-env-mcp-server/src/lib/code-health.ts\",\n      \"line\": 417,\n      \"column\": 23,\n      \"kind\": \"definition\",\n      \"symbolKind\": \"function\",\n      \"language\": \"typescript\",\n      \"text\": \"export async function analyzeCodeHealth(\",\n      \"confidence\": \"high\",\n      \"lowConfidence\": false\n    },\n    {\n      \"name\": \"analyzeCodeHealth\",\n      \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n      \"line\": 10,\n      \"column\": 3,\n      \"kind\": \"import\",\n      \"symbolKind\": null,\n      \"language\": \"typescript\",\n      \"text\": \"analyzeCodeHealth,\",\n      \"confidence\": \"high\",\n      \"lowConfidence\": false\n    },\n    {\n      \"name\": \"analyzeCodeHealth\",\n      \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n      \"line\": 640,\n      \"column\": 28,\n      \"kind\": \"reference\",\n      \"symbolKind\": null,\n      \"language\": \"typescript\",\n      \"text\": \"const data = await analyzeCodeHealth(config.workspaceDir, {\",\n      \"confidence\": \"high\",\n      \"lowConfidence\": false\n    }\n  ],\n  \"partial\": true,\n  \"warnings\": [\n    \"Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes.\"\n  ],\n  \"unsupported\": {\n    \"fileCount\": 0,\n    \"languages\": []\n  },\n  \"coverage\": {\n    \"reads\": \"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.\",\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"note\": \"Read-only static name scan of TypeScript, JavaScript and Python files, capped at 512 KiB per file and ignored paths. It reports definitions, imports, exports and references with a short source line. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package exports, type inference, runtime values or generated code, and a hit is a hint, not proof. Low-confidence hits are marked lowConfidence.\",\n  \"message\": \"Found 3 hit(s) for \\\"analyzeCodeHealth\\\" (1 definition, 1 import, 0 export, 1 reference) in 295 scanned file(s); result is partial.\",\n  \"_untrustedContent\": {\n    \"dataOnly\": true,\n    \"source\": \"symbol_trace\",\n    \"hash\": \"27d7bdc7dc504a6dcc03d1b3278af808e5d7aa0c0a790a5dd2694f8bb0fee1bd\"\n  }\n}"}],"structuredContent":{"symbol":"analyzeCodeHealth","scope":"workspace","path":"console/agent-env-mcp-server/src","language":"auto","filesScanned":295,"bytesScanned":5564623,"found":true,"counts":{"definitions":1,"references":1,"imports":1,"exports":0,"total":3,"returned":3},"matches":[{"name":"analyzeCodeHealth","file":"console/agent-env-mcp-server/src/lib/code-health.ts","line":417,"column":23,"kind":"definition","symbolKind":"function","language":"typescript","text":"export async function analyzeCodeHealth(","confidence":"high","lowConfidence":false},{"name":"analyzeCodeHealth","file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":10,"column":3,"kind":"import","symbolKind":null,"language":"typescript","text":"analyzeCodeHealth,","confidence":"high","lowConfidence":false},{"name":"analyzeCodeHealth","file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":640,"column":28,"kind":"reference","symbolKind":null,"language":"typescript","text":"const data = await analyzeCodeHealth(config.workspaceDir, {","confidence":"high","lowConfidence":false}],"partial":true,"warnings":["Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes."],"unsupported":{"fileCount":0,"languages":[]},"coverage":{"reads":"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.","cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"note":"Read-only static name scan of TypeScript, JavaScript and Python files, capped at 512 KiB per file and ignored paths. It reports definitions, imports, exports and references with a short source line. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package exports, type inference, runtime values or generated code, and a hit is a hint, not proof. Low-confidence hits are marked lowConfidence.","message":"Found 3 hit(s) for \"analyzeCodeHealth\" (1 definition, 1 import, 0 export, 1 reference) in 295 scanned file(s); result is partial.","_untrustedContent":{"dataOnly":true,"source":"symbol_trace","hash":"27d7bdc7dc504a6dcc03d1b3278af808e5d7aa0c0a790a5dd2694f8bb0fee1bd"}}},"jsonrpc":"2.0","id":2}
{"result":{"_meta":{"provenance":{"version":1,"algorithm":"hmac-sha256","keyId":"98e6ab187b5923b0","subject":"marker:code_impact","contentHash":"50bd4890533d44b57bda2f439d1f2bf085b19a382cd66273a07298522226eb10","signature":"22556de0548c43fe15d00f165280480eead22146d2a435c82eab24e6c803118b"}},"content":[{"type":"text","text":"{\n  \"symbol\": \"r472NoHit\",\n  \"file\": null,\n  \"scope\": \"workspace\",\n  \"mode\": \"symbol\",\n  \"changedLines\": [],\n  \"changedLinesSource\": \"symbol_definition\",\n  \"isRepo\": true,\n  \"changedFiles\": [],\n  \"targets\": [],\n  \"filesScanned\": 413,\n  \"bytesScanned\": 7476342,\n  \"hits\": [],\n  \"affectedFiles\": [],\n  \"affectedSymbols\": [],\n  \"counts\": {\n    \"targets\": 0,\n    \"hits\": 0,\n    \"returnedHits\": 0,\n    \"affectedFiles\": 0,\n    \"affectedSymbols\": 0\n  },\n  \"partial\": true,\n  \"truncated\": true,\n  \"rankingModel\": {\n    \"version\": \"r472-impact-v1\",\n    \"reasonWeights\": {\n      \"re_export\": 55,\n      \"direct_import\": 50,\n      \"call_site\": 40,\n      \"type_only_use\": 30\n    },\n    \"confidenceMultipliers\": {\n      \"high\": 1,\n      \"medium\": 0.7,\n      \"low\": 0.4\n    },\n    \"scoreRule\": \"reasonWeight * confidenceMultiplier, rounded to 2 decimals; no time, random or filesystem-order input\",\n    \"reasonOrder\": [\n      \"re_export\",\n      \"direct_import\",\n      \"call_site\",\n      \"type_only_use\"\n    ],\n    \"tieBreaker\": \"score descending, reason order (re_export, direct_import, call_site, type_only_use), file path codepoint ascending, target file and target symbol ascending, first evidence line ascending\",\n    \"reasons\": {\n      \"direct_import\": \"Dependent file has a resolved import of the target symbol or target file.\",\n      \"re_export\": \"Dependent file re-exports the target symbol or target file with an export-from statement.\",\n      \"call_site\": \"Call or runtime use of the target symbol name was found without a resolved import; low confidence.\",\n      \"type_only_use\": \"Symbol appears in a type-only import or type position; runtime impact is uncertain.\"\n    },\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"coverage\": {\n    \"reads\": \"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.\",\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"warnings\": [\n    \"Directory scan stopped at 2000 entries.\",\n    \"Skipped 1 file(s) in unsupported languages: Shell (1). Supported languages: TypeScript, JavaScript, Python.\",\n    \"Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes.\",\n    \"No definition of symbol \\\"r472NoHit\\\" was found in 413 scanned source file(s).\"\n  ],\n  \"note\": \"Read-only static dependency hints for TypeScript, JavaScript and Python files using bounded regex and token rules. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package re-exports outside the workspace, type inference, runtime values, generated code or deleted/untracked files beyond the working-tree diff. A lower rank is stronger, but every hit is a hint, not certainty; verify before editing or deleting.\",\n  \"message\": \"No definitions found for symbol \\\"r472NoHit\\\"; no dependents can be ranked.\",\n  \"_untrustedContent\": {\n    \"dataOnly\": true,\n    \"source\": \"code_impact\",\n    \"hash\": \"50bd4890533d44b57bda2f439d1f2bf085b19a382cd66273a07298522226eb10\"\n  }\n}"}],"structuredContent":{"symbol":"r472NoHit","file":null,"scope":"workspace","mode":"symbol","changedLines":[],"changedLinesSource":"symbol_definition","isRepo":true,"changedFiles":[],"targets":[],"filesScanned":413,"bytesScanned":7476342,"hits":[],"affectedFiles":[],"affectedSymbols":[],"counts":{"targets":0,"hits":0,"returnedHits":0,"affectedFiles":0,"affectedSymbols":0},"partial":true,"truncated":true,"rankingModel":{"version":"r472-impact-v1","reasonWeights":{"re_export":55,"direct_import":50,"call_site":40,"type_only_use":30},"confidenceMultipliers":{"high":1,"medium":0.7,"low":0.4},"scoreRule":"reasonWeight * confidenceMultiplier, rounded to 2 decimals; no time, random or filesystem-order input","reasonOrder":["re_export","direct_import","call_site","type_only_use"],"tieBreaker":"score descending, reason order (re_export, direct_import, call_site, type_only_use), file path codepoint ascending, target file and target symbol ascending, first evidence line ascending","reasons":{"direct_import":"Dependent file has a resolved import of the target symbol or target file.","re_export":"Dependent file re-exports the target symbol or target file with an export-from statement.","call_site":"Call or runtime use of the target symbol name was found without a resolved import; low confidence.","type_only_use":"Symbol appears in a type-only import or type position; runtime impact is uncertain."},"cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"coverage":{"reads":"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.","cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"warnings":["Directory scan stopped at 2000 entries.","Skipped 1 file(s) in unsupported languages: Shell (1). Supported languages: TypeScript, JavaScript, Python.","Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes.","No definition of symbol \"r472NoHit\" was found in 413 scanned source file(s)."],"note":"Read-only static dependency hints for TypeScript, JavaScript and Python files using bounded regex and token rules. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package re-exports outside the workspace, type inference, runtime values, generated code or deleted/untracked files beyond the working-tree diff. A lower rank is stronger, but every hit is a hint, not certainty; verify before editing or deleting.","message":"No definitions found for symbol \"r472NoHit\"; no dependents can be ranked.","_untrustedContent":{"dataOnly":true,"source":"code_impact","hash":"50bd4890533d44b57bda2f439d1f2bf085b19a382cd66273a07298522226eb10"}}},"jsonrpc":"2.0","id":6}
{"result":{"_meta":{"provenance":{"version":1,"algorithm":"hmac-sha256","keyId":"98e6ab187b5923b0","subject":"marker:code_impact","contentHash":"b6c11efada7a790fb3820fb83eae238ad70c93524fcc8f69fce4a6664b9bd42a","signature":"739345977fd0a719a3411befde2c6d3358501be6cbc53cf94f597bea05a6704f"}},"content":[{"type":"text","text":"{\n  \"symbol\": \"analyzeCodeHealth\",\n  \"file\": null,\n  \"scope\": \"workspace\",\n  \"mode\": \"symbol\",\n  \"changedLines\": [\n    417,\n    419\n  ],\n  \"changedLinesSource\": \"symbol_definition\",\n  \"isRepo\": true,\n  \"changedFiles\": [],\n  \"targets\": [\n    {\n      \"file\": \"console/agent-env-mcp-server/src/lib/code-health.ts\",\n      \"symbol\": \"analyzeCodeHealth\",\n      \"line\": 417,\n      \"endLine\": 419,\n      \"kind\": \"function\",\n      \"exported\": true\n    }\n  ],\n  \"filesScanned\": 413,\n  \"bytesScanned\": 7476342,\n  \"hits\": [\n    {\n      \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n      \"reason\": \"direct_import\",\n      \"reasonText\": \"Direct import from console/agent-env-mcp-server/src/lib/code-health.ts for analyzeCodeHealth\",\n      \"targetFiles\": [\n        \"console/agent-env-mcp-server/src/lib/code-health.ts\"\n      ],\n      \"targetSymbols\": [\n        \"analyzeCodeHealth\"\n      ],\n      \"dependentSymbols\": [\n        {\n          \"name\": \"registerSymbolTools\",\n          \"line\": 326,\n          \"kind\": \"function\",\n          \"exported\": true\n        }\n      ],\n      \"exportedSymbols\": [\n        \"registerSymbolTools\"\n      ],\n      \"confidence\": \"high\",\n      \"lowConfidence\": false,\n      \"score\": 50,\n      \"evidence\": [\n        {\n          \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n          \"line\": 9,\n          \"text\": \"import {\"\n        },\n        {\n          \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n          \"line\": 10,\n          \"text\": \"analyzeCodeHealth,\"\n        },\n        {\n          \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n          \"line\": 640,\n          \"text\": \"const data = await analyzeCodeHealth(config.workspaceDir, {\"\n        }\n      ],\n      \"rank\": 1\n    }\n  ],\n  \"affectedFiles\": [\n    \"console/agent-env-mcp-server/src/tools/symbols.ts\"\n  ],\n  \"affectedSymbols\": [\n    {\n      \"name\": \"registerSymbolTools\",\n      \"file\": \"console/agent-env-mcp-server/src/tools/symbols.ts\",\n      \"line\": 326,\n      \"kind\": \"function\",\n      \"exported\": true,\n      \"reason\": \"direct_import\",\n      \"confidence\": \"high\",\n      \"lowConfidence\": false\n    }\n  ],\n  \"counts\": {\n    \"targets\": 1,\n    \"hits\": 1,\n    \"returnedHits\": 1,\n    \"affectedFiles\": 1,\n    \"affectedSymbols\": 1\n  },\n  \"partial\": true,\n  \"truncated\": true,\n  \"rankingModel\": {\n    \"version\": \"r472-impact-v1\",\n    \"reasonWeights\": {\n      \"re_export\": 55,\n      \"direct_import\": 50,\n      \"call_site\": 40,\n      \"type_only_use\": 30\n    },\n    \"confidenceMultipliers\": {\n      \"high\": 1,\n      \"medium\": 0.7,\n      \"low\": 0.4\n    },\n    \"scoreRule\": \"reasonWeight * confidenceMultiplier, rounded to 2 decimals; no time, random or filesystem-order input\",\n    \"reasonOrder\": [\n      \"re_export\",\n      \"direct_import\",\n      \"call_site\",\n      \"type_only_use\"\n    ],\n    \"tieBreaker\": \"score descending, reason order (re_export, direct_import, call_site, type_only_use), file path codepoint ascending, target file and target symbol ascending, first evidence line ascending\",\n    \"reasons\": {\n      \"direct_import\": \"Dependent file has a resolved import of the target symbol or target file.\",\n      \"re_export\": \"Dependent file re-exports the target symbol or target file with an export-from statement.\",\n      \"call_site\": \"Call or runtime use of the target symbol name was found without a resolved import; low confidence.\",\n      \"type_only_use\": \"Symbol appears in a type-only import or type position; runtime impact is uncertain.\"\n    },\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"coverage\": {\n    \"reads\": \"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.\",\n    \"cannotSee\": [\n      \"dynamic imports and require calls with computed paths\",\n      \"string-built module paths\",\n      \"tsconfig path aliases and package export maps\",\n      \"type inference, runtime values and monkey-patching\",\n      \"generated code and files skipped by size, ignore or symlink rules\"\n    ]\n  },\n  \"warnings\": [\n    \"Directory scan stopped at 2000 entries.\",\n    \"Skipped 1 file(s) in unsupported languages: Shell (1). Supported languages: TypeScript, JavaScript, Python.\",\n    \"Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes.\"\n  ],\n  \"note\": \"Read-only static dependency hints for TypeScript, JavaScript and Python files using bounded regex and token rules. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package re-exports outside the workspace, type inference, runtime values, generated code or deleted/untracked files beyond the working-tree diff. A lower rank is stronger, but every hit is a hint, not certainty; verify before editing or deleting.\",\n  \"message\": \"Ranked 1 dependent hit(s) across 1 file(s) for 1 target definition(s); result is partial.\",\n  \"_untrustedContent\": {\n    \"dataOnly\": true,\n    \"source\": \"code_impact\",\n    \"hash\": \"b6c11efada7a790fb3820fb83eae238ad70c93524fcc8f69fce4a6664b9bd42a\"\n  }\n}"}],"structuredContent":{"symbol":"analyzeCodeHealth","file":null,"scope":"workspace","mode":"symbol","changedLines":[417,419],"changedLinesSource":"symbol_definition","isRepo":true,"changedFiles":[],"targets":[{"file":"console/agent-env-mcp-server/src/lib/code-health.ts","symbol":"analyzeCodeHealth","line":417,"endLine":419,"kind":"function","exported":true}],"filesScanned":413,"bytesScanned":7476342,"hits":[{"file":"console/agent-env-mcp-server/src/tools/symbols.ts","reason":"direct_import","reasonText":"Direct import from console/agent-env-mcp-server/src/lib/code-health.ts for analyzeCodeHealth","targetFiles":["console/agent-env-mcp-server/src/lib/code-health.ts"],"targetSymbols":["analyzeCodeHealth"],"dependentSymbols":[{"name":"registerSymbolTools","line":326,"kind":"function","exported":true}],"exportedSymbols":["registerSymbolTools"],"confidence":"high","lowConfidence":false,"score":50,"evidence":[{"file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":9,"text":"import {"},{"file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":10,"text":"analyzeCodeHealth,"},{"file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":640,"text":"const data = await analyzeCodeHealth(config.workspaceDir, {"}],"rank":1}],"affectedFiles":["console/agent-env-mcp-server/src/tools/symbols.ts"],"affectedSymbols":[{"name":"registerSymbolTools","file":"console/agent-env-mcp-server/src/tools/symbols.ts","line":326,"kind":"function","exported":true,"reason":"direct_import","confidence":"high","lowConfidence":false}],"counts":{"targets":1,"hits":1,"returnedHits":1,"affectedFiles":1,"affectedSymbols":1},"partial":true,"truncated":true,"rankingModel":{"version":"r472-impact-v1","reasonWeights":{"re_export":55,"direct_import":50,"call_site":40,"type_only_use":30},"confidenceMultipliers":{"high":1,"medium":0.7,"low":0.4},"scoreRule":"reasonWeight * confidenceMultiplier, rounded to 2 decimals; no time, random or filesystem-order input","reasonOrder":["re_export","direct_import","call_site","type_only_use"],"tieBreaker":"score descending, reason order (re_export, direct_import, call_site, type_only_use), file path codepoint ascending, target file and target symbol ascending, first evidence line ascending","reasons":{"direct_import":"Dependent file has a resolved import of the target symbol or target file.","re_export":"Dependent file re-exports the target symbol or target file with an export-from statement.","call_site":"Call or runtime use of the target symbol name was found without a resolved import; low confidence.","type_only_use":"Symbol appears in a type-only import or type position; runtime impact is uncertain."},"cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"coverage":{"reads":"TypeScript, JavaScript and Python source files under the configured workspace or sandbox root, read as text only; symlinks, ignored directories, files above 512 KiB and total scan bytes are bounded.","cannotSee":["dynamic imports and require calls with computed paths","string-built module paths","tsconfig path aliases and package export maps","type inference, runtime values and monkey-patching","generated code and files skipped by size, ignore or symlink rules"]},"warnings":["Directory scan stopped at 2000 entries.","Skipped 1 file(s) in unsupported languages: Shell (1). Supported languages: TypeScript, JavaScript, Python.","Skipped console/agent-env-mcp-server/src/store/agent-coordination-hub.ts: file is larger than 524288 bytes."],"note":"Read-only static dependency hints for TypeScript, JavaScript and Python files using bounded regex and token rules. It cannot see dynamic imports, string-built or computed module paths, tsconfig path aliases, package re-exports outside the workspace, type inference, runtime values, generated code or deleted/untracked files beyond the working-tree diff. A lower rank is stronger, but every hit is a hint, not certainty; verify before editing or deleting.","message":"Ranked 1 dependent hit(s) across 1 file(s) for 1 target definition(s); result is partial.","_untrustedContent":{"dataOnly":true,"source":"code_impact","hash":"b6c11efada7a790fb3820fb83eae238ad70c93524fcc8f69fce4a6664b9bd42a"}}},"jsonrpc":"2.0","id":3}
```

Full raw driver output including id 4 and stderr trace is at
`/tmp/r472-real-tool.out` during this run; the canonical test proof is in
`console/tests/capabilities.test.ts` section 7b.

Additional edge evidence from the test fixture: workspace escape returns an
error (`../outside`), a symlink to an outside file is skipped in directory
scans and refused as an explicit path, a 600 KiB file is skipped with a
`larger than 524288 bytes` warning and `partial: true`, and empty results
return no error with zero matches. A 45-file fixture forces `code_impact`
above 18,000 chars and produces an `art_...` artifact with a preview of at
most 12 hits. Multiline imports, re-exports, call sites, type-only use and
low-confidence hits are asserted in the same section.

## 4. Work and files

- New pure module `console/agent-env-mcp-server/src/lib/code-references.ts`:
  symbol reference indexing, multiline static import/re-export parser,
  relative/workspace import resolver, exported-symbol detection, dependency
  graph heuristics, deterministic ranking model, coverage/note text and
  summaries.
- `console/agent-env-mcp-server/src/tools/symbols.ts`: new schemas and
  read-only handlers for `symbol_trace` and `code_impact`; artifact spill for
  both; `code_impact` stores the model/coverage and uses the real git service
  diff for working-tree changes.
- `console/agent-env-mcp-server/src/lib/tool-surface.ts` and
  `console/agent-env-mcp-server/src/lib/capabilities.ts`: concise override
  descriptions and updated capability jobs/limitation; capability map
  regenerated.
- `console/agent-env-mcp-server/src/lib/untrusted.ts` and
  `console/agent-env-mcp-server/src/store/context-guard.ts`: both outputs
  marked untrusted; both tools cache-exempt.
- `console/tests/capabilities.test.ts`: section 7b replaced with R472 coverage
  (88 suites stay 88). Also updated pinned generated values in existing tests
  where the changed schema/description changed measured discovery/profile
  costs (`execution-security` prefix-hash pin, `site-start-data`,
  `site-calculator-data`).
- Docs: new `console/docs/code-intelligence.md`; updated
  `console/docs/README.md`, `console/README.md`, `console/docs/security.md`,
  `console/docs/untrusted-content.md`, `console/docs/large-results.md`,
  `console/docs/context-cost-model.md`, `console/docs/hosts/README.md` and
  `console/docs/self-setup.md`.
- Regenerated: capability map, tools snapshot, profile token cost JSON/MD,
  context-cost prefix hashes and docs, site facts/catalogues/evidence/build id,
  host-schema scan, surface pin, security scan report and agent skill data
  where stale. One CHANGELOG entry is under `## Unreleased`.

## 5. Gates

| Gate | Command | Result |
| --- | --- | --- |
| TypeScript | `cd console && npx tsc --noEmit` | exit 0 |
| Lint | `cd console && npm run lint` | exit 0 |
| Docs | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; every link/anchor/number matches |
| Facts | `MCP_AIO_DIR=. bun run check:facts` | exit 0; 397 tools in 53 groups, 20 hosts, 88 suites, 7 profiles, 0.1.75 |
| Generated | `cd console && npm run verify:generated` | exit 0; 19/19 artifacts fresh |
| Security | `cd console && npm run security:scan` | exit 0; `high=0`, `poisoningBlocking=0`, `poisoningExempted=3`, `surfacePin=match`, `surfaceManifest=match` |
| Task cost | `cd console && npm run eval:task-cost` | exit 0; 15/15 checks pass |
| Context cost | `cd console && npx tsx scripts/context-cost-ci.mts --recorded` | exit 0; all 7 profiles, 116 USD figures and site cost data match |
| Focused suites | `cd console && npx tsx tests/capabilities.test.ts` | `PASS capabilities: lookup, generated map, planning notebook, symbol search, profile budgets` |
| Tool surface | `cd console && npx tsx tests/tool-surface.test.ts` | `PASS tool surface: tools=392 ...` |
| Execution security | `cd console && npx tsx tests/execution-security.test.ts` | exit 0; `ALL EXECUTION SECURITY TESTS PASSED` |
| Full tests | `cd console && npm test` | exit 0 (final tree; raw tail below) |

Raw final full-test tail and gate output:

```text
$ cd console && npm test
PASS R342 registry ledger: deleting a middle entry breaks the chain (verify exit 1)
PASS R342 registry ledger: two identical runs give the same hash
PASS R456 bridge audit: pinned diff, changed/added/removed tools, injection lines, cached stale fallback, compact/full and persisted audit log
PASS R219 poisoning scanner: benign=20 falsePositives=0 malicious=13 tools=392 skills=7 blocking=0 warnings=0 toolDescriptionsDigest=7f8dd1fce951 skillsDigest=2208f68bd51d
PASS R228 T14 surface manifest digests: match, mismatch warning, missing-entry warning, bridge optional
continuous-improvement.test.ts: ok (ledger, frozen set, cycle, adopt/revert, KPI trend, R225 context, redaction)
{"ts":"2026-12-23T02:12:56.070Z","level":"info","msg":"tool_call","traceId":"ad7d3745fb61eb8b66eb335071e78621","method":"tools/call","tool":"tool_search","durationMs":111,"status":"ok"}
{"ts":"2026-12-23T02:12:56.086Z","level":"info","msg":"tool_call","traceId":"e73a4142fb39ffbb825ef170564b9843","method":"tools/call","tool":"tool_describe","durationMs":4,"status":"ok"}
{"ts":"2026-12-23T02:12:57.380Z","level":"info","msg":"tool_call","traceId":"d851fed3ff6cd77b5a787f45b42f507c","method":"tools/call","tool":"tool_search","durationMs":81,"status":"ok"}
{"ts":"2026-12-23T02:12:57.394Z","level":"info","msg":"tool_call","traceId":"937e1c1312142f67abf1098385c5b0ef","method":"tools/call","tool":"tool_describe","durationMs":4,"status":"ok"}
PASS R399 progressive discovery: tokens=2554 band=2000..10000 order=identical hashes=7 sameBeforeAfter=yes append=stub__lookup@5 prefix=unchanged
PASS R225 context optimizer: budget=ok dedupe=ok citations=ok redaction=ok feedback=ok empty=ok frozenTasks=4 beforeTokens=2084 afterTokens=414 hitsBefore=4 hitsAfter=4
observability dashboard and alert rules: ok (metrics, labels, 3 rules, 6 panels)
context-ci-hook.test.ts: ok (pack -> feedback -> cycle, real experiment deltas, KPI report, failure handling)
# exit 0
```

```text
$ cd console && npm run security:scan
security:scan high=0 medium=116 files=415 packages=391 poisoningTools=392 poisoningSkills=7 poisoningBridge=0 poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md
```

```text
$ cd console && npm run verify:generated
PASS verify:generated: 19/19 artifacts fresh
```

```text
$ MCP_AIO_DIR=. bun run check:facts
facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles (local checkout)
```

```text
$ cd console && npx tsx scripts/context-cost-ci.mts --recorded
PASS context-cost CI (recorded): all 7 profile prefix hashes and token totals, every documented USD figure, and the site cost data match their committed values
```

## 6. Limits

- Heuristics, not a language server: static regex/token rules for TypeScript,
  JavaScript and Python only. No type inference, runtime values, tsconfig path
  aliases, package export maps, dynamic imports or string-built paths;
  non-supported languages are reported as unsupported and never guessed.
- The real-repository run is `partial: true` by design because the workspace is
  larger than the directory-entry/scan bounds and has a file over 512 KiB;
  warnings list the skipped bounds. A no-hit result with `partial: false` is
  proven on the focused `tools` path and in the test fixture.
- Working-tree default mode reads Git diffs; untracked files and changes
  outside tracked paths are not included. `file` without `changedLines` reads
  only that file's working-tree diff, so a clean tree honestly returns no
  targets; pass `changedLines` to analyze a planned edit.
- No live host or build execution was used by either tool. No version bump,
  threshold, budget or publish/tag change was made. The site and console view
  source other than generated artifacts were not hand-edited.

## Replay on 1c4ac3da (23 December 2026)

Using the same two stdio commands with the repository as workspace, the
multi-workspace revision returned a definition at code-health.ts:417, an
import at symbols.ts:10 and a reference at symbols.ts:643 (298 files scanned).
The impact result covered 417 files and ranked registerSymbolTools at
symbols.ts:329 first (direct_import, score 50). Both results were partial
and the impact result was truncated. The site excerpts reflect this replay.
The original R472 measurements above remain historical.
