import generated from './install-chooser.generated.json'
import troubleshooting from './troubleshooting.generated.json'

/*
  Host install chooser data. Hosts, order, names, doc paths, config paths,
  config blocks, commands, endpoint and the local stdio line come from
  src/install-chooser.generated.json, built by scripts/install-chooser-data.mjs
  from the host registry (console/src/lib/agent-panel.ts HOST_CONFIGS and the
  installer host tables and candidate paths), console/docs/hosts and
  console/scripts/install-matrix.mjs. Hosts without a verified config path are
  left out by the generator with a recorded reason. Only the reader-facing
  label override and the UI copy stay hand-written here.
*/
export type InstallCommand = {
  id: string
  file: string
  code: string
}

export type InstallHost = {
  id: InstallHostId
  label: string
  docPath: string
  paths: string[]
  config: string
  commands: InstallCommand[]
}

type GeneratedHost = {
  name: string
  docPath: string
  paths: string[]
  config: string
  commands: InstallCommand[]
}

export type InstallHostId = keyof typeof generated.hosts

const GENERATED_HOSTS = generated.hosts as Record<InstallHostId, GeneratedHost>
const GENERATED = generated as { endpoint: string; localStdio: string }

/* Registry names match the site labels except for this reader-facing wording. */
const HOST_LABEL_OVERRIDES: Partial<Record<InstallHostId, string>> = {
  windsurf: 'Windsurf (Devin Desktop)',
}

export const INSTALL_ENDPOINT = GENERATED.endpoint
export const INSTALL_GATEWAY_TOOLS = (troubleshooting as { gateway: { tools: string[] } }).gateway.tools
export const INSTALL_GATEWAY_TOOL_COUNT = (troubleshooting as { gateway: { toolCount: number } }).gateway.toolCount
export const INSTALL_LOCAL_STDIO = GENERATED.localStdio

export const INSTALL_HOSTS: InstallHost[] = (Object.keys(GENERATED_HOSTS) as InstallHostId[]).map((id) => {
  const host = GENERATED_HOSTS[id]
  return {
    id,
    label: HOST_LABEL_OVERRIDES[id] ?? host.name,
    docPath: host.docPath,
    paths: host.paths,
    config: host.config,
    commands: host.commands,
  }
})
