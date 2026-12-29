# MCP-AIO console + remote MCP server (/mcp) in one production image.
#
# Build context is the repository root (R156): the console mirror re-exports
# the shared setup recipe and server identity from agent-env-mcp-server/src/lib,
# so the build stage keeps the console and the shared files as siblings. The
# build stage compiles the React client and the production server bundle with
# linked source maps. The runtime stage carries
# only package.json, the built client assets and dist-server/ (bundled server,
# stdio CLI and the files the server reads at runtime); it does not install
# node_modules, ship TypeScript sources or runtime source maps (R333). It runs as the unprivileged
# `node` user, stores every writable file under /data and serves the console
# and /mcp on 0.0.0.0:3000. Mount /data and /cache as volumes and run with a
# read-only root filesystem (see docker-compose.yml).
#
# R325: NODE_COMPILE_CACHE=/cache/node holds a V8 compile cache pre-warmed at
# build time for this image's Node version (compiled server code only, no
# secrets). The compose file mounts a named volume at /cache, seeded from the
# image on first use; the entrypoint prunes other Node version subdirectories,
# and starts without the cache when /cache/node is missing or not writable
# (for example a read-only mount).
#
# The same bundled CLI answers doctor and config through bin/entrypoint.mjs:
#   docker run --rm mcp-aio-console:ci doctor
#   docker run --rm mcp-aio-console:ci config claude-code
# Inside a running container, doctor --container checks the live server:
#   docker exec mcp-aio-console node bin/entrypoint.mjs doctor --container
#
# No secret is baked into any layer. Pass AGENT_ENV_UI_TOKEN at run time:
#   docker run -d --name mcp-aio -p 3000:3000 --read-only --tmpfs /tmp \
#     -v mcp-aio-data:/data -v mcp-aio-cache:/cache \
#     -e AGENT_ENV_UI_TOKEN=change-me \
#     ghcr.io/lukaszzatos/mcp-aio-console:latest
#
# The profile for remote clients is chosen per request, e.g. /mcp?profile=gateway.

FROM node:24-alpine AS build
WORKDIR /src/console
COPY console/package.json console/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY console/tsconfig.json console/vite.config.ts console/index.html ./
COPY console/public ./public
COPY console/src ./src
COPY console/agent-env-mcp-server ./agent-env-mcp-server
COPY console/server.ts ./
COPY console/server-core.ts ./
COPY console/audit.ts ./
COPY console/scripts/build-server.mts ./scripts/build-server.mts
COPY console/scripts/generate-tool-catalog.mts ./scripts/generate-tool-catalog.mts
COPY console/scripts/mime-shim.mts ./scripts/mime-shim.mts
COPY console/docs/proof-agent-ux/eval.json ./docs/proof-agent-ux/eval.json
COPY .agents/skills/mcp-aio ../.agents/skills/mcp-aio
COPY agent-env-mcp-server/src/lib/server-identity.ts ../agent-env-mcp-server/src/lib/server-identity.ts
COPY agent-env-mcp-server/src/lib/setup-recipe.ts ../agent-env-mcp-server/src/lib/setup-recipe.ts
RUN npm run build
# R333: source maps are build-only; keep them out of the runtime layer.
RUN find dist-server -name '*.map' -delete

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    AGENT_ENV_HOME=/data \
    AGENT_ENV_WORKSPACE_DIR=/data/workspace \
    AGENT_ENV_UI_HOST=0.0.0.0 \
    PORT=3000 \
    HOME=/tmp \
    NODE_COMPILE_CACHE=/cache/node
WORKDIR /app
# R333: keep the runtime image inside the CI size budget; /app stays root-owned
# read-only for `node` without a chmod copy-up layer, and the warm compile cache
# path /cache is kept.
RUN apk add --no-cache git
COPY console/package.json ./
COPY release-public-keys.json ./release-public-keys.json
COPY console/bin ./bin
COPY --from=build /src/console/dist ./dist
COPY --from=build /src/console/dist-server ./dist-server
# R325: warm the cache with a temporary home, then give it to `node`. A failed
# pre-warm removes /cache/node and does not fail the build; the entrypoint then
# starts the server without the cache. R333: merge mkdir/chown into this step
# and drop the `chmod -R a-w /app` copy-up layer; `node` cannot write /app.
RUN mkdir -p /data /data/workspace /cache/node \
 && chown -R node:node /data /cache \
 && sh bin/prewarm-cache.sh \
 && chown -R node:node /cache
USER node
VOLUME ["/data"]
EXPOSE 3000
# R330: short health probe. /api/health stays open when auth is on; if it does
# not answer ok, a 401 from /mcp without a token also proves the process answers.
# R547: a node boot under arm64 QEMU can take several seconds, so the probe has
# a 15 s timeout, a 45 s start period and 6 retries instead of 3 s/20 s/3.
HEALTHCHECK --interval=10s --timeout=15s --start-period=45s --retries=6 \
  CMD ["node", "bin/healthcheck.mjs"]
ENTRYPOINT ["node", "bin/entrypoint.mjs"]
