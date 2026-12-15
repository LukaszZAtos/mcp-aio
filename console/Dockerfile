# MCP-AIO console + remote MCP server (/mcp) in one production image.
#
# Build context is console/. The build stage compiles the React client and the
# runtime stage carries only production dependencies, the TypeScript sources
# the server loads through tsx, and the built client assets. It runs as the
# unprivileged `node` user, stores every writable file under /data and serves
# the console and /mcp on 0.0.0.0:3000. Mount /data as a volume and run with a
# read-only root filesystem (see docker-compose.yml).
#
# No secret is baked into any layer. Pass AGENT_ENV_UI_TOKEN at run time:
#   docker run -d --name mcp-aio -p 3000:3000 --read-only --tmpfs /tmp \
#     -v mcp-aio-data:/data -e AGENT_ENV_UI_TOKEN=change-me \
#     ghcr.io/lukaszzatos/mcp-aio-console:latest
#
# The profile for remote clients is chosen per request, e.g. /mcp?profile=gateway.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY agent-env-mcp-server ./agent-env-mcp-server
COPY server.ts ./
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    AGENT_ENV_HOME=/data \
    AGENT_ENV_WORKSPACE_DIR=/data/workspace \
    AGENT_ENV_UI_HOST=0.0.0.0 \
    PORT=3000 \
    HOME=/tmp
WORKDIR /app
COPY package.json package-lock.json ./
RUN apk add --no-cache git && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY tsconfig.json server.ts ./
COPY agent-env-mcp-server ./agent-env-mcp-server
COPY src ./src
COPY --from=build /app/dist ./dist
RUN mkdir -p /data /data/workspace && chown -R node:node /data && chmod -R a-w /app
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||'3000')+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server.ts"]
