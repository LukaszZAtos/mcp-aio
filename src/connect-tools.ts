/* Docker commands from the console docs; labels and notes live in the catalogs. */
export const DOCKER_COMMANDS = [
  {
    id: 'compose',
    code: ['AGENT_ENV_UI_TOKEN=change-me \\', '  docker compose -f console/docker-compose.yml up -d --build'].join('\n'),
  },
  {
    id: 'run',
    code: [
      'docker build -f console/Dockerfile -t mcp-aio-console:local console',
      'docker run -d --name mcp-aio -p 3000:3000 --read-only --tmpfs /tmp \\',
      '  -v mcp-aio-data:/data -e AGENT_ENV_UI_TOKEN=change-me \\',
      '  mcp-aio-console:local',
    ].join('\n'),
  },
] as const
