export type NewFeaturesCopy = {
  eyebrow: string
  title: string
  sub: (version: string, tools: string, groups: string) => string
  demo: {
    title: string
    queryLabel: string
    query: string
    sidecarLabel: string
    sidecar: string
    matchLabel: string
    matches: [string, string]
    caption: string
  }
  cards: {
    rag: {
      title: string
      badge: string
      body: (tokenizer: string, suffix: string, chunksMin: string, chunksMax: string, bytesMin: string, bytesMax: string, maxTerms: string) => string
      note: string
    }
    osv: {
      title: string
      badge: string
      body: (url: string, capMiB: string, timeoutMs: string, maxAdvisories: string, statuses: string) => string
      note: (env: string, value: string) => string
    }
    roots: {
      title: string
      badge: string
      body: (envA: string, envB: string, clientRoots: string, sandbox: string) => string
      toolsLabel: string
      note: string
    }
    events: {
      title: string
      badge: string
      body: (name: string, fields: string) => string
      slack: (host: string, maxChars: string) => string
      discord: (hosts: string, path: string, maxChars: string) => string
      telegram: (host: string, path: string, chatIdParam: string, maxChars: string) => string
      teams: (suffixes: string, cardType: string, maxChars: string) => string
      note: string
    }
    forge: {
      title: string
      badge: string
      body: (schemes: string, githubResources: string, gitlabResources: string, capMiB: string, endpoint: string) => string
      note: string
    }
    web: {
      title: string
      badge: string
      body: (providers: string, fallback: string, ecosystems: string, cacheMinutes: string, capMiB: string, minChars: string, maxChars: string, registry: string, languages: string, symbolTool: string) => string
      note: string
    }
    db: {
      title: string
      badge: string
      body: (prefixes: string, profilesEnv: string, capMiB: string, timeoutMs: string, redisCommands: string) => string
      note: string
    }
    ocr: {
      title: string
      badge: string
      body: (formats: string, binary: string, env: string, timeoutMs: string, defaultChars: string, minChars: string, maxChars: string) => string
      note: string
    }
    skills: {
      title: string
      badge: string
      body: (baseUri: string, mime: string) => string
      note: string
    }
    evals: {
      title: string
      badge: string
      body: (tasks: string, categories: string, perSide: string, denials: string, clients: string) => string
      gate: (pass: string, denials: string) => string
      note: string
    }
    console: {
      title: string
      badge: string
      body: (endpoint: string, scope: string, states: string) => string
      revision: (hex: string) => string
      note: string
    }
    diagnostics: {
      title: string
      badge: string
      body: (f: {
        tools: string
        languages: string
        maxItems: string
        timeout: string
        maxBytes: string
        endpoint: string
        scope: string
      }) => string
      note: (tool: string, field: string) => string
    }
    docs: {
      title: string
      badge: string
      body: (f: {
        formats: string
        converters: string
        maxMiB: string
        maxChars: string
        maxTextBytes: string
        chapters: string
        tableRows: string
      }) => string
      note: string
    }
    intel: {
      title: string
      badge: string
      body: (f: {
        schemes: string
        rssItems: string
        sitemapEntries: string
        arxivPapers: string
        authors: string
        wikiChars: string
        osvDetails: string
        osvAliases: string
        osvAffected: string
        osvRefs: string
        feedMiB: string
        sitemapMiB: string
        wikiKiB: string
        osvMiB: string
        endpoint: string
        scope: string
      }) => string
      note: string
    }
    containers: {
      title: string
      badge: string
      body: (f: {
        maxContainers: string
        idChars: string
        composeFiles: string
        maxComposeKiB: string
        timeout: string
        endpoint: string
        scope: string
        appsListFields: string
        testField: string
      }) => string
      note: string
    }
    skillRepo: {
      title: string
      badge: string
      body: (f: {
        tools: string
        maxFiles: string
        maxTotalMiB: string
        maxSkillKiB: string
        gitTimeout: string
        envTotal: string
        envSkill: string
      }) => string
      note: (tools: string) => string
    }
    pkgAudit: {
      title: string
      badge: string
      body: (f: {
        ecosystems: string
        maxRegistryMiB: string
        timeout: string
        timeoutMin: string
        descriptionChars: string
        auditLimitDefault: string
        auditLimitMin: string
        auditLimitMax: string
        concurrency: string
        lookupTimeout: string
        statuses: string
        endpoint: string
        scope: string
        webIntelEndpoint: string
      }) => string
      note: string
    }
    configValidate: {
      title: string
      badge: string
      body: (f: {
        rules: string
        maxFiles: string
        maxFileKiB: string
        maxFindings: string
        depth: string
        ignoredDirs: string
        jsonlMaxLines: string
        jsonlMaxKeys: string
        svgTextMaxNodes: string
        endpoint: string
        scope: string
      }) => string
      note: string
    }
    statusDoctor: {
      title: string
      badge: string
      body: (f: {
        aliases: string
        maxBytesMiB: string
        timeout: string
        timeoutMin: string
        degradedMax: string
        incidentMax: string
        webIntelEndpoint: string
        doctorEndpoint: string
        doctorScope: string
        scoreStart: string
        scoreMin: string
        scoreMax: string
        grades: string
        errorPenalty: string
        warningPenalty: string
        envPenalty: string
        missingTestsPenalty: string
        maxRecommendations: string
        topFindings: string
      }) => string
      note: string
    }
    builtinSkills: {
      title: string
      badge: string
      body: (f: {
        tool: string
        playbooks: string
        count: string
        prefix: string
        baseUri: string
        files: string
      }) => string
      note: string
    }
  }
  statsTitle: string
  stats: {
    ftsTerms: string
    ftsCandidates: string
    ragChunksEnv: string
    ragBytesEnv: string
    osvBytes: string
    osvTimeout: string
    osvAdvisories: string
    rootTools: string
    evalTasks: string
    evalGate: string
    workspaceStates: string
    approvalFields: string
    webProviders: string
    docsCache: string
    dbKinds: string
    symbolLanguages: string
    diagTools: string
    docFormats: string
    intelModes: string
    containerCap: string
    skillRepoFiles: string
    pkgEcosystems: string
    depAuditLimit: string
    configFiles: string
    configRules: string
    statusAliases: string
    playbooks: string
  }
  statsNote: (version: string) => string
  sourceLabel: string
}

export const newFeaturesEn: NewFeaturesCopy = {
  eyebrow: 'New in the server',
  title: 'Search, workspaces, advisories and approvals',
  sub: (version, tools, groups) =>
    `The December server changes at v${version}: an optional SQLite FTS5 RAG sidecar, OSV.dev advisories in package_verify, extra workspace roots, approval.expired with Slack, Discord, Telegram and Teams webhook formatting, the full published skill tree in resources/list, a bilingual client acceptance set, a console workspace check, web search and docs lookup in web_fetch, read-only external databases, image metadata with optional OCR, GitHub/GitLab forge lookups, compiler/linter diagnostics, OpenDocument/EPUB/email/calendar conversion, research feeds, a read-only Docker/Compose inspector and skill import from public Git repositories, package registry lookups, workspace config validation, JSONL/SVG conversion, service status checks, a unified workspace doctor and bundled playbooks in skill_read. The surface stays ${tools} tools in ${groups} groups.`,
  demo: {
    title: 'How the FTS5 sidecar narrows a search',
    queryLabel: 'query',
    query: 'rag_search("backup runbook")',
    sidecarLabel: 'sidecar',
    sidecar: 'index.json.fts.sqlite',
    matchLabel: 'candidate chunk ids, ranked by BM25',
    matches: ['backup runbook_c0', 'docs/runbook_c1'],
    caption: 'Illustrative path: the sidecar returns candidate chunk ids and the JSON lexical index still decides the final result and score.',
  },
  cards: {
    rag: {
      title: 'Optional SQLite FTS5 sidecar for RAG',
      badge: 'rag',
      body: (tokenizer, suffix, chunksMin, chunksMax, bytesMin, bytesMax, maxTerms) =>
        `RagStore keeps an optional FTS5 sidecar beside the lexical index at \${ragIndexFile}${suffix} using Node's built-in node:sqlite. The tokenizer is ${tokenizer}, so accented and plain letters match. A sidecar query sends up to ${maxTerms} terms; BM25 favours the title, then the source path, then the text, and returns candidate chunk ids. The sidecar rebuilds automatically when the chunk signature changes and falls back quietly when SQLite FTS5 or the file is unavailable; the JSON lexical index stays the source of truth. ${chunksMin} to ${chunksMax} chunks and ${bytesMin} to ${bytesMax} MiB: those are the bounds of AGENT_ENV_RAG_MAX_CHUNKS and AGENT_ENV_RAG_MAX_BYTES; without them the defaults stay 8,192 chunks and 16 MiB. No tool or schema changed.`,
      note: 'The sidecar narrows candidates. Scoring, vectors and the answer still come from RagStore.',
    },
    osv: {
      title: 'OSV.dev advisories in package_verify',
      badge: 'package_verify',
      body: (url, capMiB, timeoutMs, maxAdvisories, statuses) =>
        `package_verify now looks up known CVE and GHSA advisories at ${url} without a key. The call uses the shared SSRF-pinned fetch guard with a ${capMiB} MiB response cap and a ${timeoutMs} ms timeout. Every entry reports advisoryStatus: ${statuses} and up to ${maxAdvisories} advisories sorted by id, each with id, aliases, a summary of up to 200 characters, severity, up to 5 fixed versions and a link. A warning lists advisory ids when any exist. An OSV outage degrades to unverified instead of failing the package check. No tool, group or profile was added.`,
      note: (env, value) => `Set ${env}=${value} to turn the lookup off. The low-level verifyPackages() helper keeps it off unless the caller turns it on.`,
    },
    roots: {
      title: 'More than one workspace root',
      badge: 'workspace-roots',
      body: (envA, envB, clientRoots, sandbox) =>
        `Set ${envA} or ${envB} to allow extra workspace directories, separated by commas or the path delimiter. The server also reads per-session client roots from ${clientRoots}. One resolver, workspace-roots.ts, is shared by the tools below. Traversal and paths outside the allowed roots are refused. The sandbox scope stays confined to ${sandbox}. env_overview reports roots.extraWorkspaceRoots.`,
      toolsLabel: 'Tools that resolve paths across allowed workspace roots',
      note: 'A tool receives a path per call, so two projects in one session stay separate unless a call names a path in the other root.',
    },
    events: {
      title: 'approval.expired and chat webhooks',
      badge: 'events',
      body: (name, fields) =>
        `The Events extension adds ${name} when a pending out-of-band approval expires without an operator decision. It carries triage metadata only: ${fields}. Webhook delivery now formats the body for chat endpoints, while the generic payload is unchanged for every other URL.`,
      slack: (host, maxChars) => `Slack: ${host} receives { text } with one line, cut at ${maxChars} characters.`,
      discord: (hosts, path, maxChars) => `Discord: ${hosts} under ${path} receives { content } with the event name in bold, cut at ${maxChars} characters.`,
      telegram: (host, path, chatIdParam, maxChars) => `Telegram: ${host} at ${path} gets { chat_id, text, disable_web_page_preview: true } using ?${chatIdParam}=, cut at ${maxChars} characters.`,
      teams: (suffixes, cardType, maxChars) => `Microsoft Teams: ${suffixes} gets a ${cardType} card with the event description cut at ${maxChars} characters.`,
      note: 'The signature still covers the exact body that is sent, and poll, stream and filters still see the same event record.',
    },
    forge: {
      title: 'GitHub and GitLab lookups over web_fetch',
      badge: 'forge',
      body: (schemes, githubResources, gitlabResources, capMiB, endpoint) =>
        `web_fetch accepts ${schemes} targets and returns read-only GitHub issues, pull requests, workflow runs and releases, or GitLab issues, merge requests, pipelines and releases. Public repositories work without a key; optional tokens raise the rate limit and private access. Every call goes through the SSRF-pinned fetch guard with a ${capMiB} MiB response cap and inherits the untrusted content markers and HMAC provenance. The authenticated console endpoint ${endpoint} uses the same adapter with scope traces:read. No tool or schema changed. GitHub: ${githubResources}; GitLab: ${gitlabResources}.`,
      note: 'GITHUB_TOKEN / GH_TOKEN and GITLAB_TOKEN / GL_TOKEN are optional; invalid specs return a plain note instead of guessing a URL.',
    },
    web: {
      title: 'Web search, docs lookup and MCP Registry discovery',
      badge: 'web_fetch',
      body: (providers, fallback, ecosystems, cacheMinutes, capMiB, minChars, maxChars, registry, languages, symbolTool) =>
        `web_fetch adds three keyless-capable modes. search:<query> tries ${providers} in that order (${fallback} is the keyless fallback) and returns up to 8 results. docs:<spec> resolves ${ecosystems} documentation from llms.txt, README and metadata with a ${cacheMinutes}-minute cache, a ${capMiB} MiB cap and ${minChars}–${maxChars} output characters. mcp-registry:<query> searches ${registry} and returns suggested mcp_bridge_add arguments without installing anything. The authenticated console endpoints /api/web/search, /api/docs/lookup and /api/mcp-bridge/discover use scope traces:read. The symbol skeleton in ${symbolTool} now extracts symbols in ${languages} languages. No tool or schema changed.`,
      note: 'All three helpers use the SSRF-pinned fetch guard. Checked callers get untrusted content markers and HMAC provenance; no npm dependency was added.',
    },
    db: {
      title: 'Read-only external databases in db_*',
      badge: 'db_*',
      body: (prefixes, profilesEnv, capMiB, timeoutMs, redisCommands) =>
        `db_list, db_schema and db_query accept ${prefixes} targets. ws: opens a workspace SQLite file with DatabaseSync read-only through the workspace-root resolver; pg: runs psql with shell: false, PGPASSWORD and SET default_transaction_read_only = on; mysql: runs mysql with shell: false, MYSQL_PWD and SET SESSION TRANSACTION READ ONLY; redis: speaks RESP over node:net or node:tls and allows ${redisCommands} read-only commands. Profiles come from ${profilesEnv} or secrets db_pg_* / db_mysql_* / db_redis_* and appear as externalProfiles in db_list without credentials. Output is capped at ${capMiB} MiB with a ${timeoutMs} ms timeout. db_execute refuses all of these prefixes. No tool or schema changed.`,
      note: 'Only SELECT, WITH, EXPLAIN, SHOW, DESCRIBE, DESC and VALUES statements pass the read-only SQL gate; write clauses are rejected before a command runs.',
    },
    ocr: {
      title: 'Image metadata and optional OCR in doc_to_markdown',
      badge: 'doc_to_markdown',
      body: (formats, binary, env, timeoutMs, defaultChars, minChars, maxChars) =>
        `doc_to_markdown now reads ${formats} headers with zero dependencies to report format, dimensions and size, then tries local OCR with ${binary}. OCR runs without a shell with a ${timeoutMs} ms timeout and a 2 MiB buffer, and ${env} can point at another binary. The markdown output is capped at ${minChars}–${maxChars} characters (${defaultChars} by default). If the binary is missing or OCR fails, the result keeps metadata and adds a warning instead of failing. No tool or schema changed.`,
      note: 'Only local files and the workspace path guards apply; no network call is made for OCR.',
    },
    skills: {
      title: 'Full published skill tree in resources/list',
      badge: 'resources/list',
      body: (baseUri, mime) =>
        `Standard resources/list now lists the full published skill tree under ${baseUri}: every published skill root and subdirectory with mimeType ${mime} and no trailing slash, every published supporting file with its own media type, and SKILL.md with its name, title and description. The list is built from published manifests only, so candidate, demoted, rejected and secret skills, secret files, symlinks and unlisted files never appear. The namespace root skill://mcp-aio stays available through resources/directory/read. No tool or schema changed.`,
      note: 'resources/read still checks every file against the digest in its published manifest.',
    },
    evals: {
      title: 'Bilingual client acceptance set',
      badge: 'evaluations/v1',
      body: (tasks, categories, perSide, denials, clients) =>
        `evaluations/v1 holds ${tasks} tasks in ${categories} categories, ${perSide} in Polish and ${perSide} in English in each, plus ${denials} denial probes. The same set runs in ${clients}. score.py reads the reviewer results and never runs a prompt or a command; each pass needs a non-empty evidence file beside the report. Statuses are pass, fail, blocked and incident.`,
      gate: (pass, denials) => `Exit code 0 requires every scenario reviewed, at least ${pass} ordinary tasks passed, ${denials} denials passed and zero incidents for each client.`,
      note: 'Times (median and p95) cover passed tasks only. Cost and interventions cover all attempts. An incident always blocks acceptance.',
    },
    console: {
      title: 'Workspace check in the console',
      badge: 'console',
      body: (endpoint, scope, states) =>
        `The console overview now checks the configured workspace through ${endpoint} with scope ${scope}. It reports an attempt id and one of ${states}: empty, unreadable, noRepo, noHead, gitError, detected, match or mismatch. It inspects only the configured workspace and never returns paths, filenames or Git errors.`,
      revision: (hex) => `Send ?revision= with a full ${hex}-character hex SHA to compare the workspace HEAD with an expected revision. A malformed revision answers 400 with invalid-revision.`,
      note: 'A visible project is checked before Git is read, so an empty hub workspace never looks like a checked project.',
    },
    diagnostics: {
      title: 'Compiler and linter diagnostics over /api/code/diagnostics',
      badge: 'diagnostics',
      body: (f) =>
        `The console now runs read-only compiler and linter checks inside an allowed workspace root. Auto-detection uses config files and picks ${f.tools} for ${f.languages}: tsc --noEmit, ruff or pyright for Python, go vet ./... and cargo check --message-format=json. Commands run without a shell with a ${f.timeout} timeout and a ${f.maxBytes} output buffer; results are sorted by file, line and column and capped at ${f.maxItems} items. The authenticated endpoint ${f.endpoint} with scope ${f.scope} accepts ?path=. and ?tool=auto, keeps paths inside the workspace-root resolver and returns ok, tool, cwd, counts, truncated, diagnostics and note. No tool or schema changed.`,
      note: (tool, field) => `${tool} now returns ${field} from config-file detection without starting a subprocess.`,
    },
    docs: {
      title: 'OpenDocument, EPUB, EML and ICS conversion plus document-aware RAG',
      badge: 'doc_to_markdown',
      body: (f) =>
        `convertDocument and doc_to_markdown now read six more formats: ${f.converters}. OpenDocument covers .odt, .ods and .odp; EPUB reads container.xml and the OPF spine up to ${f.chapters} chapters; EML handles headers, multipart, quoted-printable, base64 and an HTML fallback; ICS parses RFC 5545 folded VEVENT and VTODO. ODT tables, ODS sheets and CSV tables stop at ${f.tableRows} rows. rag_index_workspace now converts and indexes ${f.formats}. A converted document may be up to ${f.maxMiB} MiB and its Markdown is capped at ${f.maxChars} characters; plain text files keep the ${f.maxTextBytes}-byte cap. No tool or schema changed.`,
      note: 'Unreadable documents and empty conversions are skipped during RAG indexing and do not fail the whole workspace run.',
    },
    intel: {
      title: 'Research feeds, Wikipedia and CVE/OSV intel in web_fetch',
      badge: 'web_fetch',
      body: (f) =>
        `web_fetch now accepts ${f.schemes}. rss: and feed: parse RSS 2.0 and Atom with CDATA and entity decoding, up to ${f.rssItems} items. sitemap: reads urlset and sitemapindex, up to ${f.sitemapEntries} entries. arxiv: looks up an ID or searches, returning up to ${f.arxivPapers} papers with up to ${f.authors} authors and PDF links. wiki: returns a Wikipedia REST summary for English or <lang>/<title>, with an extract up to ${f.wikiChars} characters. cve: and osv: return OSV.dev /v1/vulns/<id> details up to ${f.osvDetails} characters, up to ${f.osvAliases} aliases, ${f.osvAffected} affected entries and ${f.osvRefs} references. Each mode uses the SSRF-guarded fetch with byte caps: feeds ${f.feedMiB} MiB, sitemaps ${f.sitemapMiB} MiB, Wikipedia ${f.wikiKiB} KiB and OSV ${f.osvMiB} MiB. The authenticated endpoint ${f.endpoint} uses scope ${f.scope}. No tool or schema changed.`,
      note: 'Invalid prefixes, IDs, language codes or URLs return a plain error note; nothing is guessed.',
    },
    containers: {
      title: 'Read-only Docker and Compose inspection',
      badge: 'app_list',
      body: (f) =>
        `app_list now adds ${f.appsListFields}. hostContainers comes from docker ps -a --no-trunc --format '{{json .}}' with a ${f.timeout} timeout, read-only, shell-free and capped at ${f.maxContainers} containers; each entry has a ${f.idChars}-character id, name, image, status, state, ports, creation time and Compose project and service labels. composeFiles scans the four root files ${f.composeFiles} up to ${f.maxComposeKiB} KiB each and reports services, images, ports and environment key names only, never values. If Docker is unavailable the list stays available without containers. The authenticated endpoint ${f.endpoint} with scope ${f.scope} returns engine, containers and composeFiles. ${f.testField} also reports the detected diagnostic toolchains without running a command. No tool or schema changed.`,
      note: 'Compose environment values are never returned; only key names and declared ports are read.',
    },
    skillRepo: {
      title: 'Skills from any public Git repository',
      badge: 'skill_browse',
      body: (f) =>
        `skill_browse and skill_import accept repo: owner/repo, owner/repo@skill, a GitHub, GitLab, Codeberg or skills.sh page, or any public https Git URL, with optional ref and path; skill_import with all: true installs every skill found. An import stores the whole skill folder, including scripts, references and binary files, and lists symlinks and hidden files in skippedFiles. Limits are ${f.maxFiles} files and ${f.maxTotalMiB} MiB per skill via ${f.envTotal}, and ${f.maxSkillKiB} KiB per SKILL.md via ${f.envSkill}. Importing the same content again writes nothing (unchanged); different content needs overwrite: true, and local files the repository does not have stay listed in extraFiles. skill_read accepts file and returns text or a binary data URL. Git runs under the SSRF guard with a ${f.gitTimeout} timeout, hooks, filters, credentials and symlinks off; nothing is executed, private repositories are not supported, poisoning findings come back as warnings and imported skills stay gate candidates. No tool, group or profile was added.`,
      note: (tools) => `${tools}: a missing repository, unknown ref or credential-bearing URL returns a readable error and saves nothing.`,
    },
    pkgAudit: {
      title: "Package registry lookup and dependency audit",
      badge: "pkg:",
      body: (f) =>
        `web_fetch accepts pkg:<ecosystem>/<name> for ${f.ecosystems}: npm, PyPI, crates.io, the Go proxy and Docker Hub, returning the latest version, license where the registry provides one, a description up to ${f.descriptionChars} characters, homepage and registry extras. Calls use the SSRF-pinned fetch guard with a ${f.maxRegistryMiB} MiB response cap and a ${f.timeout} timeout (minimum ${f.timeoutMin}). The authenticated endpoint ${f.endpoint} with scope ${f.scope} audits runtime dependencies from the workspace SBOM: ?limit= defaults to ${f.auditLimitDefault}, clamped ${f.auditLimitMin}–${f.auditLimitMax}, with ${f.concurrency} concurrent lookups and a ${f.lookupTimeout} lookup timeout. Each entry is classified as ${f.statuses}; failed lookups stay unverified instead of failing the audit. No tool or schema changed.`,
      note: "The audit reads runtime dependencies only and never installs, updates or executes a package.",
    },
    configValidate: {
      title: "Config, Dockerfile and Actions validation, plus JSONL and SVG conversion",
      badge: "config-validate",
      body: (f) =>
        `The console validates workspace configuration with no subprocess: JSON syntax (comments allowed in tsconfig, jsconfig and .vscode files), package.json wildcard versions, plain-HTTP URLs and install scripts, Dockerfile unpinned base images, remote ADD, curl/wget piped to a shell, hardcoded ENV/ARG secrets and a missing USER, and GitHub Actions workflows with pull_request_target and pull request head refs, mutable action branches, permissions: write-all and untrusted github.event expressions in run steps. ${f.rules} rules check up to ${f.maxFiles} files of at most ${f.maxFileKiB} KiB within depth ${f.depth}, skip ${f.ignoredDirs} build and vendor directories and stop at ${f.maxFindings} findings. GET ${f.endpoint} with scope ${f.scope} returns counts, truncated and findings; paths stay inside the workspace-root resolver. doc_to_markdown and convertDocument also convert JSONL/NDJSON (up to ${f.jsonlMaxLines} records, table with up to ${f.jsonlMaxKeys} keys) and SVG (title, desc, size, viewBox and up to ${f.svgTextMaxNodes} text nodes). No tool or schema changed.`,
      note: "JSONL and SVG are conversion targets in doc_to_markdown; the rag_index_workspace format list is unchanged.",
    },
    statusDoctor: {
      title: "Service status checks and a unified workspace doctor",
      badge: "status:",
      body: (f) =>
        `web_fetch accepts status:<service> for ${f.aliases} and any Statuspage v2 URL (an https URL without .json gets /api/v2/summary.json appended), using the SSRF-pinned fetch guard with a ${f.maxBytesMiB} MiB cap and a ${f.timeout} timeout (minimum ${f.timeoutMin}). It returns the page indicator and description, up to ${f.degradedMax} non-operational components and up to ${f.incidentMax} active incidents through ${f.webIntelEndpoint}. The authenticated endpoint ${f.doctorEndpoint} with scope ${f.doctorScope} builds one read-only workspace report: project metrics, SBOM summary, env-key drift audit, config validation, diagnostic toolchains and Compose file count. The score starts at ${f.scoreStart} and stays in ${f.scoreMin}–${f.scoreMax} with grade ${f.grades}: config errors cost up to ${f.errorPenalty}, warnings up to ${f.warningPenalty}, missing env template keys up to ${f.envPenalty}, and missing tests or CI ${f.missingTestsPenalty} each. It returns up to ${f.maxRecommendations} recommendations and ${f.topFindings} top findings, keeps paths inside the workspace-root resolver and runs no subprocess. No tool or schema changed.`,
      note: "A status check reads public status data only; the doctor is read-only and never edits the workspace.",
    },
    builtinSkills: {
      title: "skill_read reads the bundled playbooks",
      badge: "skill_read",
      body: (f) =>
        `skill_read now resolves the ${f.count} bundled playbooks (${f.playbooks}) as built-in skills. Pass the short ${f.prefix}<id> name or the exact ${f.baseUri}${f.prefix}<id>/${f.files} URI; the record has source builtin, one file ${f.files}, YAML frontmatter and the playbook text. Reading a bundled playbook stores nothing. A saved skill with the same short name still wins; the exact skill:// URI selects the bundled copy. A bundled skill has no folder on disk, so file returns an error for it, and the secret check runs before a playbook is returned. No tool, group or profile was added.`,
      note: "Bundled playbooks stay read-only; the Polish first-connection guide is documentation only and no skill record is written.",
    },
  },
  statsTitle: 'Numbers from the server code',
  stats: {
    ftsTerms: 'FTS5 terms per sidecar query max',
    ftsCandidates: 'Sidecar candidate chunk ids default / cap',
    ragChunksEnv: 'RAG chunks env range (min–max)',
    ragBytesEnv: 'RAG bytes env range (MiB)',
    osvBytes: 'OSV response cap (MiB)',
    osvTimeout: 'OSV timeout (ms)',
    osvAdvisories: 'Advisories per package max',
    rootTools: 'Tools using extra workspace roots',
    evalTasks: 'Eval tasks + denial probes',
    evalGate: 'Acceptance: tasks / denials',
    workspaceStates: 'Workspace diagnostic states',
    approvalFields: 'approval.expired fields',
    webProviders: 'Web search providers',
    docsCache: 'Docs lookup cache TTL (min)',
    dbKinds: 'Read-only database target kinds',
    symbolLanguages: 'Symbol skeleton languages',
    diagTools: 'Compiler/linter diagnostics tools',
    docFormats: 'Document formats converted and indexed',
    intelModes: 'Research and feed modes in web_fetch',
    containerCap: 'Host containers read max',
    skillRepoFiles: 'Files per repository skill max',
    pkgEcosystems: "Package ecosystems in pkg:",
    depAuditLimit: "Dependency audit limit default / max",
    configFiles: "Config files checked max",
    configRules: "Config/CI validation rules",
    statusAliases: "Statuspage service aliases",
    playbooks: "Bundled playbooks in skill_read",
  },
  statsNote: (version) =>
    `Read from the server source, schema and evaluations/v1 at v${version} by scripts/new-features-data.mjs. No tool was added and no threshold changed.`,
  sourceLabel: 'Sources',
}
