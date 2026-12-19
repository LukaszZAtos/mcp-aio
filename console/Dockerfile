# MCP-AIO console + remote MCP server (/mcp) in one production image.
#
# Build context is the repository root (R156): the console mirror re-exports
# the shared setup recipe and server identity from agent-env-mcp-server/src/lib,
# so the build stage keeps the console and the shared files as siblings. The
# build stage compiles the React client and the production server bundle with
# linked source maps. The runtime stage carries
# only package.json, the built client assets and dist-server/ (bundled server,
# stdio CLI, source maps and the files the server reads at runtime); it does not
# install node_modules or ship TypeScript sources. It runs as the unprivileged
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
COPY console/audit.ts ./
COPY console/scripts/build-server.mts ./scripts/build-server.mts
COPY console/scripts/generate-tool-catalog.mts ./scripts/generate-tool-catalog.mts
COPY console/docs/proof-agent-ux/eval.json ./docs/proof-agent-ux/eval.json
COPY agent-env-mcp-server/src/lib/server-identity.ts ../agent-env-mcp-server/src/lib/server-identity.ts
COPY agent-env-mcp-server/src/lib/setup-recipe.ts ../agent-env-mcp-server/src/lib/setup-recipe.ts
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    AGENT_ENV_HOME=/data \
    AGENT_ENV_WORKSPACE_DIR=/data/workspace \
    AGENT_ENV_UI_HOST=0.0.0.0 \
    PORT=3000 \
    HOME=/tmp \
    NODE_COMPILE_CACHE=/cache/node
WORKDIR /app
RUN apk add --no-cache git
COPY console/package.json ./
COPY console/bin ./bin
COPY --from=build /src/console/dist ./dist
COPY --from=build /src/console/dist-server ./dist-server
RUN mkdir -p /data /data/workspace /cache/node && chown -R node:node /data /cache
# R325: warm the cache with a temporary home, then give it to `node`. A failed
# pre-warm removes /cache/node and does not fail the build; the entrypoint then
# starts the server without the cache.
RUN sh bin/prewarm-cache.sh && chown -R node:node /cache && chmod -R a-w /app
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||'3000')+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["node", "bin/entrypoint.mjs"]
