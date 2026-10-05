export const APP_NAME = "ChatGPT Backup Manager" as const;
export const IMPLEMENTATION_STAGE = "live-backup-restoration-in-progress" as const;

/**
 * Implementation-availability flag. The signed-in ChatGPT live client is
 * present in the production composition. This does not imply release readiness:
 * the owner exact-build signed-in qualification remains a separate final gate.
 */
export const LIVE_ACQUISITION_ENABLED = true as const;
