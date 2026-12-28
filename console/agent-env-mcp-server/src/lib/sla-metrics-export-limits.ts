// R565: tiny limits module so the server start path does not load the full
// SLA metrics export helpers; the helpers re-export these constants.
export const SLA_EXPORT_CHAIN_MAX_ENTRIES = 200
export const SLA_EXPORT_CHAIN_MAX_AGE_MS = 90 * 24 * 60 * 60_000
export const SLA_EXPORT_FILE_MAX_COUNT = 200
export const SLA_EXPORT_DIR_MAX_BYTES = 20 * 1024 * 1024
export const SLA_EXPORT_ORPHAN_MAX_AGE_MS = 24 * 60 * 60_000
