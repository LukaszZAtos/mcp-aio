/*
  The product version the page was last built against, next to the version the
  page describes (FACTS.version). `scripts/product-version.mjs` rewrites this
  file from console/package.json when the repository is next to the site, so a
  build inside the repository always carries the real number. Outside the
  repository the committed value stays, and `bun run check:repo` prints the gap.
*/
export const PRODUCT = {
  version: '0.1.69',
  checked: '16 Dec 2026',
} as const
