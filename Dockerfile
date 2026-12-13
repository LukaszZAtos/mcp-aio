# agent-env MCP server in one small production image.
#
# The build stage type-checks and compiles TypeScript. The runtime stage carries
# only the compiled output and the production dependencies, runs as the
# unprivileged `node` user, keeps all state in the /data volume, and serves the
# dashboard on 0.0.0.0:4319 so a healthcheck and a container platform can reach it.
#
# Set AGENT_ENV_UI_TOKEN to a long random value; it is the dashboard admin token.
#   docker run -d --name agent-env -p 4319:4319 \
#     -e AGENT_ENV_UI_TOKEN=change-me -v agent-env-data:/data \
#     ghcr.io/lukaszzatos/mcp-aio:latest

FROM node:22-alpine AS build
WORKDIR /app
COPY agent-env-mcp-server/package.json agent-env-mcp-server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY agent-env-mcp-server/tsconfig.json ./
COPY agent-env-mcp-server/src ./src
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    AGENT_ENV_HOME=/data \
    AGENT_ENV_UI_HOST=0.0.0.0 \
    AGENT_ENV_UI_PORT=4319
WORKDIR /app
COPY agent-env-mcp-server/package.json agent-env-mcp-server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 4319
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4319/api/health || exit 1
CMD ["node", "dist/index.js", "--ui", "--host", "0.0.0.0", "--port", "4319"]
