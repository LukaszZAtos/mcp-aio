# R479 — install skills from any public git repository

**Date:** 2026-12-23. Console 0.1.75, 397 tools in 53 groups (unchanged).

`skill_browse` and `skill_import` accept `repo`, `ref` and `path`; `skill_import` accepts `all`; `skill_read` accepts `file`.
Code: `agent-env-mcp-server/src/sources/repo.ts`. Test: `tests/skill-repo-import.test.ts`, run by `tests/external-catalog.test.ts`.

Live run through the registered tool handlers, into a temporary store:

| Call | Result |
| --- | --- |
| `skill_import {repo: "anthropics/skills", all: true}` | 20 skills with their scripts and references |
| `skill_import {repo: ".../obra/superpowers/tree/main/skills/brainstorming"}` | 1 skill, 7 extra files |
| `skill_import {sourceId: "anthropic-skills", name: "pdf"}` | 1 skill, 11 extra files |
| `skill_import {sourceId: "skills-sh", name: "vercel-react-best-practices", query: "react"}` | 1 skill, 75 extra files |
| `skill_import {repo: "https://skills.sh/vercel-labs/agent-skills/vercel-composition-patterns"}` | 1 skill, 13 extra files |
| `skill_browse {repo: "https://gitlab.com/gitlab-org/ai/skills"}` | 74 skills |
| missing repository, unknown ref | readable error, nothing saved |

Blobs are requested in one batch: 362 objects took 0.9 s, while a plain checkout of 61 files in a partial clone took 31.5 s.

Limits: public https repositories only.
