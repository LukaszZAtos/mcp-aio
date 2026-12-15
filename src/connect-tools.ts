import { REPO } from './content'

export const GATEWAY_FEATURE = {
  eyebrow: 'Gateway profile',
  title: 'Three tools, 1,153 tokens',
  source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
}

export const DOCKER_FEATURE = {
  title: 'Or run the console in Docker',
  body: 'One multi-stage image serves the console and /mcp. CI builds console/Dockerfile, runs it as the unprivileged node user with a read-only root filesystem, verifies the gateway profile and prints docker image inspect.',
  facts: [
    {
      label: 'Image',
      value: '≈ 169.9 MB',
      note: '169,898,077 bytes · docker image inspect in the console-image CI job',
    },
    {
      label: 'Data',
      value: '/data',
      note: 'named volume mcp-aio-data · AGENT_ENV_HOME=/data, workspace under /data/workspace',
    },
    {
      label: 'Runtime',
      value: 'node · read-only',
      note: 'unprivileged user · --read-only root FS · /tmp tmpfs · cap_drop ALL · no-new-privileges',
    },
  ],
  commands: [
    {
      id: 'compose',
      label: 'Docker Compose · console/docker-compose.yml',
      code: ['AGENT_ENV_UI_TOKEN=change-me \\', '  docker compose -f console/docker-compose.yml up -d --build'].join('\n'),
    },
    {
      id: 'run',
      label: 'Docker run · local image',
      code: [
        'docker build -f console/Dockerfile -t mcp-aio-console:local console',
        'docker run -d --name mcp-aio -p 3000:3000 --read-only --tmpfs /tmp \\',
        '  -v mcp-aio-data:/data -e AGENT_ENV_UI_TOKEN=change-me \\',
        '  mcp-aio-console:local',
      ].join('\n'),
    },
  ],
  note: 'Replace change-me with a long random value; the token is never baked into the image.',
  sources: [
    { label: 'console/docker-compose.yml', href: `${REPO}/blob/main/console/docker-compose.yml` },
    { label: 'console/Dockerfile', href: `${REPO}/blob/main/console/Dockerfile` },
    { label: '.github/workflows/ci.yml', href: `${REPO}/blob/main/.github/workflows/ci.yml` },
  ],
}
