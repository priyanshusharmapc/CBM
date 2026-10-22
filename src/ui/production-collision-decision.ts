import type {
  ProductionCollisionDecisionPort,
  ProductionCollisionDecisionRequest,
} from "../application/production-canonical-engine.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const PRODUCTION_COLLISION_UI_VERSION =
  "production-collision-ui-1" as const;

export interface ProductionCollisionDecisionUiController {
  readonly version:
    typeof PRODUCTION_COLLISION_UI_VERSION;
  readonly port:
    ProductionCollisionDecisionPort;
  destroy(): void;
}

const STYLE_ATTRIBUTE =
  "data-cbm-production-collision-style";

function ensureStyles(
  manager:
    OperationalManagerController,
): void {
  const shadow =
    manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production collision UI requires the manager ShadowRoot",
    );
  }
  if (
    shadow.querySelector(
      `style[${STYLE_ATTRIBUTE}]`,
    ) !== null
  ) {
    return;
  }
  const style =
    manager.host.ownerDocument
      .createElement("style");
  style.setAttribute(
    STYLE_ATTRIBUTE,
    "",
  );
  style.textContent = `
    .cbm-collision-overlay {
      align-items: center;
      background: rgba(0, 0, 0, 0.46);
      display: flex;
      inset: 0;
      justify-content: center;
      padding: 20px;
      position: fixed;
      z-index: 2147483647;
    }
    .cbm-collision-dialog {
      background: Canvas;
      border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);
      border-radius: 14px;
      box-shadow: 0 18px 60px rgba(0, 0, 0, 0.28);
      color: CanvasText;
      max-width: 640px;
      padding: 20px;
      width: min(100%, 640px);
    }
    .cbm-collision-dialog h2 {
      font-size: 18px;
      margin: 0 0 10px;
    }
    .cbm-collision-dialog p {
      line-height: 1.45;
      margin: 8px 0;
    }
    .cbm-collision-path {
      background: color-mix(in srgb, CanvasText 7%, transparent);
      border-radius: 8px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      overflow-wrap: anywhere;
      padding: 8px 10px;
    }
    .cbm-collision-actions {
      display: grid;
      gap: 8px;
      margin-top: 14px;
    }
    .cbm-collision-actions button {
      min-height: 40px;
      text-align: left;
      width: 100%;
    }
    .cbm-collision-countdown {
      font-weight: 700;
    }
  `;
  shadow.append(style);
}

export function createProductionCollisionDecisionUi(
  manager:
    OperationalManagerController,
  windowValue: Window,
): ProductionCollisionDecisionUiController {
  ensureStyles(manager);
  const shadow =
    manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production collision UI requires the manager ShadowRoot",
    );
  }
  const shadowRoot =
    shadow;
  const documentValue =
    manager.host.ownerDocument;
  let activeCleanup:
    (() => void) | null = null;
  let activeResolve:
    ((value: number | null) => void) | null =
      null;
  let activeReject:
    ((reason?: unknown) => void) | null =
      null;
  let destroyed = false;

  function decide(
    request:
      ProductionCollisionDecisionRequest,
  ): Promise<number | null> {
    if (destroyed) {
      return Promise.reject(
        new Error(
          "collision decision cancelled because the decision UI was destroyed",
        ),
      );
    }
    if (
      activeCleanup !== null ||
      activeResolve !== null ||
      activeReject !== null
    ) {
      return Promise.reject(
        new Error(
          "a collision decision window is already active",
        ),
      );
    }

    return new Promise<number | null>(
      (resolve, reject) => {
        let settled = false;
        const overlay =
          documentValue.createElement(
            "div",
          );
        overlay.className =
          "cbm-collision-overlay";
        const overlayStyle = (
          overlay as unknown as {
            style?: CSSStyleDeclaration;
          }
        ).style;
        if (overlayStyle !== undefined) {
          overlayStyle.position = "fixed";
          overlayStyle.inset = "0";
          overlayStyle.zIndex = "2147483647";
          overlayStyle.pointerEvents = "auto";
          overlayStyle.display = "flex";
          overlayStyle.alignItems = "center";
          overlayStyle.justifyContent = "center";
          overlayStyle.padding = "20px";
        }
        overlay.dataset.cbmCollisionWindow =
          "active";

        const dialog =
          documentValue.createElement(
            "section",
          );
        dialog.className =
          "cbm-collision-dialog";
        dialog.setAttribute(
          "role",
          "alertdialog",
        );
        dialog.setAttribute(
          "aria-modal",
          "true",
        );
        dialog.setAttribute(
          "aria-label",
          "Archive path collision",
        );

        const heading =
          documentValue.createElement(
            "h2",
          );
        heading.textContent =
          "Archive path collision";

        const explanation =
          documentValue.createElement(
            "p",
          );
        explanation.textContent =
          `A different ${request.objectKind} already owns the requested path for “${request.displayName}”. Choose a safe Version N path, or the smallest safe version will be selected automatically after ten seconds.`;

        const path =
          documentValue.createElement(
            "p",
          );
        path.className =
          "cbm-collision-path";
        path.textContent =
          request.window.requestedPath;

        const countdown =
          documentValue.createElement(
            "p",
          );
        countdown.className =
          "cbm-collision-countdown";
        countdown.setAttribute(
          "aria-live",
          "polite",
        );

        const actions =
          documentValue.createElement(
            "div",
          );
        actions.className =
          "cbm-collision-actions";

        let timeoutId:
          number | null = null;
        let intervalId:
          number | null = null;

        const cleanup = (): void => {
          if (timeoutId !== null) {
            windowValue.clearTimeout(
              timeoutId,
            );
          }
          if (intervalId !== null) {
            windowValue.clearInterval(
              intervalId,
            );
          }
          overlay.remove();
          activeCleanup = null;
          activeResolve = null;
          activeReject = null;
        };

        const settle = (
          value: number | null,
        ): void => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          resolve(value);
        };

        activeCleanup = cleanup;
        activeResolve = settle;
        activeReject = reject;

        const refreshCountdown =
          (): void => {
            const remaining =
              Math.max(
                0,
                request.window
                  .expiresAtMs -
                  Date.now(),
              );
            countdown.textContent =
              remaining === 0
                ? "Automatic safe version is being selected."
                : `Automatic safe version in ${String(Math.ceil(remaining / 1000))} second(s).`;
          };

        for (
          const choice of
            request.window.safeChoices
        ) {
          const button =
            documentValue.createElement(
              "button",
            );
          button.type = "button";
          button.dataset.cbmCollisionVersion =
            String(
              choice.versionNumber,
            );
          button.textContent =
            `Use Version ${String(choice.versionNumber)}: ${choice.relativePath}`;
          button.addEventListener(
            "click",
            () => {
              settle(
                choice.versionNumber,
              );
            },
            { once: true },
          );
          actions.append(button);
        }

        dialog.append(
          heading,
          explanation,
          path,
          countdown,
          actions,
        );
        overlay.append(dialog);
        shadowRoot.append(overlay);

        refreshCountdown();
        intervalId =
          windowValue.setInterval(
            refreshCountdown,
            250,
          );
        const remaining =
          Math.max(
            0,
            request.window
              .expiresAtMs -
              Date.now(),
          );
        timeoutId =
          windowValue.setTimeout(
            () => {
              settle(null);
            },
            remaining,
          );

        const firstButton =
          actions.querySelector<
            HTMLButtonElement
          >("button");
        firstButton?.focus();
      },
    );
  }

  return Object.freeze({
    version:
      PRODUCTION_COLLISION_UI_VERSION,
    port: Object.freeze({
      decide,
    }),
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      const reject = activeReject;
      if (reject !== null) {
        activeCleanup?.();
        reject(
          new Error(
            "collision decision cancelled because the decision UI was destroyed",
          ),
        );
      } else {
        activeCleanup?.();
      }
    },
  });
}
