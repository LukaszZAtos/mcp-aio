#!/usr/bin/env bash
# R397: prove the console container image matches the local console build.
#
# The check runs a real container from the image, calls /api/overview for the
# tool/group counts and tools/list for all 7 profiles, and compares the counts
# and ordered-prefix SHA-256 hashes with a local server from the same build.
#
# Usage:
#   console/scripts/docker-parity.sh              # build the image if missing, then check
#   console/scripts/docker-parity.sh --build      # rebuild the image first
#   console/scripts/docker-parity.sh --no-build   # fail if the image is missing
#   console/scripts/docker-parity.sh --dry        # local build only; print Docker plan
#   console/scripts/docker-parity.sh --image TAG  # use another image tag
#
# A runner without a Docker daemon prints SKIP and exits 0. When Docker is
# present the image must run; there is no skip for a missing or broken image.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
CONSOLE_DIR="$REPO_ROOT/console"
IMAGE="${DOCKER_PARITY_IMAGE:-mcp-aio-console:ci}"
TOKEN="parity-test-token-not-a-secret"
MODE="normal"
BUILD_MODE="auto"
RUN_HELP=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry)
      MODE="dry"
      ;;
    --image)
      [[ $# -ge 2 ]] || { echo "docker-parity: --image needs a value" >&2; exit 2; }
      IMAGE="$2"
      shift
      ;;
    --build)
      BUILD_MODE="always"
      ;;
    --no-build)
      BUILD_MODE="never"
      ;;
    --skip-help)
      RUN_HELP=0
      ;;
    -h|--help)
      sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "docker-parity: unknown argument: $1" >&2
      exit 2
      ;;
  esac
  shift
done

fail() {
  echo "FAIL docker parity: $*" >&2
  exit 1
}

if [[ "$MODE" != "dry" ]]; then
  if ! command -v docker >/dev/null 2>&1 || ! docker version >/dev/null 2>&1; then
    echo "SKIP docker parity: no Docker daemon on this runner; Docker rows cannot run"
    exit 0
  fi
fi

if [[ ! -f "$CONSOLE_DIR/dist-server/server.mjs" ]]; then
  if [[ -d "$CONSOLE_DIR/node_modules" ]]; then
    echo "building the local console server for parity"
    (cd "$CONSOLE_DIR" && npm run build:server >/dev/null) || fail "local console server build failed"
  else
    fail "missing $CONSOLE_DIR/dist-server/server.mjs; run npm ci and npm run build:server in console/"
  fi
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/mcp-aio-docker-parity-XXXXXX")"
LOCAL_PID=""
CONTAINER_NAME="mcp-aio-parity-$$"
DATA_VOL="mcp-aio-parity-data-$$"
CACHE_VOL="mcp-aio-parity-cache-$$"
VOLUMES_CREATED=0

cleanup() {
  if [[ -n "$LOCAL_PID" ]]; then
    kill "$LOCAL_PID" 2>/dev/null || true
    wait "$LOCAL_PID" 2>/dev/null || true
  fi
  if command -v docker >/dev/null 2>&1; then
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
    if [[ "$VOLUMES_CREATED" = 1 ]]; then
      docker volume rm "$DATA_VOL" "$CACHE_VOL" >/dev/null 2>&1 || true
    fi
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

cat > "$TMP/probe.mjs" <<'NODE'
import { createHash } from 'node:crypto'

const [base, token] = process.argv.slice(2)
const profiles = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']

function payloadOf(contentType, text) {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text)
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}')
}

const overviewResponse = await fetch(`${base}/api/overview`, {
  headers: { Authorization: `Bearer ${token}` },
})
if (!overviewResponse.ok) throw new Error(`/api/overview answered HTTP ${overviewResponse.status}`)
const overview = await overviewResponse.json()
if (typeof overview.totalTools !== 'number' || !Array.isArray(overview.toolGroups)) {
  throw new Error('/api/overview did not return totalTools and toolGroups')
}

const rows = []
for (const profile of profiles) {
  const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/list',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'docker-parity', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await response.text()
  const payload = payloadOf(response.headers.get('content-type') ?? '', text)
  const tools = payload.result?.tools
  if (!response.ok || !Array.isArray(tools)) {
    throw new Error(`tools/list for ${profile} failed (HTTP ${response.status})`)
  }
  rows.push({
    profile,
    tools: tools.length,
    hash: createHash('sha256').update(JSON.stringify(tools)).digest('hex'),
  })
}

console.log(JSON.stringify({
  tools: overview.totalTools,
  groups: overview.toolGroups.length,
  profiles: rows,
}, null, 2))
NODE

cat > "$TMP/compare.mjs" <<'NODE'
import { readFileSync } from 'node:fs'

const [localPath, imagePath, mode] = process.argv.slice(2)
const local = JSON.parse(readFileSync(localPath, 'utf8'))
const expectedTools = 382
const expectedGroups = 52
const expectedProfiles = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']
let failed = false

function mismatch(message) {
  failed = true
  console.error(`MISMATCH docker parity: ${message}`)
}
function rowOf(metrics, profile) {
  return metrics.profiles.find((row) => row.profile === profile)
}

if (local.tools !== expectedTools) mismatch(`local tool count is ${local.tools}, expected ${expectedTools}`)
if (local.groups !== expectedGroups) mismatch(`local group count is ${local.groups}, expected ${expectedGroups}`)
if (local.profiles.length !== expectedProfiles.length) {
  mismatch(`local tools/list returned ${local.profiles.length} profiles, expected ${expectedProfiles.length}`)
}
const localFull = rowOf(local, 'full')
if (!localFull || localFull.tools !== expectedTools) {
  mismatch(`local full tools/list returned ${localFull?.tools ?? 'no'} tools, expected ${expectedTools}`)
}

console.log(`LOCAL tools=${local.tools} groups=${local.groups}`)
console.log(`LOCAL tools/list full tools=${localFull?.tools ?? 'missing'}`)
for (const profile of expectedProfiles) {
  const row = rowOf(local, profile)
  if (!row) {
    mismatch(`local tools/list has no ${profile} profile`)
    continue
  }
  console.log(`LOCAL hash ${profile}=${row.hash}`)
}

if (mode === 'dry') {
  console.log('DRY plan: docker build -t mcp-aio-console:ci -f console/Dockerfile .')
  console.log('DRY plan: docker run --rm mcp-aio-console:ci --help')
  console.log('DRY plan: docker run -d --read-only --tmpfs /tmp -e AGENT_ENV_UI_TOKEN=<test> -p 127.0.0.1:<port>:3000 mcp-aio-console:ci')
  console.log('DRY plan: compare /api/overview tools/groups and 7 tools/list prefix hashes with the local values above')
  if (failed) process.exit(1)
  console.log(`DRY PASS docker parity: local tools=${local.tools} groups=${local.groups}, 7 prefix hashes recorded; no Docker calls made`)
  process.exit(0)
}

const image = JSON.parse(readFileSync(imagePath, 'utf8'))
if (image.tools !== expectedTools) mismatch(`image tool count is ${image.tools}, expected ${expectedTools}`)
if (image.groups !== expectedGroups) mismatch(`image group count is ${image.groups}, expected ${expectedGroups}`)
if (image.profiles.length !== expectedProfiles.length) {
  mismatch(`image tools/list returned ${image.profiles.length} profiles, expected ${expectedProfiles.length}`)
}
if (image.tools !== local.tools || image.groups !== local.groups) {
  mismatch(`image tools=${image.tools} groups=${image.groups} differ from local tools=${local.tools} groups=${local.groups}`)
}

const imageFull = rowOf(image, 'full')
if (!imageFull || imageFull.tools !== expectedTools) {
  mismatch(`image full tools/list returned ${imageFull?.tools ?? 'no'} tools, expected ${expectedTools}`)
}
console.log(`IMAGE tools=${image.tools} groups=${image.groups}`)
console.log(`IMAGE tools/list full tools=${imageFull?.tools ?? 'missing'}`)

let matchedHashes = 0
for (const profile of expectedProfiles) {
  const localRow = rowOf(local, profile)
  const imageRow = rowOf(image, profile)
  if (!imageRow) {
    mismatch(`image tools/list has no ${profile} profile`)
    continue
  }
  if (!localRow) continue
  if (imageRow.tools !== localRow.tools) {
    mismatch(`${profile} tool count: image=${imageRow.tools} local=${localRow.tools}`)
  }
  const same = imageRow.hash === localRow.hash
  if (same) matchedHashes += 1
  else mismatch(`${profile} prefix hash: image=${imageRow.hash} local=${localRow.hash}`)
  console.log(`HASH ${profile} image=${imageRow.hash} local=${localRow.hash} ${same ? 'MATCH' : 'DIFFER'}`)
}

if (failed) process.exit(1)
console.log(`PASS docker parity: image tools=${image.tools} groups=${image.groups} match local tools=${local.tools} groups=${local.groups}; ${matchedHashes}/7 prefix hashes match`)
NODE

free_port() {
  local avoid="${1:-}"
  local port
  while true; do
    port="$(node -e "const s=require('node:net').createServer(); s.listen(0,'127.0.0.1',()=>{console.log(s.address().port); s.close()})")"
    if [[ "$port" != "$avoid" ]]; then
      echo "$port"
      return 0
    fi
  done
}

wait_health() {
  local base="$1"
  local attempts="${2:-120}"
  local index
  for ((index = 0; index < attempts; index += 1)); do
    if curl -fsS "$base/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

LOCAL_PORT="$(free_port)"
DOCKER_PORT="$(free_port "$LOCAL_PORT")"
mkdir -p "$TMP/local-home" "$TMP/local-work"

(
  cd "$CONSOLE_DIR"
  env \
    AGENT_ENV_HOME="$TMP/local-home" \
    AGENT_ENV_WORKSPACE_DIR="$TMP/local-work" \
    AGENT_ENV_UI_TOKEN="$TOKEN" \
    AGENT_ENV_UI_HOST=127.0.0.1 \
    PORT="$LOCAL_PORT" \
    NO_UPDATE_NOTIFIER=1 \
    node "$CONSOLE_DIR/dist-server/server.mjs"
) > "$TMP/local.log" 2>&1 &
LOCAL_PID=$!

if ! wait_health "http://127.0.0.1:$LOCAL_PORT" 120; then
  echo "--- local server log ---" >&2
  tail -40 "$TMP/local.log" >&2 || true
  fail "local build did not answer /api/health on port $LOCAL_PORT"
fi
node "$TMP/probe.mjs" "http://127.0.0.1:$LOCAL_PORT" "$TOKEN" > "$TMP/local.json" || {
  tail -40 "$TMP/local.log" >&2 || true
  fail "local build did not answer tools/list for all 7 profiles"
}
kill "$LOCAL_PID" 2>/dev/null || true
wait "$LOCAL_PID" 2>/dev/null || true
LOCAL_PID=""

if [[ "$MODE" = "dry" ]]; then
  echo "DRY docker parity: local build measured; no Docker daemon or image was used"
  node "$TMP/compare.mjs" "$TMP/local.json" "" dry
  exit 0
fi

if [[ "$BUILD_MODE" = "always" ]] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  if [[ "$BUILD_MODE" = "never" ]]; then
    fail "image $IMAGE is missing and --no-build was given"
  fi
  echo "building $IMAGE from console/Dockerfile"
  if ! docker build --tag "$IMAGE" --file "$CONSOLE_DIR/Dockerfile" "$REPO_ROOT" > "$TMP/docker-build.log" 2>&1; then
    tail -60 "$TMP/docker-build.log" >&2 || true
    fail "docker build failed for $IMAGE"
  fi
fi

if [[ "$RUN_HELP" = 1 ]]; then
  if ! docker run --rm "$IMAGE" --help > "$TMP/help.txt" 2> "$TMP/help.err"; then
    cat "$TMP/help.txt" >&2 || true
    cat "$TMP/help.err" >&2 || true
    fail "docker run --rm $IMAGE --help failed"
  fi
  if ! grep -Eq 'Usage:|mcp-aio|agent-env' "$TMP/help.txt"; then
    cat "$TMP/help.txt" >&2 || true
    fail "docker run --rm $IMAGE --help did not print help"
  fi
  echo "OK docker run --rm $IMAGE --help: container printed help"
fi

docker volume create "$DATA_VOL" >/dev/null
docker volume create "$CACHE_VOL" >/dev/null
VOLUMES_CREATED=1
if ! docker run -d --name "$CONTAINER_NAME" \
  --read-only --tmpfs /tmp \
  -v "$DATA_VOL:/data" -v "$CACHE_VOL:/cache" \
  -e AGENT_ENV_UI_TOKEN="$TOKEN" \
  -p "127.0.0.1:${DOCKER_PORT}:3000" "$IMAGE" > "$TMP/container-id"; then
  fail "could not start container from $IMAGE"
fi

if ! wait_health "http://127.0.0.1:$DOCKER_PORT" 180; then
  echo "--- container log ---" >&2
  docker logs "$CONTAINER_NAME" >&2 || true
  fail "container did not answer /api/health on port $DOCKER_PORT"
fi
if ! node "$TMP/probe.mjs" "http://127.0.0.1:$DOCKER_PORT" "$TOKEN" > "$TMP/image.json"; then
  echo "--- container log ---" >&2
  docker logs "$CONTAINER_NAME" >&2 || true
  fail "container did not answer tools/list for all 7 profiles"
fi
echo "OK docker start: image answered /api/health and /mcp tools/list for 7 profiles"

if ! node "$TMP/compare.mjs" "$TMP/local.json" "$TMP/image.json"; then
  fail "image $IMAGE differs from the local build"
fi
