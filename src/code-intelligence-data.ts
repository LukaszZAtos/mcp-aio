/*
  Real code-intelligence example data for the site, from the 1c4ac3da replay of R472 on
  this repository. The outputs are shortened excerpts of the real stdio MCP
  responses; "..." marks omitted fields. Values match
  console/docs/proof/r472-symbol-trace-code-impact.md and the source lines in
  this checkout. Tool names and profiles come from src/catalog-data.ts.
*/
export const CODE_INTELLIGENCE_TOOLS = ['symbol_trace', 'code_impact'] as const

export const CODE_INTELLIGENCE_GROUP = 'files'
export const CODE_INTELLIGENCE_PROFILES = ['orchestrator', 'full'] as const

export const CODE_INTELLIGENCE_DOC = 'console/docs/code-intelligence.md'
export const CODE_INTELLIGENCE_PROOF = 'console/docs/proof/r472-symbol-trace-code-impact.md'

export const CODE_INTELLIGENCE_COMMANDS = {
  symbol_trace: 'symbol_trace {"symbol":"analyzeCodeHealth","path":"console/agent-env-mcp-server/src","maxResults":5}',
  code_impact: 'code_impact {"symbol":"analyzeCodeHealth","maxResults":5}',
} as const

export const CODE_INTELLIGENCE_SYMBOL_OUTPUT = String.raw`{
  "symbol": "analyzeCodeHealth",
  "scope": "workspace",
  "path": "console/agent-env-mcp-server/src",
  "filesScanned": 298,
  "found": true,
  "counts": {
    "definitions": 1,
    "references": 1,
    "imports": 1,
    "total": 3,
    "returned": 3
  },
  "matches": [
    {
      "file": "console/agent-env-mcp-server/src/lib/code-health.ts",
      "line": 417,
      "kind": "definition",
      "symbolKind": "function"
    },
    {
      "file": "console/agent-env-mcp-server/src/tools/symbols.ts",
      "line": 10,
      "kind": "import"
    },
    {
      "file": "console/agent-env-mcp-server/src/tools/symbols.ts",
      "line": 643,
      "kind": "reference"
    }
  ],
  "partial": true,
  "message": "Found 3 hit(s) for \"analyzeCodeHealth\" (1 definition, 1 import, 0 export, 1 reference) in 298 scanned file(s); result is partial.",
  ...
}`

export const CODE_INTELLIGENCE_IMPACT_OUTPUT = String.raw`{
  "symbol": "analyzeCodeHealth",
  "scope": "workspace",
  "mode": "symbol",
  "targets": [
    {
      "file": "console/agent-env-mcp-server/src/lib/code-health.ts",
      "symbol": "analyzeCodeHealth",
      "line": 417,
      "endLine": 419,
      "kind": "function"
    }
  ],
  "filesScanned": 417,
  "hits": [
    {
      "file": "console/agent-env-mcp-server/src/tools/symbols.ts",
      "reason": "direct_import",
      "reasonText": "Direct import from console/agent-env-mcp-server/src/lib/code-health.ts for analyzeCodeHealth",
      "dependentSymbols": [
        {
          "name": "registerSymbolTools",
          "line": 329,
          "kind": "function"
        }
      ],
      "exportedSymbols": [
        "registerSymbolTools"
      ],
      "confidence": "high",
      "score": 50,
      "rank": 1
    }
  ],
  "partial": true,
  "truncated": true,
  "message": "Ranked 1 dependent hit(s) across 1 file(s) for 1 target definition(s); result is partial.",
  ...
}`
