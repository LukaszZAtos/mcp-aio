export const MANUAL_SUMMARY = [
  'You are connected to MCP-AIO, an all-in-one persistent agent environment.',
  'Call env_overview or knowledge_context first to orient yourself across workspace files, memory notes, skills, tasks, RAG collections, workflows, and inference providers.',
  'Use fs_list / fs_grep before reading large files, prefer fs_edit for targeted edits, keep secrets in SecretStore ({{secret:name}}), and respect Policy Gate approvals for high-risk mutations.',
].join(' ')

export const MANUAL = `# MCP-AIO Operator & Agent Manual

## Core Principles
1. **Orient first**: Call \`env_overview\` or \`knowledge_context\` at session start to inspect workspace roots, open tasks, skills, memory, and handovers.
2. **Protect context budget**: Narrow searches with \`fs_list\`, \`fs_grep\`, \`rag_search\`, or \`memory_search\` before reading full files.
3. **Versioned Skills & Evolution**: Store repeatable procedures in \`skill_create\`. Every edit creates an immutable snapshot (\`v1\`, \`v2\`, ...), inspectable via \`skill_versions\`, \`skill_diff\`, and \`skill_rollback\`.
4. **Governance & Policy Gate**: High-risk actions (\`sandbox_exec\`, mutating \`http_request\`, \`git_commit\`, SQL writes, cron jobs, external MCP bridge calls, Cloudflare Pages deploys) may require operator approval bound to the canonical parameter SHA-256 hash.
5. **Secrets**: Store credentials with \`secret_set\` and reference them via \`{{secret:name}}\` so secrets never leak into logs or transcripts.
6. **Handovers & Traces**: Record off-tool milestones with \`trace_record\`, diagnose bottlenecks with \`trace_analyze\`, and finish sessions with \`handover_save\`.
`
