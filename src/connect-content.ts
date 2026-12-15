import { HOSTS_A } from './connect-hosts-a'
import { HOSTS_B } from './connect-hosts-b'
import { HOSTS_C } from './connect-hosts-c'
import { HOSTS_D } from './connect-hosts-d'
import { REPO } from './content'

/*
  Connect copy from commits 0b20e09, a6dfd42 and 60625db (15 Dec 2026).
  Every host snippet is copied verbatim from console/docs/hosts/*.md; the
  endpoint, the header and the gateway numbers are from
  console/docs/hosts/README.md and console/docs/proof-agent-ux/gateway.md.
  The Docker image was built by the console-image job on 15 Dec 2026
  (run 49657423691): docker image inspect printed 169898077 bytes (169.9 MB).
*/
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

export const HOSTS = [...HOSTS_A, ...HOSTS_B, ...HOSTS_C, ...HOSTS_D]
