/*
  Shared parser and sync rules for the root site release history.

  The only source is console/CHANGELOG.md. `scripts/release-history.mjs`
  turns the released `## x.y.z - YYYY-MM-DD` entries into
  src/release-history.generated.json at build time, and
  `scripts/check-release-sync.mjs` compares the footer and the generated
  history with the same file. `## Unreleased` is not a release and is ignored.
*/

const RELEASE_HEADING = /^##\s+(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$/
const SECTION_HEADING = /^###\s+(.+?)\s*$/
const BULLET = /^\s*[-*+]\s+(.*)$/

function flushParagraph(blocks, paragraph) {
  if (paragraph.length) {
    blocks.push({ kind: 'p', text: paragraph.join(' ').replace(/\s+/g, ' ').trim() })
    paragraph.length = 0
  }
}

function flushList(blocks, list) {
  if (list.length) {
    blocks.push({ kind: 'ul', items: list.map((item) => item.replace(/\s+/g, ' ').trim()) })
    list.length = 0
  }
}

function parseSectionBody(lines) {
  const blocks = []
  let paragraph = []
  let list = []
  let fence = null
  let fenceLines = []

  const flushInline = () => {
    flushParagraph(blocks, paragraph)
    flushList(blocks, list)
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (fence !== null) {
      if (trimmed.startsWith(fence)) {
        blocks.push({ kind: 'pre', text: fenceLines.join('\n') })
        fence = null
        fenceLines = []
      } else {
        fenceLines.push(line)
      }
      continue
    }
    if (/^```/.test(trimmed)) {
      flushInline()
      fence = trimmed.slice(0, 3)
      fenceLines = []
      continue
    }
    if (!trimmed) {
      flushInline()
      continue
    }
    const bullet = BULLET.exec(line)
    if (bullet) {
      flushParagraph(blocks, paragraph)
      list.push(bullet[1])
      continue
    }
    if (list.length) {
      /* A wrapped list line continues the previous item. */
      list[list.length - 1] += ` ${trimmed}`
      continue
    }
    paragraph.push(trimmed)
  }
  if (fence !== null) blocks.push({ kind: 'pre', text: fenceLines.join('\n') })
  flushInline()
  return blocks
}

/**
 * Parse released entries from CHANGELOG.md, newest first as written.
 * Returns [{ version, date, changes: [{ heading, blocks }] }].
 */
export function parseChangelog(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const releases = []
  let current = null
  let section = null
  let sectionLines = []
  let fence = null

  const closeSection = () => {
    if (current && section !== null) {
      current.changes.push({ heading: section.trim(), blocks: parseSectionBody(sectionLines) })
    }
    section = null
    sectionLines = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (fence !== null) {
      if (section !== null) sectionLines.push(line)
      if (trimmed.startsWith(fence)) fence = null
      continue
    }
    if (/^```/.test(trimmed)) {
      fence = trimmed.slice(0, 3)
      if (section !== null) sectionLines.push(line)
      continue
    }
    if (/^##\s/.test(line)) {
      closeSection()
      const match = RELEASE_HEADING.exec(line.trim())
      if (match) {
        current = { version: match[1], date: match[2], changes: [] }
        releases.push(current)
      } else {
        /* `## Unreleased` and any other second-level heading are not releases. */
        current = null
      }
      continue
    }
    if (!current) continue
    const heading = SECTION_HEADING.exec(line)
    if (heading) {
      closeSection()
      section = heading[1]
      continue
    }
    if (section === null) {
      /* No text before the first ### heading exists in the current file; keep
         any unexpected introduction as a change so no text is silently lost. */
      if (trimmed) {
        section = 'Changes'
        sectionLines.push(line)
      }
      continue
    }
    sectionLines.push(line)
  }
  closeSection()
  return releases
}

/** Compare two dotted numeric versions; prerelease suffixes compare after the core. */
export function compareVersions(a, b) {
  const split = (value) => String(value ?? '').replace(/^v/i, '').trim().split(/-|\+/)
  const [coreA, suffixA = ''] = split(a)
  const [coreB, suffixB = ''] = split(b)
  const numsA = coreA.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const numsB = coreB.split('.').map((part) => Number.parseInt(part, 10) || 0)
  for (let i = 0; i < Math.max(numsA.length, numsB.length); i += 1) {
    const diff = (numsA[i] ?? 0) - (numsB[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  if (suffixA === suffixB) return 0
  if (!suffixA) return 1
  if (!suffixB) return -1
  return suffixA > suffixB ? 1 : -1
}

export function releaseHistorySource(releases) {
  return `${JSON.stringify({ source: 'console/CHANGELOG.md', releases }, null, 2)}\n`
}

/**
 * Read the tool and group counts from a check:facts run, whether it passed or
 * failed. The final `facts match:` line is preferred; the per-check lines are
 * the fallback. Returns null when the output has neither count pair.
 */
export function parseCheckFactsCounts(output) {
  const text = String(output ?? '')
  const summary = text.match(/facts match:.*?\bwith\s+(\d+)\s+tools\s+in\s+(\d+)\s+groups(?:\s*,\s*(\d+)\s+hosts)?\b/i)
  const hostsLine = text.match(/^(?:ok|FAIL)\s+hosts\s+page=\d+\s+repo=(\d+)/mi)
  const hosts = summary?.[3] ? Number(summary[3]) : hostsLine ? Number(hostsLine[1]) : null
  if (summary) return { tools: Number(summary[1]), groups: Number(summary[2]), hosts }
  const tools = text.match(/^(?:ok|FAIL)\s+tools\s+page=\d+\s+repo=(\d+)/mi)
  const groups = text.match(/^(?:ok|FAIL)\s+groups\s+page=\d+\s+repo=(\d+)/mi)
  if (tools && groups) return { tools: Number(tools[1]), groups: Number(groups[1]), hosts }
  return null
}

/**
 * Evaluate the Site release sync rules. `checkFacts` is the result of running
 * scripts/check-facts.mjs against the local checkout:
 *   { ok: boolean, exitCode: number|null, output: string, command: string }
 * `toolsCatalog` is the parsed generated catalogue when the gate checks it;
 * `undefined` keeps the R377 caller shape without that check.
 */
export function evaluateReleaseSync(args) {
  const {
    changelog,
    history,
    factsVersion,
    productVersion,
    checkFacts,
    toolsCatalog,
    toolsCatalogFresh,
    toolsCatalogError = '',
    hostsCatalog,
    hostsCatalogFresh,
    hostsCatalogError = '',
  } = args ?? {}
  const releases = parseChangelog(changelog)
  const failures = []
  const details = []

  if (releases.length === 0) {
    failures.push('CHANGELOG.md has no released `## x.y.z - YYYY-MM-DD` entry')
  } else {
    const latest = releases[0]
    if (factsVersion && compareVersions(latest.version, factsVersion) > 0) {
      failures.push(
        `CHANGELOG.md has version ${latest.version} (${latest.date}), newer than the site footer version ${factsVersion} (src/facts.ts FACTS.version)`,
      )
    }
    if (productVersion && compareVersions(latest.version, productVersion) > 0) {
      failures.push(
        `CHANGELOG.md has version ${latest.version} (${latest.date}), newer than the site footer product ${productVersion} (src/product.ts PRODUCT.version)`,
      )
    }
  }

  const historyReleases = Array.isArray(history?.releases) ? history.releases : []
  const lastTwo = releases.slice(0, 2)
  for (const expected of lastTwo) {
    const found = historyReleases.find((entry) => entry?.version === expected.version)
    if (!found) {
      failures.push(`site release history is missing CHANGELOG entry ${expected.version} (${expected.date})`)
      continue
    }
    if (found.date !== expected.date) {
      failures.push(`site release history ${expected.version} date is ${found.date ?? '(missing)'}, CHANGELOG.md has ${expected.date}`)
    }
    if (JSON.stringify(found.changes ?? []) !== JSON.stringify(expected.changes)) {
      failures.push(`site release history ${expected.version} change list differs from CHANGELOG.md`)
    }
  }
  if (lastTwo.length) {
    const expectedNames = lastTwo.map((entry) => entry.version).join(', ')
    const present = lastTwo.every((entry) => historyReleases.some((item) => item?.version === entry.version))
    if (present) details.push(`history contains last two CHANGELOG entries: ${expectedNames}`)
    if (historyReleases.length !== releases.length) {
      failures.push(`site release history has ${historyReleases.length} releases, CHANGELOG.md has ${releases.length}`)
    } else if (JSON.stringify(historyReleases) !== JSON.stringify(releases)) {
      failures.push('site release history differs from CHANGELOG.md; run `node scripts/release-history.mjs`')
    }
  }

  if (!checkFacts || checkFacts.ok !== true) {
    const exit = checkFacts?.exitCode ?? 'no status'
    failures.push(`site tool count or context cost differs from check:facts (exit ${exit})`)
    if (checkFacts?.output) {
      const lines = String(checkFacts.output)
        .split('\n')
        .filter((line) => /^FAIL |^Error|disagree|stale/i.test(line))
        .slice(-8)
      details.push(...lines.map((line) => `check-facts: ${line}`))
    }
  }

  if (toolsCatalog !== undefined) {
    if (!toolsCatalog || !Array.isArray(toolsCatalog.groups)) {
      failures.push('tools catalogue file is missing or invalid; run `node scripts/tools-catalog.mjs`')
    } else {
      const names = new Set()
      let entries = 0
      let malformed = false
      for (const group of toolsCatalog.groups) {
        if (!group || typeof group.id !== 'string' || !group.id || !Array.isArray(group.tools)) {
          malformed = true
          continue
        }
        for (const tool of group.tools) {
          if (!tool || typeof tool.name !== 'string' || !tool.name || typeof tool.summary !== 'string' || !tool.summary.trim()) {
            malformed = true
            continue
          }
          names.add(tool.name)
          entries += 1
        }
      }
      const actualTools = names.size
      const actualGroups = toolsCatalog.groups.length
      if (malformed) {
        failures.push('tools catalogue has a malformed group or tool entry; run `node scripts/tools-catalog.mjs`')
      }
      const declared = toolsCatalog.counts
      if (
        declared &&
        (declared.tools !== actualTools || declared.groups !== actualGroups || declared.entries !== entries)
      ) {
        failures.push(
          `tools catalogue counts field is stale: declared ${declared.tools} tools/${declared.groups} groups/${declared.entries} entries, file has ${actualTools}/${actualGroups}/${entries}; run \`node scripts/tools-catalog.mjs\``,
        )
      }
      const expected = parseCheckFactsCounts(checkFacts?.output)
      if (!expected) {
        failures.push('cannot read tool and group counts from check:facts output for the tools catalogue check')
      } else {
        if (actualTools !== expected.tools) {
          failures.push(`tools catalogue has ${actualTools} tools but check:facts counted ${expected.tools} (tool count differs from check:facts)`)
        }
        if (actualGroups !== expected.groups) {
          failures.push(`tools catalogue has ${actualGroups} groups but check:facts counted ${expected.groups} (group count differs from check:facts)`)
        }
        if (actualTools === expected.tools && actualGroups === expected.groups) {
          details.push(`tools catalogue matches check:facts: ${actualTools} tools in ${actualGroups} groups (${entries} group entries)`)
        }
      }
    }
    if (toolsCatalogError) failures.push(`tools catalogue check failed: ${toolsCatalogError}`)
    if (toolsCatalogFresh === false) {
      failures.push('tools catalogue file is stale against the tool registry and tools snapshot; run `node scripts/tools-catalog.mjs`')
    }
  }

  if (hostsCatalog !== undefined) {
    if (!hostsCatalog || !Array.isArray(hostsCatalog.hosts)) {
      failures.push('hosts catalogue file is missing or invalid; run `node scripts/hosts-catalog.mjs`')
    } else {
      const ids = new Set()
      let malformed = false
      for (const host of hostsCatalog.hosts) {
        if (
          !host ||
          typeof host.id !== 'string' ||
          !host.id ||
          typeof host.name !== 'string' ||
          !host.name.trim() ||
          typeof host.configPath !== 'string' ||
          !host.configPath.trim() ||
          typeof host.config !== 'string' ||
          !host.config.trim() ||
          ids.has(host.id)
        ) {
          malformed = true
          continue
        }
        ids.add(host.id)
      }
      const actualHosts = hostsCatalog.hosts.length
      if (malformed) {
        failures.push('hosts catalogue has a malformed or duplicate host entry; run `node scripts/hosts-catalog.mjs`')
      }
      const declared = hostsCatalog.counts
      if (declared && declared.hosts !== actualHosts) {
        failures.push(
          `hosts catalogue counts field is stale: declared ${declared.hosts} hosts, file has ${actualHosts}; run \`node scripts/hosts-catalog.mjs\``,
        )
      }
      const expected = parseCheckFactsCounts(checkFacts?.output)
      if (!expected || expected.hosts === null || expected.hosts === undefined) {
        failures.push('cannot read host count from check:facts output for the hosts catalogue check')
      } else {
        if (actualHosts !== expected.hosts) {
          failures.push(`hosts catalogue has ${actualHosts} hosts but check:facts counted ${expected.hosts} (host count differs from check:facts)`)
        } else if (!malformed) {
          details.push(`hosts catalogue matches check:facts: ${actualHosts} hosts`)
        }
      }
    }
    if (hostsCatalogError) failures.push(`hosts catalogue check failed: ${hostsCatalogError}`)
    if (hostsCatalogFresh === false) {
      failures.push('hosts catalogue file is stale against the host sources; run `node scripts/hosts-catalog.mjs`')
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    details,
    latest: releases[0] ?? null,
    historyCount: historyReleases.length,
    changelogCount: releases.length,
  }
}
