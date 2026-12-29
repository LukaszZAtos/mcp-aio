/** R568: tiny constants module so route helpers can stay lazy. */
export const TASK_MAX_STORED = 500
export const TASK_MAX_AGE_DAYS = 180
export const TASK_MAX_AGE_MS = TASK_MAX_AGE_DAYS * 24 * 60 * 60_000
