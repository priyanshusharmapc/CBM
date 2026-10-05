import {
  LIVE_ACQUISITION_RELEASE_STATUS,
} from "../compliance/live-acquisition.js";
import {
  reconcileArchiveInventory,
} from "../domain/archive-inventory.js";
import {
  renderNoArchiveSelected,
} from "../ui/archive-visibility.js";
import {
  installOperationalManager,
  type OperationalManagerController,
} from "../ui/operational-manager.js";
import {
  renderNoActiveOperationalState,
} from "../ui/operational-state.js";
import {
  mountSelectionImportUi,
  type SelectionImportUiController,
} from "../ui/selection-import.js";

export const PRODUCTION_ENTRYPOINT_VERSION =
  "production-entrypoint-1" as const;

export interface ProductionEntrypointController {
  readonly version:
    typeof PRODUCTION_ENTRYPOINT_VERSION;
  readonly manager: OperationalManagerController;
  readonly selection: SelectionImportUiController;
  destroy(): void;
}

const CONTROLLERS = new WeakMap<
  HTMLElement,
  ProductionEntrypointController
>();

function describeInitialWorkflowAvailability(
  manager: OperationalManagerController,
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production entrypoint requires manager ShadowRoot",
    );
  }
  const status = shadow.querySelector<HTMLElement>(
    "[data-cbm-workflow-status]",
  );
  if (status === null) {
    throw new Error(
      "production entrypoint workflow status slot is missing",
    );
  }
  status.textContent =
    "No canonical archive engine is attached yet. Full Export, Incremental Sync, Current Thread, and Recovery remain disabled. Official-export/manual source assessment is available below without enabling live provider acquisition.";
}

export function installProductionEntrypoint(
  documentValue: Document,
  windowValue: Window,
): ProductionEntrypointController {
  const manager = installOperationalManager(
    documentValue,
    windowValue,
  );
  const existing = CONTROLLERS.get(manager.host);
  if (existing !== undefined) {
    return existing;
  }

  manager.host.dataset.cbmProductionComposition =
    PRODUCTION_ENTRYPOINT_VERSION;
  manager.host.dataset.cbmLiveAcquisition =
    LIVE_ACQUISITION_RELEASE_STATUS;

  renderNoActiveOperationalState(manager);
  const selection = mountSelectionImportUi({
    manager,
    inventory: reconcileArchiveInventory([]),
  });
  renderNoArchiveSelected(manager);
  describeInitialWorkflowAvailability(manager);

  const controller: ProductionEntrypointController =
    Object.freeze({
      version: PRODUCTION_ENTRYPOINT_VERSION,
      manager,
      selection,
      destroy(): void {
        selection.destroy();
        CONTROLLERS.delete(manager.host);
        manager.destroy();
      },
    });
  CONTROLLERS.set(manager.host, controller);
  return controller;
}
