export type HostOption = {
  id: string
  code: string
}

export type HostConfig = {
  id: string
  label: string
  doc: string
  options: HostOption[]
}
