import { HOSTS_A } from './connect-hosts-a'
import { HOSTS_B } from './connect-hosts-b'
import { HOSTS_C } from './connect-hosts-c'
import { HOSTS_D } from './connect-hosts-d'

/*
  Connect facts from commits 0b20e09, a6dfd42 and 60625db (15 Dec 2026).
  Every host snippet is copied verbatim from console/docs/hosts/*.md; the
  Docker image was built by the console-image job on 15 Dec 2026
  (run 49657423691): docker image inspect printed 169898077 bytes (169.9 MB).
  Visible copy lives in the i18n catalogs.
*/
export const CONNECT_FACTS = {
  hostsRef: '0b20e09',
  dockerRefs: '0b20e09, a6dfd42, 60625db',
} as const

export const HOSTS = [...HOSTS_A, ...HOSTS_B, ...HOSTS_C, ...HOSTS_D]
