import {
  APP_NAME,
  IMPLEMENTATION_STAGE,
  LIVE_ACQUISITION_ENABLED,
} from "../shared/constants.js";
import {
  installProductionEntrypoint,
} from "./production-entrypoint.js";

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

  const mount = (): void => {
    if (document.body !== null) {
      installProductionEntrypoint(document, window);
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, {
      once: true,
    });
  } else {
    mount();
  }
}

installBrowserUi();
