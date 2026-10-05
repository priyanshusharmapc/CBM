export const APP_NAME = "ChatGPT Backup Manager" as const;
export const IMPLEMENTATION_STAGE = "live-backup-restoration-in-progress" as const;

/**
 * Transitional implementation flag. The owner directive requires the signed-in
 * ChatGPT live client to be restored. This remains false only until that client
 * is present in the production composition; it is not a policy prohibition.
 */
export const LIVE_ACQUISITION_ENABLED = false as const;
