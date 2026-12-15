import { REPO } from './content'

export const CONNECT_HEAD = {
  eyebrow: 'Hosts · Docker',
  title: 'Connect in a minute',
  sub: 'Six hosts, one remote endpoint and one bearer header. The gateway profile exposes 3 tools and costs 1,153 tokens; Docker gives the same server as one read-only container.',
}

export const CONNECT_FACTS = {
  date: '15 Dec 2026',
  hostsRef: '0b20e09',
  dockerRefs: '0b20e09, a6dfd42, 60625db',
  imageBytes: 169898077,
  imageMB: '169.9',
}

export const HOSTS_DOCS = {
  readme: { label: 'console/docs/hosts/README.md', href: `${REPO}/blob/main/console/docs/hosts/README.md` },
}

export type HostConfig = {
  id: string
  label: string
  doc: string
  note: string
  options: { label: string; code: string }[]
}
