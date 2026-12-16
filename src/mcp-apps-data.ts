/*
  Sample payloads for the three MCP Apps views. They follow the exact
  outputSchema in console/agent-env-mcp-server/src/mcp-apps/schemas.ts:
  status uses the repo facts and the agent UX eval.json totals; diff is the
  README.md diff from commit 61a7b23; budget uses the envelope values from the
  repository tests. The page labels every preview as sample data.
*/
export const SAMPLE_STATUS = {
  "ok": true,
  "generatedAt": "2026-12-15T23:43:35.022Z",
  "server": {
    "name": "mcp-aio",
    "version": "0.1.67"
  },
  "tools": {
    "total": 367,
    "groups": 50,
    "profiles": [
      {
        "id": "gateway",
        "name": "Progressive gateway + code mode",
        "toolCount": 3,
        "access": "write"
      },
      {
        "id": "minimal",
        "name": "Minimal (ultra-light)",
        "toolCount": 19,
        "access": "read"
      },
      {
        "id": "coding",
        "name": "Coding and sandbox",
        "toolCount": 40,
        "access": "write"
      },
      {
        "id": "orchestrator",
        "name": "Multi-agent orchestration",
        "toolCount": 50,
        "access": "write"
      },
      {
        "id": "research",
        "name": "Research",
        "toolCount": 173,
        "access": "read"
      },
      {
        "id": "ops",
        "name": "Operations",
        "toolCount": 217,
        "access": "write"
      },
      {
        "id": "full",
        "name": "Full catalogue",
        "toolCount": 367,
        "access": "write"
      }
    ]
  },
  "lastEval": {
    "id": "eval-agent-ux",
    "suiteId": "agent-ux",
    "suiteName": "Agent UX evaluation",
    "passed": true,
    "passedAssertions": 20,
    "totalAssertions": 20,
    "tokensUsed": 10694,
    "durationMs": 5779,
    "createdAt": "2026-12-15T23:43:35.022Z"
  },
  "lastTrace": {
    "id": "1042",
    "ts": "2026-12-15T23:43:35.342Z",
    "kind": "tool",
    "status": "ok",
    "tool": "mcp_apps_status",
    "durationMs": 9
  }
}

export const SAMPLE_DIFF = {
  "ok": true,
  "generatedAt": "2026-12-15T23:01:04.000Z",
  "isRepo": true,
  "path": "README.md",
  "staged": false,
  "truncated": false,
  "originalChars": 1179,
  "stats": {
    "files": 1,
    "additions": 2,
    "deletions": 2
  },
  "hunks": [
    {
      "header": "@@ -4,7 +4,7 @@ The marketing page for **MCP-AIO**, the MCP server and console in the",
      "lines": [
        {
          "kind": "context",
          "text": "[mcp-aio](https://github.com/LukaszZAtos/mcp-aio) repository: memory, skills,"
        },
        {
          "kind": "context",
          "text": "files, a sandbox, goals, an orchestrator, RAG, Docker and Cloudflare hosting,"
        },
        {
          "kind": "context",
          "text": "inference and a console — 88 tools in 22 groups from one MCP server, and a"
        },
        {
          "kind": "del",
          "text": "console catalogue of 364 tools in 49 groups."
        },
        {
          "kind": "add",
          "text": "console catalogue of 367 tools in 50 groups."
        },
        {
          "kind": "context",
          "text": ""
        },
        {
          "kind": "context",
          "text": "```sh"
        },
        {
          "kind": "context",
          "text": "bun install"
        }
      ]
    },
    {
      "header": "@@ -37,7 +37,7 @@ ten top-level links still fit at 1024 px.",
      "lines": [
        {
          "kind": "context",
          "text": "  adds no size, colour or spacing of its own."
        },
        {
          "kind": "context",
          "text": "- The tool registry: `console/agent-env-mcp-server/src/tools/env.ts`. All 88 tools"
        },
        {
          "kind": "context",
          "text": "  live there, in twenty-two groups, and the console catalogue adds the interface"
        },
        {
          "kind": "del",
          "text": "  and keeps its own count of 364 tools in 49 groups over the same registry."
        },
        {
          "kind": "add",
          "text": "  and keeps its own count of 367 tools in 50 groups over the same registry."
        },
        {
          "kind": "context",
          "text": "- The numbers the page quotes: `src/facts.ts`. `scripts/check-facts.mjs` compares"
        },
        {
          "kind": "context",
          "text": "  the version with `console/package.json`, the counts with"
        },
        {
          "kind": "context",
          "text": "  `console/agent-env-mcp-server/src/tools/env.ts` (tools and groups) and the"
        },
        {
          "kind": "context",
          "text": "  profile counts with `env.ts` and `src/profile-data.ts`."
        }
      ]
    }
  ],
  "diff": "diff --git a/README.md b/README.md\nindex e070a2e..819f592 100644\n--- a/README.md\n+++ b/README.md\n@@ -4,7 +4,7 @@ The marketing page for **MCP-AIO**, the MCP server and console in the\n [mcp-aio](https://github.com/LukaszZAtos/mcp-aio) repository: memory, skills,\n files, a sandbox, goals, an orchestrator, RAG, Docker and Cloudflare hosting,\n inference and a console — 88 tools in 22 groups from one MCP server, and a\n-console catalogue of 364 tools in 49 groups.\n+console catalogue of 367 tools in 50 groups.\n \n ```sh\n bun install\n@@ -37,7 +37,7 @@ ten top-level links still fit at 1024 px.\n   adds no size, colour or spacing of its own.\n - The tool registry: `console/agent-env-mcp-server/src/tools/env.ts`. All 88 tools\n   live there, in twenty-two groups, and the console catalogue adds the interface\n-  and keeps its own count of 364 tools in 49 groups over the same registry.\n+  and keeps its own count of 367 tools in 50 groups over the same registry.\n - The numbers the page quotes: `src/facts.ts`. `scripts/check-facts.mjs` compares\n   the version with `console/package.json`, the counts with\n   `console/agent-env-mcp-server/src/tools/env.ts` (tools and groups) and the\n"
}

export const SAMPLE_BUDGET = {
  "ok": true,
  "generatedAt": "2026-12-15T23:01:05.000Z",
  "total": 3,
  "envelopes": [
    {
      "id": "task:task-42",
      "scope": "task",
      "ref": "task-42",
      "note": "sample task budget",
      "limitUsd": 0.002,
      "limitTokens": 20000,
      "degradeAtPct": 80,
      "hardStopPct": 100,
      "spendUsd": 0.0012,
      "spendTokens": 12000,
      "usedPct": 60,
      "remainingUsd": 0.0008,
      "remainingTokens": 8000,
      "calls": 2,
      "state": "ok"
    },
    {
      "id": "agent:tester",
      "scope": "agent",
      "ref": "tester",
      "note": "sample agent budget",
      "limitUsd": 1,
      "limitTokens": 100000,
      "degradeAtPct": 80,
      "hardStopPct": 100,
      "spendUsd": 0.84,
      "spendTokens": 84000,
      "usedPct": 84,
      "remainingUsd": 0.16,
      "remainingTokens": 16000,
      "calls": 19,
      "state": "degrade"
    },
    {
      "id": "project:mcp-aio",
      "scope": "project",
      "ref": "mcp-aio",
      "note": "sample project budget",
      "limitUsd": 5,
      "limitTokens": 500000,
      "degradeAtPct": 80,
      "hardStopPct": 100,
      "spendUsd": 5,
      "spendTokens": 500000,
      "usedPct": 100,
      "remainingUsd": 0,
      "remainingTokens": 0,
      "calls": 64,
      "state": "stop"
    }
  ],
  "totals": {
    "limitUsd": 6.002,
    "spendUsd": 5.8412,
    "remainingUsd": 0.1608,
    "calls": 85
  },
  "journal": {
    "total": 5,
    "skippedLines": 0,
    "recent": [
      {
        "id": "j5",
        "at": "2026-12-15T22:58:10.000Z",
        "type": "set",
        "envelopeId": "project:mcp-aio",
        "reason": "set project:mcp-aio: $5, 500000 tokens, degrade at 80%, stop at 100%",
        "spendUsd": null,
        "limitUsd": 5
      },
      {
        "id": "j4",
        "at": "2026-12-15T22:59:24.000Z",
        "type": "spend",
        "envelopeId": "agent:tester",
        "reason": "degrade at 80%",
        "spendUsd": 0.84,
        "limitUsd": 1
      },
      {
        "id": "j3",
        "at": "2026-12-15T23:00:41.000Z",
        "type": "stop",
        "envelopeId": "project:mcp-aio",
        "reason": "hard stop at 100%",
        "spendUsd": 5,
        "limitUsd": 5
      }
    ]
  }
}
