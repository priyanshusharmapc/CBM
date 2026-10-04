export const APP_NAME = "ChatGPT Backup Manager" as const;
export const IMPLEMENTATION_STAGE = "T026-live-acquisition-compliance" as const;

/**
 * Live automated/programmatic ChatGPT acquisition is a separate compliance
 * gate and MUST remain disabled until the exact service surface has a
 * documented permitted basis or explicit authorization.
 */
export const LIVE_ACQUISITION_ENABLED = false as const;
