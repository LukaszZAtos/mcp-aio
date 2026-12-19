#!/bin/sh
# R325: pre-warm the V8 compile cache at image build time.
#
# Starts the built server once through the real container entrypoint with a
# temporary home and no token, waits for /api/health (the server flushes the
# cache at listening), then stops it and removes the temporary home. On any
# failure it removes the cache directory and exits 0: the image still starts,
# and the entrypoint then clears NODE_COMPILE_CACHE because the directory is
# missing. Nothing in the cache comes from a secret; it holds compiled code only.
set -u

cache="${NODE_COMPILE_CACHE:-/cache/node}"
port="${MCP_AIO_PREWARM_PORT:-39117}"
home="$(mktemp -d)"
mkdir -p "$home/workspace"
log="$home/prewarm.log"
# The entrypoint requires this marker before it enables the cache. Create it
# first; a failed pre-warm removes the whole cache directory, marker included.
if [ -d "$cache" ]; then
  : > "$cache/.prewarmed"
fi

cleanup() {
  rm -rf "$home"
}
trap cleanup EXIT INT TERM

NODE_ENV=production \
  AGENT_ENV_HOME="$home" \
  AGENT_ENV_WORKSPACE_DIR="$home/workspace" \
  PORT="$port" \
  NODE_COMPILE_CACHE="$cache" \
  node bin/entrypoint.mjs > "$log" 2>&1 &
pid=$!

ready=0
i=0
while [ "$i" -lt 80 ]; do
  if wget -q -O /dev/null "http://127.0.0.1:$port/api/health" 2>/dev/null; then
    ready=1
    break
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    break
  fi
  sleep 0.25
  i=$((i + 1))
done

kill -TERM "$pid" 2>/dev/null || true
wait "$pid" 2>/dev/null || true

if [ "$ready" = 1 ] && [ -d "$cache" ] && [ -n "$(find "$cache" -type f ! -name .prewarmed -print -quit 2>/dev/null)" ]; then
  echo "compile-cache: prewarmed $cache ($(find "$cache" -type f ! -name .prewarmed | wc -l) files)"
else
  echo "compile-cache: prewarm failed; image will start without the cache" >&2
  sed -n '1,20p' "$log" >&2 2>/dev/null || true
  rm -rf "$cache"
fi
exit 0
