// Choose the newest commit on a branch whose latest CI run on that branch passed.
const API = 'https://api.github.com'
const SHA = /^[0-9a-f]{40}$/

async function getJson(fetchImpl, url) {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'mcp-aio-auto-update' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`GitHub CI check answered ${response.status}`)
  return response.json()
}

/**
 * `commits` is newest first. The search stops at `current`, so a release never
 * moves back to an older commit because of a later CI result.
 */
export function pickGreen(commits, runs, current) {
  const latest = new Map()
  for (const run of runs) {
    // A pull request run tests a merge result, not this commit, and a fork can name its branch main.
    if (run.event !== 'push' && run.event !== 'workflow_dispatch') continue
    const seen = latest.get(run.head_sha)
    if (!seen || run.id > seen.id) latest.set(run.head_sha, run)
  }
  for (const sha of commits) {
    if (sha === current) return current
    const run = latest.get(sha)
    if (run?.status === 'completed' && run.conclusion === 'success') return sha
  }
  return null
}

export async function findGreenRelease({ owner, repo, branch, current = null, fetch: fetchImpl = globalThis.fetch, log = () => {} }) {
  const base = `${API}/repos/${owner}/${repo}`
  const ref = encodeURIComponent(branch)
  const [commitList, runList] = await Promise.all([
    getJson(fetchImpl, `${base}/commits?sha=${ref}&per_page=100`),
    getJson(fetchImpl, `${base}/actions/workflows/ci.yml/runs?branch=${ref}&per_page=100`),
  ])
  if (!Array.isArray(commitList) || !Array.isArray(runList?.workflow_runs)) throw new Error('GitHub CI check returned an unexpected answer')
  const commits = commitList.map(commit => commit?.sha).filter(sha => SHA.test(sha))
  if (!commits.length) throw new Error('GitHub CI check returned no commits')
  const sha = pickGreen(commits, runList.workflow_runs, current) ?? current
  if (!sha) throw new Error(`no recent commit on ${branch} has passed CI`)
  if (sha !== commits[0]) log(`[supervisor] ${branch} is at ${commits[0]}, newest release allowed by CI is ${sha}`)
  return sha
}
