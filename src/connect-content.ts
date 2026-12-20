import { HOSTS_A } from './connect-hosts-a'
import { HOSTS_B } from './connect-hosts-b'
import { HOSTS_C } from './connect-hosts-c'
import { HOSTS_D } from './connect-hosts-d'

/*
  Connect facts from host commit 0b20e09 (15 Dec 2026) and console image commit
  ae22630f (R333 proof, CI job 155924371501, 19 Dec 2026): linux/amd64
  76,846,836 bytes (76.85 MB), linux/arm64 76,551,090 bytes (76.55 MB), 11
  layers, 85,000,000-byte budget per platform, local manifest list only.
  Every host snippet is copied verbatim from console/docs/hosts/*.md.
  Visible copy lives in the i18n catalogs.
*/
export const CONNECT_FACTS = {
  hostsRef: '0b20e09',
  dockerRefs: 'ae22630f',
} as const

export const HOSTS = [...HOSTS_A, ...HOSTS_B, ...HOSTS_C, ...HOSTS_D]
