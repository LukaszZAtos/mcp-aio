# R6: Agent Skill clean-install proof

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`. No version bump, no publish, no tag, no force push. Host counts
(20), tool/group counts (382/52), setup defaults, budgets and suite counts
(88) are unchanged.

## 1. What changed

- `console/scripts/clean-machine.mjs` now reads the repository skill
  `.agents/skills/mcp-aio/SKILL.md` (19712 bytes, SHA-256
  `1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7`) and
  checks that:
  - the built runtime copy `console/dist-server/skills/mcp-aio/SKILL.md`
    matches it byte for byte;
  - the local tarball file list and the installed package under the fresh
    `HOME` both contain `dist-server/skills/mcp-aio/SKILL.md` with the same
    bytes and SHA-256;
  - in the clean-home stdio session (fresh `HOME`, no inherited `AGENT_ENV_*`
    variables), `skills/list` lists `mcp-aio` at
    `skill://mcp-aio/mcp-aio/SKILL.md`, `skills/get` returns that skill with
    `digest=sha256:1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7`
    and `size=19712`, and `resources/read` returns the exact repository bytes
    (`19712` bytes, same SHA-256, `mime=text/markdown`).
- `console/scripts/install-matrix.mjs` now checks the Docker image contains
  `/app/dist-server/skills/mcp-aio/SKILL.md` and compares its SHA-256 and size
  with the repository skill, in the existing Docker section of the existing
  `Host install matrix` job. No new CI job was added.
- `.github/workflows/ci.yml`: the existing `Host install matrix` job runs both
  scripts (the clean-home step is named `Prove the zero-config clean home and
  skill delivery`); the job comment records the skill checks.
- `console/docs/agent-skill.md` adds one line stating what is proved
  automatically (`clean-machine.mjs` in the Host install matrix job, plus the
  tarball and Docker image path checks) and what still needs a real host (a
  real agent host loading the skill at launch; no host binary runs here or in
  CI).
- `console/CHANGELOG.md`: bullet under `## 0.1.75 - 2026-12-20`
  (`Agent skill clean-install proof`).
- Queue `console/docs/continuous-improvement-tasks.json`: no existing task in
  the queue has an id for this follow-up (`R6` in the queue history is the
  older agent-playbook task), so the queue was not changed and no id was
  invented.

## 2. Local artifact results

Repository skill:

```text
path:   .agents/skills/mcp-aio/SKILL.md
bytes:  19712
sha256: 1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7
```

### Local tarball and installed package

From `node console/scripts/clean-machine.mjs --json` (exit 0):

```text
OK package: mcp-aio-console-0.1.75.tgz (80 files, 4751 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK skill package: tarball and installed package contain dist-server/skills/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7) and match the repository skill
```

The JSON summary reported `ok=true`, `passed=16`, `failed=0`,
`temp=removed`, `package.files=80`, `package.packedBytes=4865229`, and
`skill.distFileMatches=true`, `skill.tarballHasFile=true`,
`skill.installedFileMatches=true`.

### Local Docker image

Docker is not installed in this workspace (`docker: command not found`), so
the image check cannot run here. The local `node console/scripts/install-matrix.mjs`
run exited 0 with `SUMMARY passed=22 failed=0 temp=removed` and
`SKIP docker rows: no Docker daemon on this runner; container rows cannot run`.
The existing Host install matrix CI job builds `mcp-aio-console:ci` from
`console/Dockerfile` (which copies the built `dist-server` and the skill from
`.agents/skills/mcp-aio/SKILL.md`), then `install-matrix.mjs` runs this image
probe and must print:

```text
OK docker skill: image contains /app/dist-server/skills/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7) and it matches the repository skill
```

Actual push CI result: run [50817510524](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50817510524)
for head `bd9812935fc70855564d82845c18437aee0913a7`, job `Host install matrix`
[156831238859](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50817510524/job/156831238859)
succeeded. Job log lines (timestamps removed):

```text
OK docker run --rm mcp-aio-console:ci --help: container printed help
OK docker skill: image contains /app/dist-server/skills/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7) and it matches the repository skill
OK docker parity: PASS docker parity: image tools=382 groups=52 match local tools=382 groups=52; 7/7 prefix hashes match
SUMMARY passed=25 failed=0 temp=removed
OK env: fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has 0 AGENT_ENV_* variables; all paths under /tmp/mcp-aio-clean-machine-2yttap
OK package: mcp-aio-console-0.1.75.tgz (80 files, 4751 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK skill package: tarball and installed package contain dist-server/skills/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7) and match the repository skill
OK skills/list: skills/list lists mcp-aio at skill://mcp-aio/mcp-aio/SKILL.md (7 published skills)
OK skills/get: skills/get returned skill://mcp-aio/mcp-aio/SKILL.md with digest=sha256:1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7 size=19712 (matches repository SHA-256)
OK resources/read: resources/read returned exact bytes for skill://mcp-aio/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7, mime=text/markdown)
```

## 3. Clean-home server output

Command: `node console/scripts/clean-machine.mjs --json` (exit 0, temp
removed). OK lines from stderr (timestamps none):

```text
OK env: fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has 0 AGENT_ENV_* variables; all paths under /tmp/mcp-aio-clean-machine-*
OK package: mcp-aio-console-0.1.75.tgz (80 files, 4751 kB) installed as mcp-aio-console@0.1.75 from the tarball; entry is inside the clean install folder
OK skill package: tarball and installed package contain dist-server/skills/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7) and match the repository skill
OK hosts none present: setup detected no host; listed 20 candidates and wrote nothing
OK mcp initialize: handshake completed: server=io.github.LukaszZAtos/agent-env version=0.1.75 protocol=2025-06-18
OK skills/list: skills/list lists mcp-aio at skill://mcp-aio/mcp-aio/SKILL.md (7 published skills)
OK skills/get: skills/get returned skill://mcp-aio/mcp-aio/SKILL.md with digest=sha256:1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7 size=19712 (matches repository SHA-256)
OK resources/read: resources/read returned exact bytes for skill://mcp-aio/mcp-aio/SKILL.md (19712 bytes, sha256=1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7, mime=text/markdown)
OK tools/list: 392 tools
OK tool groups: env_overview reports 52 groups; tools/list returns 392 tools in 52 groups
OK env_overview manual setup: env_overview lists one manual line each for hosts with no write plan (microsoft-365-copilot, postman); no new tool or group
OK memory write: memory_set saved key=clean-machine/zero-config
OK memory search: memory_search found key=clean-machine/zero-config back (hits=1)
OK state folder: .agent-env was created in the new HOME without a manual step (23 files, 1 memory file(s); env_overview roots.home matches)
OK hosts fake configs: detected 18/18 config-file hosts; selected host=claude-code; no command-in-PATH detection
OK host write report: 18 hosts have a write plan (12 direct merge, 6 host CLI); 2 report none with a specific reason (microsoft-365-copilot, postman); full 20-host table in JSON
SUMMARY passed=16 failed=0 temp=removed
```

The `skill` object in the JSON summary:

```json
{
  "name": "mcp-aio",
  "uri": "skill://mcp-aio/mcp-aio/SKILL.md",
  "path": "dist-server/skills/mcp-aio/SKILL.md",
  "repoFile": ".agents/skills/mcp-aio/SKILL.md",
  "sha256": "1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7",
  "bytes": 19712,
  "distFileMatches": true,
  "tarballHasFile": true,
  "installedFileMatches": true,
  "listed": true,
  "getMatches": true,
  "readMatches": true,
  "readSha256": "1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7",
  "readBytes": 19712,
  "getDigest": "sha256:1e9ab0e84be3db4caa6b83c7c3bb1cbd768d6a1dad9d982941973182c0f4b0a7",
  "getSize": 19712
}
```

## 4. Gates and CI

Local gates (console unless noted):

- `npm run lint`: exit 0 (`tsc --noEmit`)
- `verify:docs` (`node scripts/verify-docs.mjs` from
  `agent-env-mcp-server`): exit 0 (`Every link resolves, every anchor exists,
  every number matches the registry...`)
- `check:facts` (`MCP_AIO_DIR=$PWD node scripts/check-facts.mjs` from repo
  root): exit 0, `0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test
  suites, 7 client profiles`
- `verify:generated`: exit 0, `12/12 artifacts fresh`
- `security:scan`: exit 0, `high=0 medium=113 files=386 packages=394
  poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0
  poisoningWarnings=0 surfacePin=match surfaceManifest=match`
- `npm test`: exit 0 (all console tests and 88 suites pass; no version,
  tool/group, host, budget or suite count changed)
- `node console/scripts/install-matrix.mjs`: exit 0, 22 passed, 0 failed;
  Docker rows skipped locally because no Docker daemon is installed

CI: push run [50817510524](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50817510524)
for head `bd9812935fc70855564d82845c18437aee0913a7` completed with conclusion
`success`; 23 of 23 jobs succeeded, including `Host install matrix`
[156831238859](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50817510524/job/156831238859)
(`OK docker skill` and all `clean-machine.mjs` skill lines above). The
separate `Site version` workflow stays the known pre-existing deployment
failure; it was not touched by this change.

Still needs a real host: no real agent host binary (Claude Code, Codex,
Cursor, VS Code, etc.) runs in this workspace or in CI, so the step where a
host discovers project skills on launch or calls Skills over MCP itself is
not automated here. The clean install, tarball, installed package, Docker
image and server `skills/list` / `skills/get` / `resources/read` paths are
proved automatically.
