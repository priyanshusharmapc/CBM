export const OPERATIONAL_MANAGER_UI_VERSION = "t042-2" as const;

export const CHATGPT_LAUNCHER_CONTROL_SELECTORS = Object.freeze([
  '[data-testid="sidebar-profile-section"]',
  '[data-testid*="sidebar"][data-testid*="profile"]',
  'nav button[aria-label*="profile" i]',
  'nav button[aria-label*="account" i]',
  'nav a[href*="/settings"]',
] as const);

export const CHATGPT_SIDEBAR_SELECTORS = Object.freeze([
  '[data-testid="sidebar"]',
  'nav[aria-label*="chat" i]',
  'aside nav',
  'aside',
  'nav',
] as const);

export interface SemanticDomQueryPort {
  querySelector(selector: string): Element | null;
}

export interface LauncherPlacement {
  readonly kind:
    | "before-control"
    | "append-sidebar"
    | "fixed-fallback";
  readonly selector: string | null;
  readonly target: Element | null;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

export interface RectLike {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface OperationalViewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly preservesSidebar: boolean;
}

export interface OperationalManagerController {
  readonly version: typeof OPERATIONAL_MANAGER_UI_VERSION;
  readonly host: HTMLElement;
  readonly launcher: HTMLButtonElement;
  readonly panel: HTMLElement;
  readonly isOpen: () => boolean;
  open(): void;
  close(): void;
  refreshPlacement(): void;
  destroy(): void;
}

const HOST_ID = "chatgpt-backup-manager-ui";
const MIN_VISIBLE_SIDEBAR_WIDTH = 36;
const MAX_SIDEBAR_FRACTION = 0.6;
const CONTROLLERS = new WeakMap<
  HTMLElement,
  OperationalManagerController
>();

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function resolveLauncherPlacement(
  query: SemanticDomQueryPort,
): LauncherPlacement {
  for (const selector of CHATGPT_LAUNCHER_CONTROL_SELECTORS) {
    const target = query.querySelector(selector);
    if (target !== null) {
      return Object.freeze({
        kind: "before-control" as const,
        selector,
        target,
      });
    }
  }

  for (const selector of CHATGPT_SIDEBAR_SELECTORS) {
    const target = query.querySelector(selector);
    if (target !== null) {
      return Object.freeze({
        kind: "append-sidebar" as const,
        selector,
        target,
      });
    }
  }

  return Object.freeze({
    kind: "fixed-fallback" as const,
    selector: null,
    target: null,
  });
}

export function computeOperationalViewport(
  viewport: ViewportSize,
  sidebar: RectLike | null,
): OperationalViewport {
  const width = finiteNonNegative(viewport.width);
  const height = finiteNonNegative(viewport.height);

  if (
    sidebar === null ||
    width === 0 ||
    height === 0
  ) {
    return Object.freeze({
      left: 0,
      top: 0,
      width,
      height,
      preservesSidebar: false,
    });
  }

  const sidebarWidth = finiteNonNegative(sidebar.width);
  const sidebarRight = Math.min(
    width,
    Math.max(0, sidebar.right),
  );
  const visuallyAnchoredLeft =
    sidebar.left <= 1 &&
    sidebarRight > MIN_VISIBLE_SIDEBAR_WIDTH &&
    sidebarWidth <= width * MAX_SIDEBAR_FRACTION;

  if (!visuallyAnchoredLeft) {
    return Object.freeze({
      left: 0,
      top: 0,
      width,
      height,
      preservesSidebar: false,
    });
  }

  return Object.freeze({
    left: sidebarRight,
    top: 0,
    width: Math.max(0, width - sidebarRight),
    height,
    preservesSidebar: true,
  });
}

function isVisibleSidebarRect(
  rect: DOMRect,
  viewportWidth: number,
): boolean {
  return (
    rect.width >= MIN_VISIBLE_SIDEBAR_WIDTH &&
    rect.height > 0 &&
    rect.right > 0 &&
    rect.left <= 1 &&
    rect.width <= viewportWidth * MAX_SIDEBAR_FRACTION
  );
}

function resolveVisibleSidebar(
  documentValue: Document,
  viewportWidth: number,
): Element | null {
  for (const selector of CHATGPT_SIDEBAR_SELECTORS) {
    const element = documentValue.querySelector(selector);
    if (element === null) {
      continue;
    }
    const rect = element.getBoundingClientRect();
    if (isVisibleSidebarRect(rect, viewportWidth)) {
      return element;
    }
  }
  return null;
}

function managerMarkup(): string {
  return [
    '<style>',
    ':host { all: initial; }',
    '* { box-sizing: border-box; }',
    '.launcher {',
    '  align-items: center;',
    '  appearance: none;',
    '  background: color-mix(in srgb, CanvasText 7%, Canvas);',
    '  border: 1px solid color-mix(in srgb, CanvasText 14%, transparent);',
    '  border-radius: 9px;',
    '  color: inherit;',
    '  cursor: pointer;',
    '  display: inline-flex;',
    '  gap: 7px;',
    '  min-height: 36px;',
    '  justify-content: center;',
    '  margin: 4px 8px;',
    '  padding: 0 10px;',
    '  width: auto;',
    '}',
    '.launcher:hover, .launcher:focus-visible {',
    '  background: color-mix(in srgb, currentColor 10%, transparent);',
    '  outline: none;',
    '}',
    '.launcher:focus-visible {',
    '  box-shadow: 0 0 0 2px currentColor;',
    '}',
    '.manager :focus-visible {',
    '  outline: 2px solid CanvasText;',
    '  outline-offset: 2px;',
    '}',
    '.launcher svg { width: 18px; height: 18px; flex: 0 0 auto; }',
    '.launcher-label { font: 600 12px/1 ui-sans-serif, system-ui, sans-serif; white-space: nowrap; }',
    '.launcher--fallback {',
    '  background: Canvas;',
    '  border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);',
    '  bottom: 16px;',
    '  color: CanvasText;',
    '  left: 16px;',
    '  margin: 0;',
    '  position: fixed;',
    '  z-index: 2147483001;',
    '}',
    '.manager {',
    '  background: color-mix(in srgb, Canvas 96%, CanvasText 4%);',
    '  color: CanvasText;',
    '  display: grid;',
    '  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
    '  grid-template-rows: auto auto minmax(0, 1fr);',
    '  overflow: hidden;',
    '  position: fixed;',
    '  z-index: 2147483000;',
    '}',
    '.manager[hidden] { display: none; }',
    '.header {',
    '  align-items: center;',
    '  background: Canvas;',
    '  border-bottom: 1px solid color-mix(in srgb, CanvasText 14%, transparent);',
    '  display: flex;',
    '  flex-wrap: wrap;',
    '  gap: 14px;',
    '  min-height: 68px;',
    '  padding: 12px 18px;',
    '}',
    '.statusbar {',
    '  align-items: center;',
    '  background: color-mix(in srgb, CanvasText 3%, Canvas);',
    '  border-bottom: 1px solid color-mix(in srgb, CanvasText 10%, transparent);',
    '  display: flex;',
    '  flex-wrap: wrap;',
    '  gap: 8px;',
    '  min-height: 42px;',
    '  padding: 8px 18px;',
    '}',
    '.status-pill { border: 1px solid color-mix(in srgb, CanvasText 14%, transparent); border-radius: 999px; display: inline-flex; gap: 6px; align-items: center; padding: 5px 9px; font-size: 11px; }',
    '.status-pill strong { font-size: 10px; letter-spacing: .04em; text-transform: uppercase; opacity: .7; }',
    '.title { flex: 1 1 220px; min-width: 0; }',
    '.title strong { display: block; font-size: 15px; line-height: 1.2; }',
    '.title span { display: block; font-size: 12px; opacity: .72; margin-top: 3px; }',
    '.controls { display: flex; flex: 0 0 auto; gap: 8px; flex-wrap: wrap; }',
    '.control {',
    '  appearance: none;',
    '  background: Canvas;',
    '  border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);',
    '  border-radius: 8px;',
    '  color: CanvasText;',
    '  cursor: pointer;',
    '  min-height: 34px;',
    '  padding: 6px 10px;',
    '}',
    '.body {',
    '  display: grid;',
    '  gap: 14px;',
    '  grid-template-columns: minmax(260px, .8fr) minmax(320px, 1.2fr);',
    '  min-height: 0;',
    '  overflow: auto;',
    '  padding: 16px 18px 24px;',
    '}',
    '.card {',
    '  align-self: start;',
    '  background: Canvas;',
    '  border: 1px solid color-mix(in srgb, CanvasText 12%, transparent);',
    '  border-radius: 12px;',
    '  box-shadow: 0 1px 2px color-mix(in srgb, CanvasText 8%, transparent);',
    '  min-width: 0;',
    '  padding: 14px;',
    '}',
    '.card[data-cbm-section="selection-import"], .card[data-cbm-section="live-log"], .card:first-child { grid-column: 1 / -1; }',
    '.card h2 { font-size: 13px; margin: 0 0 8px; }',
    '.card p { font-size: 12px; line-height: 1.45; margin: 0; opacity: .78; }',
    '.state-grid { display: grid; gap: 8px; margin: 0; }',
    '.state-item { border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); display: grid; gap: 4px; grid-template-columns: minmax(110px, .7fr) minmax(0, 1.3fr); padding-top: 8px; }',
    '.state-item:first-child { border-top: 0; padding-top: 0; }',
    '.state-item dt { font-size: 11px; font-weight: 700; }',
    '.state-item dd { margin: 0; min-width: 0; }',
    '.state-item dd strong { display: block; font-size: 12px; overflow-wrap: anywhere; }',
    '.state-item dd span { display: block; font-size: 11px; line-height: 1.4; margin-top: 2px; opacity: .72; overflow-wrap: anywhere; }',
    '.projection-note { margin-bottom: 8px !important; }',
    '.live-log { display: grid; gap: 6px; list-style: decimal; margin: 0; max-height: 260px; overflow: auto; padding-left: 24px; }',
    '.live-log li { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; line-height: 1.45; overflow-wrap: anywhere; }',
    '.selection-grid { border: 0; display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); margin: 8px 0; min-width: 0; padding: 0; }',
    '.selection-grid legend { font-size: 11px; font-weight: 700; grid-column: 1 / -1; margin-bottom: 4px; padding: 0; }',
    '.selection-option { align-items: center; display: flex; font-size: 11px; gap: 6px; min-width: 0; }',
    '.selection-option span { overflow-wrap: anywhere; }',
    '.selection-list { border: 1px solid color-mix(in srgb, CanvasText 12%, transparent); border-radius: 8px; display: grid; gap: 6px; max-height: 180px; overflow: auto; padding: 8px; }',
    '.card h3 { font-size: 11px; margin: 12px 0 6px; }',
    '.card input[type="search"], .card input[type="date"], .card input[type="file"], .card textarea { background: Canvas; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); border-radius: 7px; color: CanvasText; font: inherit; max-width: 100%; min-width: 0; padding: 6px 8px; }',
    '.card textarea { display: block; margin: 8px 0; resize: vertical; width: 100%; }',
    '.selection-warning { color: CanvasText; font-weight: 600; margin-top: 8px !important; }',
    '.source-diagnostics { border-left: 3px solid color-mix(in srgb, CanvasText 25%, transparent); margin-top: 10px; padding-left: 8px; }',
    '.source-diagnostics strong { display: block; font-size: 11px; line-height: 1.45; overflow-wrap: anywhere; }',
    '.source-diagnostics p { margin-top: 4px !important; overflow-wrap: anywhere; }',
    '.visibility-row { border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); display: grid; gap: 3px; grid-template-columns: minmax(110px, .65fr) minmax(0, 1.35fr); padding: 7px 0; }',
    '.visibility-row strong { font-size: 11px; }',
    '.visibility-row span { font-size: 11px; line-height: 1.4; opacity: .76; overflow-wrap: anywhere; }',
    '.modes { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 12px; }',
    '.mode {',
    '  background: color-mix(in srgb, CanvasText 5%, Canvas);',
    '  border: 1px solid color-mix(in srgb, CanvasText 14%, transparent);',
    '  border-radius: 9px;',
    '  font-size: 11px;',
    '  font-weight: 650;',
    '  min-height: 40px;',
    '  padding: 8px 10px;',
    '}',
    '.mode:not([disabled]):hover { background: color-mix(in srgb, CanvasText 10%, Canvas); }',
    '.mode[disabled] { cursor: not-allowed; opacity: .62; }',
    '@media (max-width: 820px) {',
    '  .body { grid-template-columns: 1fr; padding: 12px; }',
    '  .card, .card[data-cbm-section="selection-import"], .card[data-cbm-section="live-log"], .card:first-child { grid-column: 1; }',
    '  .modes { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
    '}',
    '@media (max-width: 520px) { .modes { grid-template-columns: 1fr; } .statusbar { align-items: stretch; } .status-pill { width: 100%; justify-content: space-between; } }',
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after { scroll-behavior: auto !important; transition: none !important; animation: none !important; }',
    '}',
    '</style>',
    '<button class="launcher" type="button" aria-label="Open ChatGPT Backup Manager" aria-haspopup="dialog" aria-expanded="false" title="ChatGPT Backup Manager">',
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
    '<path fill="currentColor" d="M5 3h11a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 4h10V5H6v2Zm0 4h10V9H6v2Zm0 4h7v-2H6v2Zm0 4h10v-2H6v2Z"/>',
    '</svg>',
    '<span class="launcher-label">Backup</span>',
    '</button>',
    '<section class="manager" role="dialog" aria-modal="false" aria-labelledby="cbm-manager-title" aria-describedby="cbm-manager-description" hidden>',
    '<header class="header">',
    '<div class="title">',
    '<strong id="cbm-manager-title">ChatGPT Backup Manager</strong>',
    '<span id="cbm-manager-description">Signed-in live backup with local canonical archive integrity</span>',
    '</div>',
    '<div class="controls">',
    '<button class="control close" type="button">Close</button>',
    '</div>',
    '</header>',
    '<div class="statusbar" aria-label="Backup manager guarantees">',
    '<span class="status-pill"><strong>Source</strong><span>Signed-in ChatGPT primary</span></span>',
    '<span class="status-pill"><strong>Archive</strong><span>Local canonical authority</span></span>',
    '<span class="status-pill"><strong>Safety</strong><span>Manual run · paced · no bypass</span></span>',
    '</div>',
    '<main class="body">',
    '<section class="card" aria-label="Workflow modes">',
    '<h2>Workflow modes</h2>',
    '<p>Choose the backup operation. Live ChatGPT is the normal source; prepared export input is retained only as a recovery/fallback path.</p>',
    '<div class="modes" aria-label="Available workflow modes">',
    '<button class="control mode" type="button" data-cbm-mode="full-export" aria-disabled="true" disabled>Full Export</button>',
    '<button class="control mode" type="button" data-cbm-mode="incremental-sync" aria-disabled="true" disabled>Incremental Sync</button>',
    '<button class="control mode" type="button" data-cbm-mode="current-thread" aria-disabled="true" disabled>Current Thread</button>',
    '<button class="control mode" type="button" data-cbm-mode="recovery" aria-disabled="true" disabled>Recovery</button>',
    '</div>',
    '<p class="projection-note" data-cbm-workflow-status>Canonical workflow engine is not attached.</p>',
    '</section>',
    '<section class="card" data-cbm-section="operational-state" aria-label="Operational state" aria-live="polite" aria-atomic="false">',
    '<h2>Operational state</h2>',
    '<p>No canonical runtime projection is attached. T043 never substitutes a generic working state.</p>',
    '</section>',
    '<section class="card" data-cbm-section="live-log" aria-label="Live forensic log" aria-live="polite" aria-atomic="false">',
    '<h2>Live forensic log</h2>',
    '<p>No durable forensic events are currently attached.</p>',
    '</section>',
    '<section class="card" data-cbm-section="selection-import" aria-label="Selection and import">',
    '<h2>Selection and import</h2>',
    '<p>No canonical inventory/import projection is attached. T044 never infers selection or source completeness from page appearance.</p>',
    '</section>',
    '<section class="card" data-cbm-section="archive-visibility" aria-label="Archive visibility">',
    '<h2>Archive visibility</h2>',
    '<p>No canonical Archive Index/reader/report projection is attached. Derived reader/share outputs never become archive authority.</p>',
    '</section>',
    '</main>',
    '</section>',
  ].join("");
}

function rectLike(rect: DOMRect): RectLike {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

export function installOperationalManager(
  documentValue: Document,
  windowValue: Window,
): OperationalManagerController {
  const existing = documentValue.getElementById(HOST_ID);
  if (existing instanceof HTMLElement) {
    const controller = CONTROLLERS.get(existing);
    if (controller !== undefined) {
      return controller;
    }
    existing.remove();
  }

  const host = documentValue.createElement("div");
  host.id = HOST_ID;
  host.dataset.cbmVersion = OPERATIONAL_MANAGER_UI_VERSION;
  host.style.display = "contents";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = managerMarkup();

  const queriedLauncher =
    shadow.querySelector<HTMLButtonElement>(".launcher");
  const queriedPanel =
    shadow.querySelector<HTMLElement>(".manager");
  const queriedCloseButton =
    shadow.querySelector<HTMLButtonElement>(".close");
  if (
    queriedLauncher === null ||
    queriedPanel === null ||
    queriedCloseButton === null
  ) {
    throw new Error("T042 operational manager template is incomplete");
  }
  const launcher = queriedLauncher;
  const panel = queriedPanel;
  const closeButton = queriedCloseButton;

  let placement: LauncherPlacement = Object.freeze({
    kind: "fixed-fallback",
    selector: null,
    target: null,
  });
  let destroyed = false;
  let open = false;

  function updatePanelViewport(): void {
    if (destroyed) {
      return;
    }
    const sidebar = resolveVisibleSidebar(
      documentValue,
      windowValue.innerWidth,
    );
    const layout = computeOperationalViewport(
      {
        width: windowValue.innerWidth,
        height: windowValue.innerHeight,
      },
      sidebar === null
        ? null
        : rectLike(sidebar.getBoundingClientRect()),
    );
    panel.style.left = `${String(layout.left)}px`;
    panel.style.top = `${String(layout.top)}px`;
    panel.style.width = `${String(layout.width)}px`;
    panel.style.height = `${String(layout.height)}px`;
    panel.dataset.preservesSidebar = String(layout.preservesSidebar);
  }

  function applyPlacement(): void {
    if (destroyed) {
      return;
    }
    const next = resolveLauncherPlacement(documentValue);
    placement = next;

    launcher.classList.toggle(
      "launcher--fallback",
      next.kind === "fixed-fallback",
    );

    if (next.kind === "before-control" && next.target !== null) {
      const parent = next.target.parentElement;
      if (parent !== null) {
        if (
          host.parentElement !== parent ||
          host.nextSibling !== next.target
        ) {
          parent.insertBefore(host, next.target);
        }
      } else if (host.parentElement !== documentValue.body) {
        documentValue.body.append(host);
      }
    } else if (
      next.kind === "append-sidebar" &&
      next.target !== null
    ) {
      if (
        host.parentElement !== next.target ||
        next.target.lastElementChild !== host
      ) {
        next.target.append(host);
      }
    } else if (host.parentElement !== documentValue.body) {
      documentValue.body.append(host);
    }
    host.dataset.cbmPlacement = placement.kind;
    host.dataset.cbmAnchorSelector = placement.selector ?? "";
    updatePanelViewport();
  }

  function updateLauncherState(): void {
    launcher.setAttribute(
      "aria-expanded",
      String(open),
    );
    launcher.setAttribute(
      "aria-label",
      open
        ? "Close ChatGPT Backup Manager"
        : "Open ChatGPT Backup Manager",
    );
    launcher.title = open
      ? "Close ChatGPT Backup Manager"
      : "ChatGPT Backup Manager";
  }

  function openManager(): void {
    if (destroyed || open) {
      return;
    }
    open = true;
    panel.hidden = false;
    updateLauncherState();
    updatePanelViewport();
    closeButton.focus({ preventScroll: true });
  }

  function closeManager(): void {
    if (destroyed || !open) {
      return;
    }
    open = false;
    panel.hidden = true;
    updateLauncherState();
    launcher.focus({ preventScroll: true });
  }

  function toggleManager(): void {
    if (destroyed) {
      return;
    }
    if (open) {
      closeManager();
    } else {
      openManager();
    }
  }

  updateLauncherState();
  launcher.addEventListener("click", toggleManager);
  closeButton.addEventListener("click", closeManager);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      closeManager();
    }
  };
  const onResize = (): void => {
    updatePanelViewport();
  };

  documentValue.addEventListener("keydown", onKeyDown);
  windowValue.addEventListener("resize", onResize, { passive: true });

  let mutationQueued = false;
  const observer = new MutationObserver(() => {
    if (destroyed || mutationQueued) {
      return;
    }
    mutationQueued = true;
    queueMicrotask(() => {
      mutationQueued = false;
      if (!destroyed) {
        applyPlacement();
      }
    });
  });
  observer.observe(documentValue.documentElement, {
    childList: true,
    subtree: true,
  });

  const controller: OperationalManagerController = Object.freeze({
    version: OPERATIONAL_MANAGER_UI_VERSION,
    host,
    launcher,
    panel,
    isOpen: () => open,
    open: openManager,
    close: closeManager,
    refreshPlacement: applyPlacement,
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      observer.disconnect();
      documentValue.removeEventListener("keydown", onKeyDown);
      windowValue.removeEventListener("resize", onResize);
      launcher.removeEventListener("click", toggleManager);
      closeButton.removeEventListener("click", closeManager);
      CONTROLLERS.delete(host);
      host.remove();
    },
  });

  CONTROLLERS.set(host, controller);
  applyPlacement();
  return controller;
}
