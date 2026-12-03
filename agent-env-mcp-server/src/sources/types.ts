/** A place skills or MCP tool servers can be fetched from. */
export type SourceKind = 'github' | 'git' | 'url' | 'skills-sh' | 'mcp'

export const SOURCE_KINDS: readonly SourceKind[] = ['github', 'git', 'url', 'skills-sh', 'mcp']

export const KIND_SUMMARY: Record<SourceKind, string> = {
  github: 'a GitHub repository: every folder with a SKILL.md is a skill',
  git: 'any git remote (GitLab, Gitea, Bitbucket, a file:// checkout): folders with a SKILL.md',
  url: 'one SKILL.md, or a JSON index listing {name, description, url} entries',
  'skills-sh': 'the skills.sh search catalog, resolved back to the GitHub repository that holds the skill',
  mcp: 'the official MCP registry: tool servers, with a ready host-registration snippet',
}

export interface SourceRecord {
  id: string
  kind: SourceKind
  label: string
  /** github: "owner/repo"; git: clone URL; url: catalog URL; skills-sh/mcp: service base URL. */
  target: string
  /** github only: folder inside the repository ("" is the whole repo). */
  path: string
  /** github only: branch, tag or commit; empty means the default branch. */
  ref: string
  builtin: boolean
  addedAt: string
  addedBy: string | null
  lastSyncAt: string | null
  lastError: string | null
}

export interface SourceInput {
  id?: string | undefined
  kind: SourceKind
  target: string
  path?: string | undefined
  ref?: string | undefined
  label?: string | undefined
  author?: string | null | undefined
  overwrite?: boolean | undefined
}

/** One skill the catalog knows about, before anything is downloaded. */
export interface CatalogEntry {
  name: string
  description: string
  /** Where it lives inside the source: a folder (github/git), a URL, or a repo path. */
  path: string
  /** Direct link a human can open, when the source has one. */
  url: string | null
  /** Stable identifier written into the imported SKILL.md, used to detect a re-import. */
  provenance: string
  /** Extra files inside the skill folder, relative to it, with sizes when known. */
  files?: { path: string; size: number }[]
}

export interface Catalog {
  sourceId: string
  kind: SourceKind
  fetchedAt: string
  entries: CatalogEntry[]
}

export interface RemoteSkill {
  name: string
  description: string
  instructions: string
  files: Record<string, string>
  provenance: string
  sourceUrl: string | null
  /** Commit or tag the files came from, when the source can name one. */
  ref: string | null
  skippedFiles: string[]
}

export interface McpPackage {
  registryType: string
  identifier: string
  version: string
  transport: string
  env: { name: string; required: boolean; secret: boolean }[]
}

export interface McpRemote {
  type: string
  url: string
}

/** One tool server from an MCP registry, with what a host needs to register it. */
export interface McpServerHit {
  name: string
  title: string
  description: string
  version: string
  repository: string | null
  homepage: string | null
  packages: McpPackage[]
  remotes: McpRemote[]
}
