import {
  APP_NAME,
  IMPLEMENTATION_STAGE,
  LIVE_ACQUISITION_ENABLED,
} from "../shared/constants.js";
import {
  installProductionEntrypoint,
} from "./production-entrypoint.js";
import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";

declare const __CHATGPT_BACKUP_MANAGER_VERSION__: string;

export interface ScaffoldState {
  readonly name: typeof APP_NAME;
  readonly version: string;
  readonly stage: typeof IMPLEMENTATION_STAGE;
  readonly liveAcquisitionEnabled: boolean;
}

/**
 * T001 establishes the build/runtime boundary only.
 *
 * This function deliberately has no DOM mutation, storage mutation, network
 * access, provider API access, or archive-writing behavior.
 */
export function getScaffoldState(): Readonly<ScaffoldState> {
  return Object.freeze({
    name: APP_NAME,
    version: __CHATGPT_BACKUP_MANAGER_VERSION__,
    stage: IMPLEMENTATION_STAGE,
    liveAcquisitionEnabled: LIVE_ACQUISITION_ENABLED,
  });
}

void getScaffoldState();

function installBrowserUi(): void {
  if (
    typeof document === "undefined" ||
    typeof window === "undefined"
  ) {
    return;
  }

  recordOperationalActivity({
    category: "ui",
    eventType:
      "bootstrap.browser-started",
    message:
      "Browser userscript bootstrap started.",
    data: Object.freeze({
      readyState:
        document.readyState,
      pathname:
        window.location.pathname,
      version:
        __CHATGPT_BACKUP_MANAGER_VERSION__,
    }),
  });

  const mount = (): void => {
    if (document.body === null) {
      recordOperationalActivity({
        category: "error",
        eventType:
          "bootstrap.body-unavailable",
        severity: "warn",
        message:
          "Userscript mount was requested before document.body became available.",
      });
      return;
    }
    recordOperationalActivity({
      category: "ui",
      eventType:
        "bootstrap.mount-started",
      message:
        "Production entrypoint mount started.",
    });
    try {
      installProductionEntrypoint(
        document,
        window,
      );
      recordOperationalActivity({
        category: "ui",
        eventType:
          "bootstrap.mount-complete",
        message:
          "Production entrypoint mount completed.",
      });
    } catch (error) {
      recordOperationalActivity({
        category: "error",
        eventType:
          "bootstrap.mount-failed",
        severity: "error",
        message:
          "Production entrypoint mount failed.",
        data: Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
      });
      throw error;
    }
  };

  if (document.readyState === "loading") {
    recordOperationalActivity({
      category: "ui",
      eventType:
        "bootstrap.waiting-for-dom",
      severity: "debug",
      message:
        "Userscript is waiting for DOMContentLoaded before mounting.",
    });
    document.addEventListener("DOMContentLoaded", mount, {
      once: true,
    });
  } else {
    mount();
  }
}

installBrowserUi();
