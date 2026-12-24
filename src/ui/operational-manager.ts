import {
  OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
  OPERATIONAL_ACTIVITY_RETENTION_CONTRACT,
  OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
  operationalActivityNdjson,
  operationalActivitySanitizedSnapshot,
  operationalActivitySnapshot,
  operationalActivityStats,
  recordOperationalActivity,
  subscribeOperationalActivity,
} from "../logging/operational-activity.js";
import { createStatusAnnouncementPolicy } from "./status-announcer.js";

/** Round 7b: Settings live-log filter options (logging.liveFilters). */
export const LIVE_LOG_FILTER_VOCABULARY: readonly string[] = Object.freeze([
  "acquisition", "processing", "waiting", "retry", "cooldown", "filesystem",
  "transaction", "verification", "index", "collision", "semantic", "problem",
  "completion",
]);

const CATEGORY_TO_LIVE_FILTER: Readonly<Record<string, string>> = Object.freeze({
  api: "acquisition",
  catalog: "index",
  error: "problem",
  run: "completion",
});

/**
 * Round 7b: keys an Activity event matches in the live-log filter
 * vocabulary: its own category, the mapped category, and every segment of
 * its event type (e.g. retry.late-round-connectivity-check -> "retry").
 * ui/logger events have no filter option and always stay visible.
 */
export function liveLogFilterKeys(event: {
  readonly category: string;
  readonly eventType: string;
}): string[] {
  if (event.category === "ui" || event.category === "logger") {
    return [...LIVE_LOG_FILTER_VOCABULARY];
  }
  const keys = [event.category];
  const mapped = CATEGORY_TO_LIVE_FILTER[event.category];
  if (mapped !== undefined) keys.push(mapped);
  for (const part of event.eventType.toLowerCase().split(/[.\-_]/)) {
    if (part.length > 0) keys.push(part);
  }
  return keys;
}

export const OPERATIONAL_MANAGER_UI_VERSION = "ps-polish-3" as const;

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

/**
 * Account/profile footer row selectors used only to keep the launcher clear
 * of the account row (UI-3). They do not change launcher placement, so the
 * renderable launcher-anchor repair (KBUG-145) is preserved.
 */
export const CHATGPT_ACCOUNT_ROW_SELECTORS = Object.freeze([
  ...CHATGPT_LAUNCHER_CONTROL_SELECTORS,
  '[data-testid="accounts-profile-button"]',
  '[data-testid*="profile-button"]',
  '[data-testid*="account"][role="button"]',
] as const);

export type OperationalManagerTab =
  | "overview"
  | "selection"
  | "run"
  | "review"
  | "archive"
  | "problems"
  | "settings"
  | "activity";

export type OperationalWorkflowStage =
  | "destination"
  | "scan"
  | "select"
  | "run"
  | "review";

const WORKFLOW_STAGES = Object.freeze([
  "destination",
  "scan",
  "select",
  "run",
  "review",
] as const);

const TABS = Object.freeze([
  "overview",
  "selection",
  "run",
  "review",
  "archive",
  "problems",
  "settings",
  "activity",
] as const);

const STAGE_TAB: Readonly<
  Record<OperationalWorkflowStage, OperationalManagerTab>
> = Object.freeze({
  destination: "overview",
  scan: "overview",
  select: "selection",
  run: "run",
  review: "review",
});

export interface SemanticDomQueryPort {
  querySelector(selector: string): Element | null;
  querySelectorAll?(
    selector: string,
  ): ArrayLike<Element> | Iterable<Element>;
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
  readonly activeTab: () => OperationalManagerTab;
  readonly workflowStage: () => OperationalWorkflowStage;
  readonly isFocusMode: () => boolean;
  open(): void;
  close(): void;
  activateTab(tab: OperationalManagerTab): void;
  setWorkflowStage(stage: OperationalWorkflowStage): void;
  setFocusMode(enabled: boolean): void;
  refreshPlacement(): void;
  destroy(): void;
}

export interface OperationalManagerOptions {
  /** Test/harness-only opt-in; normal production uses the URL query gate. */
  readonly exposeDiagnostics?: boolean;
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

function launcherCandidates(
  query: SemanticDomQueryPort,
  selector: string,
): readonly Element[] {
  if (typeof query.querySelectorAll === "function") {
    return Array.from(query.querySelectorAll(selector));
  }
  const target = query.querySelector(selector);
  return target === null ? [] : [target];
}

function computedBoxStyle(
  element: Element,
): CSSStyleDeclaration | null {
  const view = element.ownerDocument?.defaultView ?? null;
  if (
    view === null ||
    typeof view.getComputedStyle !== "function"
  ) {
    return null;
  }
  return view.getComputedStyle(element);
}

function isHidingBoxStyle(
  style: CSSStyleDeclaration,
): boolean {
  const display = style.display.toLowerCase();
  const visibility = style.visibility.toLowerCase();
  return (
    display === "none" ||
    visibility === "hidden" ||
    visibility === "collapse"
  );
}

function hasUnusableBoxStyle(
  element: Element,
): boolean {
  const seen = new Set<Element>();
  let current: Element | null = element;
  while (current != null) {
    if (seen.has(current)) {
      return true;
    }
    seen.add(current);
    const style = computedBoxStyle(current);
    if (style !== null && isHidingBoxStyle(style)) {
      return true;
    }
    const parent: Element | null =
      current.parentElement ?? null;
    current = parent;
  }
  return false;
}

function hasUsableClientLayout(
  element: Element,
): boolean {
  if (typeof element.getBoundingClientRect !== "function") {
    return true;
  }
  const rect = element.getBoundingClientRect();
  if (
    rect == null ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return false;
  }
  if (typeof element.getClientRects !== "function") {
    return true;
  }
  const rects = element.getClientRects();
  return rects != null && rects.length > 0;
}

function isCurrentlyRenderableAnchor(
  element: Element,
): boolean {
  return (
    element.isConnected !== false &&
    !hasUnusableBoxStyle(element) &&
    hasUsableClientLayout(element)
  );
}

function firstRenderableCandidate(
  query: SemanticDomQueryPort,
  selectors: readonly string[],
): { selector: string; target: Element } | null {
  for (const selector of selectors) {
    for (const target of launcherCandidates(query, selector)) {
      if (
        target != null &&
        isCurrentlyRenderableAnchor(target)
      ) {
        return { selector, target };
      }
    }
  }
  return null;
}

export function resolveLauncherPlacement(
  query: SemanticDomQueryPort,
): LauncherPlacement {
  const control = firstRenderableCandidate(
    query,
    CHATGPT_LAUNCHER_CONTROL_SELECTORS,
  );
  if (control !== null) {
    return Object.freeze({
      kind: "before-control" as const,
      selector: control.selector,
      target: control.target,
    });
  }

  const sidebar = firstRenderableCandidate(
    query,
    CHATGPT_SIDEBAR_SELECTORS,
  );
  if (sidebar !== null) {
    return Object.freeze({
      kind: "append-sidebar" as const,
      selector: sidebar.selector,
      target: sidebar.target,
    });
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

const LAUNCHER_CLUSTER_HEIGHT = 36;
const LAUNCHER_CLUSTER_GAP = 8;
const LAUNCHER_CLUSTER_INSET = 8;
const LAUNCHER_CLUSTER_MAX_WIDTH = 220;

export interface LauncherClusterBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly avoidsAccount: boolean;
}

function rectanglesIntersect(
  first: RectLike,
  second: RectLike,
): boolean {
  return (
    first.left < second.right &&
    first.right > second.left &&
    first.top < second.bottom &&
    first.bottom > second.top
  );
}

function anchoredSidebar(
  sidebar: RectLike,
  viewportWidth: number,
): boolean {
  const sidebarRight = Math.min(
    viewportWidth,
    Math.max(0, sidebar.right),
  );
  return (
    sidebar.left <= 1 &&
    sidebarRight > MIN_VISIBLE_SIDEBAR_WIDTH &&
    sidebar.width >= MIN_VISIBLE_SIDEBAR_WIDTH &&
    sidebar.width <= viewportWidth * MAX_SIDEBAR_FRACTION
  );
}

/** Height of the bottom band of the sidebar treated as the account footer. */
export const SIDEBAR_FOOTER_BAND_PX = 96;

/**
 * UI-3 (round 2): the account footer row is always reserved, independent of
 * whether its markup is recognised. Live ChatGPT renders avatar, name/plan
 * and Upgrade in roughly the bottom 48-56 CSS px of the sidebar.
 */
export const SIDEBAR_FOOTER_RESERVE_PX = 72;

/**
 * Union of the interactive element rectangles that sit in the bottom band of
 * an anchored sidebar (account avatar, name/plan text, footer Upgrade). Used
 * when no account control matches a known selector, so the launcher is never
 * stacked on top of the account row.
 */
export function computeSidebarFooterRect(
  sidebar: RectLike,
  candidates: readonly RectLike[],
): RectLike | null {
  const bandTop = sidebar.bottom - SIDEBAR_FOOTER_BAND_PX;
  let union: { left: number; top: number; right: number; bottom: number } | null = null;
  for (const rect of candidates) {
    if (
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height) ||
      rect.width <= 0 ||
      rect.height <= 0 ||
      rect.top < bandTop ||
      rect.bottom > sidebar.bottom + 1 ||
      rect.right <= sidebar.left ||
      rect.left >= sidebar.right
    ) {
      continue;
    }
    union =
      union === null
        ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
        : {
            left: Math.min(union.left, rect.left),
            top: Math.min(union.top, rect.top),
            right: Math.max(union.right, rect.right),
            bottom: Math.max(union.bottom, rect.bottom),
          };
  }
  if (union === null) {
    return null;
  }
  return Object.freeze({
    ...union,
    width: union.right - union.left,
    height: union.bottom - union.top,
  });
}

export function computeLauncherClusterBox(
  viewport: ViewportSize,
  sidebar: RectLike | null,
  account: RectLike | null,
): LauncherClusterBox {
  const width = finiteNonNegative(viewport.width);
  const height = finiteNonNegative(viewport.height);
  const boxHeight = LAUNCHER_CLUSTER_HEIGHT;
  const fallbackWidth = Math.min(
    LAUNCHER_CLUSTER_MAX_WIDTH,
    Math.max(0, width - 32),
  );
  const fallback = (): LauncherClusterBox => {
    // Unknown layout: keep clear of a possible bottom-left account row.
    let fallbackTop = Math.max(
      0,
      height - SIDEBAR_FOOTER_RESERVE_PX - LAUNCHER_CLUSTER_GAP - boxHeight,
    );
    if (
      account !== null &&
      account.width > 0 &&
      account.height > 0 &&
      rectanglesIntersect(account, {
        left: 16,
        top: fallbackTop,
        right: 16 + fallbackWidth,
        bottom: fallbackTop + boxHeight,
        width: fallbackWidth,
        height: boxHeight,
      })
    ) {
      fallbackTop = Math.max(
        0,
        account.top - LAUNCHER_CLUSTER_GAP - boxHeight,
      );
    }
    const box = {
      left: 16,
      top: fallbackTop,
      width: fallbackWidth,
      height: boxHeight,
    };
    return Object.freeze({
      ...box,
      avoidsAccount:
        account === null ||
        !rectanglesIntersect(account, {
          ...box,
          right: box.left + box.width,
          bottom: box.top + box.height,
        }),
    });
  };

  if (
    sidebar === null ||
    width === 0 ||
    height === 0 ||
    !anchoredSidebar(sidebar, width)
  ) {
    return fallback();
  }

  const boxWidth = Math.max(
    96,
    Math.min(
      LAUNCHER_CLUSTER_MAX_WIDTH,
      sidebar.width - LAUNCHER_CLUSTER_INSET * 2,
    ),
  );
  const left = Math.min(
    Math.max(0, width - boxWidth),
    Math.max(0, sidebar.left + LAUNCHER_CLUSTER_INSET),
  );
  let top =
    sidebar.bottom - LAUNCHER_CLUSTER_INSET - boxHeight;
  if (
    account !== null &&
    account.width > 0 &&
    account.height > 0
  ) {
    top =
      account.top - LAUNCHER_CLUSTER_GAP - boxHeight;
  }
  top = Math.min(
    top,
    sidebar.bottom -
      SIDEBAR_FOOTER_RESERVE_PX -
      LAUNCHER_CLUSTER_GAP -
      boxHeight,
  );
  const minimumTop = Math.max(
    0,
    sidebar.top + LAUNCHER_CLUSTER_INSET,
  );
  top = Math.min(
    Math.max(minimumTop, top),
    Math.max(0, height - boxHeight),
  );
  const box = {
    left,
    top,
    right: left + boxWidth,
    bottom: top + boxHeight,
    width: boxWidth,
    height: boxHeight,
  };
  return Object.freeze({
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
    avoidsAccount:
      account === null || !rectanglesIntersect(account, box),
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

/**
 * Spec 18: every activity row shows its human-readable message beside the
 * stable event type, including INFO and DEBUG at baseline verbosity.
 * Verbosity adds compact operator data; it does not hide the message.
 * WARN and ERROR reasons stay visible when a message was recorded (DS-3).
 * `severity` stays in the signature so callers keep passing the event level.
 */
export function activityEventDetail(
  severity: string,
  message: string | null,
  verbose: boolean,
  data?: object | null,
): string {
  void severity;
  const parts: string[] = [];
  if (message !== null && message.length > 0) {
    parts.push(message);
  }
  if (
    verbose &&
    data !== null &&
    data !== undefined &&
    Object.keys(data).length > 0
  ) {
    let encoded = "";
    try {
      encoded = JSON.stringify(data);
    } catch {
      encoded = "";
    }
    if (encoded.length > 160) {
      encoded = encoded.slice(0, 157) + "...";
    }
    if (encoded.length > 2) {
      parts.push(encoded);
    }
  }
  return parts.length === 0 ? "" : " · " + parts.join(" · ");
}

export interface RunSelectedAvailabilityInput {
  readonly destroyed: boolean;
  readonly running: boolean;
  readonly attaching: boolean;
  readonly archiveReady: boolean;
  readonly resumablePending: boolean;
  readonly recoveryPending: boolean;
  readonly selectedCount: number;
  /** Active operation kind; only changes the wording of the running reason. */
  readonly operation?:
    | "scan"
    | "run"
    | "run-pending"
    | "recovery-preparation"
    | "local-outputs"
    | null;
  /** The attached archive's on-disk index is missing or invalid (in-memory block). */
  readonly indexBlocked?: boolean;
}

/**
 * Explains why "Run selected" is unavailable (DS-5). Returns null when the
 * action is allowed. Order mirrors refreshWorkflowActionability gating.
 */
export function runSelectedBlockedReason(
  input: RunSelectedAvailabilityInput,
): string | null {
  if (input.destroyed) {
    return "The backup manager is shutting down.";
  }
  if (input.running) {
    if (input.operation === "scan") {
      return "A scan is in progress. Wait for it to finish or stop it.";
    }
    if (input.operation === "local-outputs") {
      return "Local outputs are updating. Wait for them to finish.";
    }
    if (input.operation === "run-pending") {
      return "The backup has not started yet. It is waiting for the archive run lease.";
    }
    if (input.operation === "recovery-preparation") {
      return "Recovery preparation is underway. Wait for it to finish.";
    }
    return "A backup run is in progress. Wait for it to finish or stop it.";
  }
  if (input.attaching) {
    return "Connecting to the local archive…";
  }
  if (input.indexBlocked === true) {
    return "The attached archive's index on disk is missing or invalid. Rebuild it with Attach, or reattach the archive.";
  }
  if (!input.archiveReady) {
    return "Attach or create a local archive before running a backup.";
  }
  if (input.resumablePending) {
    return "An interrupted run is waiting. Resume it or close it before starting a new run.";
  }
  if (input.recoveryPending) {
    return "Local Recovery is required before starting a new run.";
  }
  if (input.selectedCount <= 0) {
    return "Select at least one conversation to run a backup.";
  }
  return null;
}

/**
 * Round 7 (WF-4): an official-export / manual import is a fallback source
 * (ADR-0037, T055 boundary "official export/manual input remains
 * fallback-only"). A run scans the signed-in account first and uses the
 * import only when that scan fails, so a conversation present only in the
 * import cannot be archived while the signed-in inventory is available.
 * Returns the blocking explanation, or null.
 */
export function importOnlySelectionBlockedReason(input: {
  readonly preparedImportActive: boolean;
  readonly liveInventoryConversationIds: ReadonlySet<string> | null;
  readonly selectedConversationIds: readonly string[];
}): string | null {
  if (!input.preparedImportActive || input.liveInventoryConversationIds === null) {
    return null;
  }
  const live = input.liveInventoryConversationIds;
  const importOnly = input.selectedConversationIds.filter((id) => !live.has(id));
  if (importOnly.length === 0) {
    return null;
  }
  return (
    String(importOnly.length) +
    " selected conversation(s) exist only in the prepared import, not in your signed-in ChatGPT inventory. " +
    "An official export is a fallback source: runs use the signed-in account first and use the import only when signed-in acquisition is unavailable, " +
    "so these cannot be archived from the import while you are signed in. Deselect them, or run while signed out of ChatGPT to use the import."
  );
}

/** Roving index for the launcher quick-action menu (APG menu pattern). */
export function nextMenuItemIndex(
  current: number,
  count: number,
  key: string,
): number | null {
  if (count <= 0) {
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export interface ScanScopeCounts {
  readonly conversations: number;
  readonly general: number;
  readonly projects: number;
  readonly projectConversations: number;
  readonly starred: number;
  readonly archived: number;
  readonly dateUnavailable: number;
}

/** Human-readable per-scope summary shown after a signed-in scan (DS-3). */
export function formatScanScopeSummary(counts: ScanScopeCounts): string {
  const base =
    `Signed-in scan found ${String(counts.conversations)} conversation(s): ` +
    `General ${String(counts.general)} · ` +
    `Projects ${String(counts.projects)} (${String(counts.projectConversations)} conversation(s)) · ` +
    `Starred ${String(counts.starred)} · ` +
    `Archived ${String(counts.archived)}.`;
  const dates =
    counts.dateUnavailable > 0
      ? ` ${String(counts.dateUnavailable)} conversation(s) have no usable provider date.`
      : "";
  return base + dates + " Review selection criteria before running a backup.";
}

function managerMarkup(): string {
  return [
    '<style>',
    ':host { all: initial; display: block; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; margin: 0; border: 0; padding: 0; background: transparent; width: 100%; height: 100%; overflow: visible; }',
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
    '  align-self: flex-start;',
    '  height: 36px;',
    '  margin: 0;',
    '  padding: 0;',
    '  width: 36px;',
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
    '.run-selected-reason { display: block; font-size: 11.5px; line-height: 1.35; margin-top: 4px; max-width: 280px; opacity: 0.85; }',
    '.launcher svg { width: 18px; height: 18px; flex: 0 0 auto; }',
    '.launcher-label { border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); height: 1px; margin: -1px; overflow: hidden; padding: 0; position: absolute; white-space: nowrap; width: 1px; }',
    '.launcher-cluster { align-items: flex-start; display: flex; flex-direction: column; gap: 5px; overflow: auto; pointer-events: none; position: fixed; z-index: 2; }',
    '.launcher-menu { display: flex; flex-direction: column; gap: 4px; min-width: 180px; pointer-events: auto; }',
    '.launcher-menu[hidden] { display: none; }',
    '.launcher-cluster--fallback { max-width: 220px; }',
    '.launcher-quick-row { display: grid; gap: 5px; grid-template-columns: minmax(0,1fr) minmax(0,1fr); margin: 0; }',
    '.launcher, .launcher-menu { pointer-events: auto; }',
    '.launcher-quick { appearance: none; background: color-mix(in srgb, CanvasText 8%, Canvas); border: 1px solid color-mix(in srgb, CanvasText 15%, transparent); border-radius: 8px; color: inherit; cursor: pointer; font: 650 11px/1.25 ui-sans-serif,system-ui,sans-serif; min-height: 33px; overflow: hidden; padding: 6px 8px; text-align: left; text-overflow: ellipsis; white-space: nowrap; width: 100%; }',
    '.launcher-quick:hover, .launcher-quick:focus-visible { background: color-mix(in srgb, #10a37f 18%, Canvas); border-color: color-mix(in srgb, #39d0aa 42%, transparent); outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, #39d0aa 30%, transparent); }',
    '.manager {',
    '  --cbm-accent: #10a37f;',
    '  --cbm-accent-2: #39d0aa;',
    '  --cbm-surface: color-mix(in srgb, CanvasText 5%, Canvas);',
    '  --cbm-surface-2: color-mix(in srgb, CanvasText 8%, Canvas);',
    '  --cbm-border: color-mix(in srgb, CanvasText 15%, transparent);',
    '  --cbm-muted: color-mix(in srgb, CanvasText 68%, Canvas);',
    '  --cbm-shadow: 0 18px 60px color-mix(in srgb, CanvasText 13%, transparent);',
    '  --cbm-card-shadow: 0 8px 24px color-mix(in srgb, CanvasText 7%, transparent);',
    '  --cbm-log-pane-percent: 35%;',
    '  background: radial-gradient(circle at 18% -8%, color-mix(in srgb, #10a37f 18%, transparent), transparent 30%), radial-gradient(circle at 94% 4%, color-mix(in srgb, #39d0aa 8%, transparent), transparent 24%), color-mix(in srgb, Canvas 96%, CanvasText 4%);',
    '  color: CanvasText;',
    '  display: grid;',
    '  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
    '  grid-template-rows: auto auto minmax(0, 1fr);',
    '  overflow: hidden;',
    '  pointer-events: auto;',
    '  position: fixed;',
    '  z-index: 1;',
    '  box-shadow: var(--cbm-shadow);',
    '}',
    '.manager[hidden] { display: none; }',
    '.preflight { background: color-mix(in srgb, Canvas 94%, CanvasText 6%); border: 1px solid var(--cbm-border); border-radius: 12px; display: grid; gap: 12px; inset: 12px; overflow: auto; padding: 16px; position: absolute; z-index: 5; }',
    '.preflight[hidden] { display: none; }',
    // Round 5: the modal is an absolutely positioned grid filling the panel;
    // without start alignment its rows (and the action buttons) stretched to
    // fill the remaining height.
    '.preflight { align-content: start; align-items: start; grid-auto-rows: max-content; }',
    '.preflight > .hero-actions { align-items: center; justify-content: flex-start; }',
    '.preflight > .hero-actions > .control { flex: 0 0 auto; width: auto; height: auto; min-height: 34px; max-width: 100%; }',
    '.brand { align-items: center; display: flex; flex: 1 1 320px; gap: 11px; min-width: 0; }',
    '.brand-mark { align-items: center; background: linear-gradient(145deg,#10a37f,#08745e 70%); border: 1px solid color-mix(in srgb,#39d0aa 58%,transparent); border-radius: 12px; box-shadow: 0 8px 22px color-mix(in srgb,#10a37f 24%,transparent); color: #fff; display: inline-flex; flex: 0 0 auto; height: 38px; justify-content: center; width: 38px; }',
    '.brand-mark svg { height: 20px; width: 20px; }',
    '.header {',
    '  align-items: center;',
    '  background: linear-gradient(180deg,color-mix(in srgb,Canvas 96%,CanvasText 4%),color-mix(in srgb,Canvas 91%,CanvasText 9%));',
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
    '.status-pill { background: color-mix(in srgb,Canvas 76%,transparent); border: 1px solid color-mix(in srgb, CanvasText 14%, transparent); border-radius: 999px; display: inline-flex; gap: 7px; align-items: center; padding: 6px 10px; font-size: 13px; line-height: 1.3; }',
    '.status-pill::before { background: var(--cbm-accent); border-radius: 999px; box-shadow: 0 0 0 3px color-mix(in srgb,var(--cbm-accent) 13%,transparent); content: ""; height: 6px; width: 6px; }',
    '.status-pill[data-kind="safety"]::before { background: color-mix(in srgb,CanvasText 45%,Canvas); box-shadow: none; }',
    '.status-pill strong { font-size: 12px; letter-spacing: .04em; text-transform: uppercase; opacity: .72; }',
    '.title { min-width: 0; }',
    '.title strong { display: block; font-size: 18px; line-height: 1.2; letter-spacing: -.01em; }',
    '.title span { display: block; font-size: 13.5px; line-height: 1.35; opacity: .76; margin-top: 3px; }',
    '.controls { display: flex; flex: 0 0 auto; gap: 8px; flex-wrap: wrap; }',
    '.control {',
    '  appearance: none;',
    '  background: color-mix(in srgb,Canvas 94%,CanvasText 6%);',
    '  border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);',
    '  border-radius: 9px;',
    '  color: CanvasText;',
    '  cursor: pointer;',
    '  font-weight: 650;',
    '  min-height: 34px;',
    '  padding: 6px 10px;',
    '  transition: background .14s ease,border-color .14s ease,transform .14s ease,box-shadow .14s ease;',
    '}',
    '.control:not([disabled]):hover { background: color-mix(in srgb,var(--cbm-accent) 9%,Canvas); border-color: color-mix(in srgb,var(--cbm-accent-2) 36%,transparent); transform: translateY(-1px); }',
    '.control[disabled] { cursor: not-allowed; opacity: .55; }',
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
    '.card h2 { font-size: 15px; margin: 0 0 8px; line-height: 1.3; }',
    '.card p { font-size: 13.5px; line-height: 1.5; margin: 0; opacity: .82; }',
    '.state-grid { display: grid; gap: 8px; margin: 0; }',
    '.state-item { border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); display: grid; gap: 4px; grid-template-columns: minmax(110px, .7fr) minmax(0, 1.3fr); padding-top: 8px; }',
    '.state-item:first-child { border-top: 0; padding-top: 0; }',
    '.state-item dt { font-size: 12.5px; font-weight: 700; line-height: 1.35; }',
    '.state-item dd { margin: 0; min-width: 0; }',
    '.state-item dd strong { display: block; font-size: 13.5px; line-height: 1.35; overflow-wrap: anywhere; }',
    '.state-item dd span { display: block; font-size: 12.5px; line-height: 1.45; margin-top: 2px; opacity: .76; overflow-wrap: anywhere; }',
    '.projection-note { margin-bottom: 8px !important; }',
    '.workflow-status-slot { margin: 8px 0 0 !important; overflow-wrap: anywhere; }',
    '.live-log { display: grid; gap: 6px; list-style: decimal; margin: 0; max-height: var(--cbm-log-pane-height, 35vh); overflow: auto; padding-left: 24px; }',
    '.live-log li { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; line-height: 1.5; overflow-wrap: anywhere; }',
    '.selection-grid { border: 0; display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); margin: 8px 0; min-width: 0; padding: 0; }',
    '.selection-grid legend { font-size: 12.5px; font-weight: 700; grid-column: 1 / -1; margin-bottom: 4px; padding: 0; }',
    '.selection-option { align-items: center; display: flex; font-size: 12.5px; line-height: 1.4; gap: 6px; min-width: 0; }',
    '.selection-option span { overflow-wrap: anywhere; }',
    '.selection-list { border: 1px solid color-mix(in srgb, CanvasText 12%, transparent); border-radius: 8px; display: grid; gap: 6px; max-height: 180px; overflow: auto; padding: 8px; }',
    '.card h3 { font-size: 13px; margin: 12px 0 6px; }',
    '.card input[type="search"], .card input[type="date"], .card input[type="file"], .card textarea { background: Canvas; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); border-radius: 7px; color: CanvasText; font: inherit; max-width: 100%; min-width: 0; padding: 6px 8px; }',
    '.card textarea { display: block; margin: 8px 0; resize: vertical; width: 100%; }',
    '.selection-warning { color: CanvasText; font-weight: 600; margin-top: 8px !important; }',
    '.resume-run-picker { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }',
    '.resume-run-picker span { font-size: 12.5px; font-weight: 700; }',
    '.resume-run-picker select { background: Canvas; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); border-radius: 7px; color: CanvasText; font: inherit; max-width: min(100%, 680px); min-width: 240px; padding: 6px 8px; }',
    '.source-diagnostics { border-left: 3px solid color-mix(in srgb, CanvasText 25%, transparent); margin-top: 10px; padding-left: 8px; }',
    '.source-diagnostics strong { display: block; font-size: 12.5px; line-height: 1.45; overflow-wrap: anywhere; }',
    '.source-diagnostics p { margin-top: 4px !important; overflow-wrap: anywhere; }',
    '.visibility-row { border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); display: grid; gap: 3px; grid-template-columns: minmax(110px, .65fr) minmax(0, 1.35fr); padding: 7px 0; }',
    '.visibility-row strong { font-size: 12.5px; }',
    '.visibility-row span { font-size: 12.5px; line-height: 1.45; opacity: .8; overflow-wrap: anywhere; }',
    '.modes { display: grid; gap: 8px; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 12px; }',
    '.mode {',
    '  background: color-mix(in srgb, CanvasText 5%, Canvas);',
    '  border: 1px solid color-mix(in srgb, CanvasText 14%, transparent);',
    '  border-radius: 9px;',
    '  font-size: 12.5px;',
    '  font-weight: 650;',
    '  min-height: 40px;',
    '  padding: 8px 10px;',
    '}',
    '.mode:not([disabled]):hover { background: color-mix(in srgb, CanvasText 10%, Canvas); }',
    '.mode[disabled] { cursor: not-allowed; opacity: .62; }',
    '.body { display: grid; gap: 0; grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); min-height: 0; overflow: hidden; padding: 0; }',
    '.workflow-shell { border-bottom: 1px solid var(--cbm-border); background: linear-gradient(180deg,color-mix(in srgb,Canvas 93%,CanvasText 7%),color-mix(in srgb,Canvas 96%,CanvasText 4%)); padding: 11px 16px 12px; }',
    '.workflow-shell-top { align-items: center; display: flex; gap: 10px; justify-content: space-between; margin-bottom: 8px; }',
    '.workflow-shell-top strong { font-size: 12.5px; letter-spacing: .04em; text-transform: uppercase; }',
    '.workflow-shell-top span { font-size: 12px; line-height: 1.35; opacity: .74; text-align: right; }',
    '.workflow-steps { display: grid; gap: 6px; grid-template-columns: repeat(5,minmax(0,1fr)); }',
    '.workflow-step { appearance: none; background: color-mix(in srgb,Canvas 82%,CanvasText 18%); border: 1px solid var(--cbm-border); border-radius: 11px; color: inherit; cursor: pointer; display: grid; gap: 4px; min-height: 50px; padding: 7px 9px; text-align: left; transition: background .14s ease,border-color .14s ease,transform .14s ease; }',
    '.workflow-step:hover { background: color-mix(in srgb,var(--cbm-accent) 7%,Canvas); transform: translateY(-1px); }',
    '.workflow-step span { align-items: center; display: flex; font-size: 12px; font-weight: 800; gap: 6px; letter-spacing: .05em; text-transform: uppercase; }',
    '.workflow-step small { font-size: 12px; line-height: 1.35; opacity: .74; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.workflow-step::before { background: color-mix(in srgb, CanvasText 20%, transparent); border-radius: 99px; content: ""; height: 3px; }',
    '.workflow-step[data-stage-state="active"] { background: linear-gradient(145deg,color-mix(in srgb,#10a37f 16%,Canvas),color-mix(in srgb,#39d0aa 6%,Canvas)); border-color: color-mix(in srgb, #39d0aa 56%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, #39d0aa 12%, transparent),0 5px 18px color-mix(in srgb,#10a37f 10%,transparent); }',
    '.workflow-step[data-stage-state="active"]::before { background: #39d0aa; }',
    '.workflow-step[data-stage-state="complete"]::before { background: #10a37f; }',
    '.workspace { display: grid; grid-template-columns: 196px minmax(0,1fr); min-height: 0; overflow: hidden; }',
    '.tabs { background: linear-gradient(180deg,color-mix(in srgb,Canvas 90%,CanvasText 10%),color-mix(in srgb,Canvas 94%,CanvasText 6%)); border-right: 1px solid var(--cbm-border); display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow: auto; padding: 12px 9px; }',
    '.tab { align-items: center; appearance: none; background: transparent; border: 1px solid transparent; border-radius: 9px; color: inherit; cursor: pointer; display: flex; font-size: 13px; font-weight: 700; gap: 8px; min-height: 41px; padding: 8px 10px; text-align: left; transition: background .14s ease,border-color .14s ease; }',
    '.tab::before { background: color-mix(in srgb,CanvasText 24%,transparent); border-radius: 999px; content: ""; flex: 0 0 auto; height: 6px; width: 6px; }',
    '.tab[aria-selected="true"]::before { background: var(--cbm-accent); box-shadow: 0 0 0 3px color-mix(in srgb,var(--cbm-accent) 12%,transparent); }',
    '.tab:hover { background: color-mix(in srgb, CanvasText 6%, transparent); }',
    '.tab[aria-selected="true"] { background: color-mix(in srgb, #10a37f 15%, Canvas); border-color: color-mix(in srgb, #39d0aa 35%, transparent); color: CanvasText; }',
    '.tab[data-cbm-tab="problems"] { margin-top: auto; }',
    '.content { background: linear-gradient(180deg,color-mix(in srgb,Canvas 96%,CanvasText 4%),Canvas 32%); min-height: 0; overflow: auto; --cbm-content-pad-top: 17px; padding: var(--cbm-content-pad-top) 19px 28px; }',
    '.tab-panel[hidden] { display: none; }',
    '.tab-panel { display: grid; gap: 12px; min-width: 0; }',
    '.tab-panel > .card { margin: 0; }',
    '.hero { align-items: center; background: radial-gradient(circle at 4% 0%,color-mix(in srgb,#39d0aa 16%,transparent),transparent 35%),linear-gradient(145deg,color-mix(in srgb,#10a37f 13%,Canvas),color-mix(in srgb,CanvasText 5%,Canvas)); border: 1px solid color-mix(in srgb,#39d0aa 32%,transparent); border-radius: 15px; box-shadow: var(--cbm-card-shadow); display: flex; flex-wrap: wrap; gap: 14px; justify-content: space-between; padding: 16px 17px; }',
    '.hero-copy { flex: 1 1 300px; min-width: 0; }',
    '.hero-copy strong { display: block; font-size: 17px; line-height: 1.3; }',
    '.hero-copy span { display: block; font-size: 13px; line-height: 1.5; margin-top: 4px; opacity: .78; }',
    '.hero-actions { display: flex; flex-wrap: wrap; gap: 7px; }',
    '.control.primary { background: linear-gradient(135deg,#10a37f,#08745e); border-color: color-mix(in srgb,#39d0aa 40%,transparent); color: #fff; font-weight: 750; }',
    '.overview-grid { display: grid; gap: 12px; grid-template-columns: repeat(2,minmax(0,1fr)); }',
    '.workflow-card { background: color-mix(in srgb,Canvas 91%,CanvasText 9%); border: 1px solid var(--cbm-border); border-radius: 13px; box-shadow: 0 5px 16px color-mix(in srgb,CanvasText 5%,transparent); display: grid; gap: 9px; min-height: 146px; padding: 14px; }',
    '.workflow-card h2 { margin: 0; }',
    '.workflow-card-footer { align-items: center; display: flex; flex-wrap: wrap; gap: 7px; justify-content: space-between; margin-top: auto; }',
    '.state-badge { border: 1px solid var(--cbm-border); border-radius: 999px; font-size: 12px; font-weight: 750; padding: 5px 8px; line-height: 1.25; }',
    '.mode-cards { display: grid; gap: 9px; grid-template-columns: repeat(auto-fit,minmax(220px,1fr)); }',
    '.mode-card { appearance: none; background: color-mix(in srgb,Canvas 93%,CanvasText 7%); border: 1px solid var(--cbm-border); border-radius: 13px; color: inherit; cursor: pointer; display: grid; gap: 6px; min-height: 98px; overflow: hidden; padding: 13px; position: relative; text-align: left; transition: background .14s ease,border-color .14s ease,transform .14s ease,box-shadow .14s ease; }',
    '.mode-card::before { background: linear-gradient(90deg,var(--cbm-accent),var(--cbm-accent-2)); content: ""; height: 3px; left: 0; opacity: .55; position: absolute; right: 0; top: 0; }',
    '.mode-card:not([disabled]):hover { box-shadow: var(--cbm-card-shadow); transform: translateY(-1px); }',
    '.mode-card strong { font-size: 14px; line-height: 1.3; }',
    '.mode-card span { font-size: 12.5px; line-height: 1.48; opacity: .76; }',
    '.mode-card:not([disabled]):hover { background: color-mix(in srgb,#10a37f 10%,Canvas); border-color: color-mix(in srgb,#39d0aa 35%,transparent); }',
    '.mode-card[disabled] { cursor: not-allowed; opacity: .68; }',
    '.section-heading { align-items: flex-start; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; }',
    '.section-heading h2 { font-size: 17px; line-height: 1.3; margin: 0; }',
    '.section-heading p { font-size: 12.5px; line-height: 1.45; margin: 0; opacity: .76; }',
    '.disclosure { background: var(--cbm-surface); border: 1px solid var(--cbm-border); border-radius: 11px; overflow: clip; }',
    '.disclosure > summary { cursor: pointer; font-size: 13px; font-weight: 750; list-style: none; padding: 11px 12px; }',
    '.disclosure > summary::-webkit-details-marker { display: none; }',
    '.disclosure > summary::before { content: "›"; display: inline-block; margin-right: 7px; transform: rotate(0deg); }',
    '.disclosure[open] > summary::before { transform: rotate(90deg); }',
    '.disclosure-body { border-top: 1px solid var(--cbm-border); padding: 11px 12px; }',
    '.selection-footer { align-items: center; background: color-mix(in srgb,Canvas 94%,CanvasText 6%); border: 1px solid var(--cbm-border); border-radius: 10px; bottom: 0; box-shadow: 0 -6px 14px color-mix(in srgb,CanvasText 10%,transparent); display: flex; flex-wrap: wrap; gap: 8px 14px; justify-content: space-between; padding: 8px 12px; position: sticky; z-index: 5; }',
    '.selection-footer-action { align-items: center; display: flex; flex-wrap: wrap; gap: 4px 10px; min-width: 0; }',
    '.selection-footer .run-selected-reason { margin-top: 0; max-width: 360px; }',
    '.selection-layout { display: grid; gap: 10px; min-width: 0; }',
    '.selection-layout > * { min-width: 0; }',
    '.selection-filters > summary { cursor: pointer; font-weight: 700; padding: 6px 2px; }',
    '.selection-filter-group { border: 0; display: grid; gap: 4px; margin: 0; min-width: 0; padding: 0; }',
    '.selection-filter-group legend { font-size: 12px; font-weight: 700; margin-bottom: 2px; padding: 0; }',
    '[data-cbm-selection-layout="wide"] .selection-layout { align-items: start; grid-template-columns: minmax(190px,230px) minmax(0,1fr); }',
    '[data-cbm-selection-layout="wide"] .selection-filters > summary { display: none; }',
    '[data-cbm-selection-layout="wide"] .selection-filters { position: sticky; top: calc(52px - var(--cbm-content-pad-top, 17px)); }',
    '[data-cbm-selection-layout="wide"] .selection-filters > .selection-grid { grid-template-columns: 1fr; }',
    '.selection-toolbar { align-items: center; backdrop-filter: blur(12px); background: color-mix(in srgb,Canvas 88%,transparent); border: 1px solid var(--cbm-border); border-radius: 10px; display: flex; flex-wrap: wrap; gap: 7px; position: sticky; top: -4px; z-index: 4; padding: 8px; }',
    '.selection-kpis, .run-kpis, .review-kpis { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit,minmax(118px,1fr)); }',
    '.run-focus { align-items: center; background: linear-gradient(145deg,color-mix(in srgb,var(--cbm-accent) 15%,Canvas),color-mix(in srgb,CanvasText 5%,Canvas)); border: 1px solid color-mix(in srgb,var(--cbm-accent-2) 35%,transparent); border-radius: 13px; display: flex; gap: 14px; justify-content: space-between; padding: 13px 14px; }',
    '.run-focus > div { flex: 1 1 0; min-width: 0; }',
    '.run-focus-eyebrow { display: block; font-size: 12px; font-weight: 850; letter-spacing: .07em; opacity: .74; text-transform: uppercase; }',
    '.run-focus strong:not(.run-focus-percent) { display: block; font-size: 16px; line-height: 1.3; margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.run-focus-detail { display: block; font-size: 12.5px; line-height: 1.48; margin-top: 4px; opacity: .76; }',
    '.run-focus-percent { flex: 0 0 auto; font-size: 24px; letter-spacing: -.04em; }',
    '.run-outcomes { display: flex; flex-wrap: wrap; gap: 6px; }',
    '.run-outcome { background: color-mix(in srgb,CanvasText 6%,Canvas); border: 1px solid var(--cbm-border); border-radius: 999px; font-size: 9px; font-weight: 750; padding: 5px 8px; }',
    '.run-outcome[data-tone="good"] { background: color-mix(in srgb,#10a37f 11%,Canvas); border-color: color-mix(in srgb,#10a37f 28%,transparent); }',
    '.run-outcome[data-tone="attention"] { background: color-mix(in srgb,#ff7a70 10%,Canvas); border-color: color-mix(in srgb,#ff7a70 35%,transparent); }',
    '.run-telemetry { display: grid; gap: 7px; grid-template-columns: repeat(auto-fit,minmax(150px,1fr)); }',
    '.run-telemetry-item { background: color-mix(in srgb,Canvas 94%,CanvasText 6%); border: 1px solid var(--cbm-border); border-radius: 10px; display: grid; gap: 2px; min-width: 0; padding: 9px 10px; }',
    '.run-telemetry-item > span { font-size: 8px; font-weight: 850; letter-spacing: .06em; opacity: .62; text-transform: uppercase; }',
    '.run-telemetry-item > strong { font-size: 11px; overflow-wrap: anywhere; }',
    '.run-telemetry-item > small { font-size: 9px; line-height: 1.35; opacity: .65; overflow-wrap: anywhere; }',
    '.kpi { background: var(--cbm-surface); border: 1px solid var(--cbm-border); border-radius: 10px; padding: 9px 10px; }',
    '.kpi strong { display: block; font-size: 15px; }',
    '.kpi span { display: block; font-size: 9px; margin-top: 2px; opacity: .66; text-transform: uppercase; }',
    '.selection-list { max-height: 340px; }',
    '.state-grid { gap: 7px; }',
    '.state-item { background: var(--cbm-surface); border: 1px solid var(--cbm-border); border-radius: 9px; padding: 9px 10px; }',
    '.state-item:first-child { border-top: 1px solid var(--cbm-border); padding-top: 9px; }',
    '.progress-track { background: color-mix(in srgb,CanvasText 11%,Canvas); border-radius: 999px; height: 8px; overflow: hidden; }',
    '.progress-fill { background: linear-gradient(90deg,#10a37f,#39d0aa); border-radius: inherit; height: 100%; min-width: 2px; }',
    '.progress-fill[data-indeterminate="true"] { width: 35% !important; }',
    '.review-summary { display: grid; gap: 12px; }',
    '.review-actions, .problem-actions { display: flex; flex-wrap: wrap; gap: 7px; }',
    '.problem-summary { background: color-mix(in srgb,#ffb020 8%,Canvas); border: 1px solid color-mix(in srgb,#ffb020 28%,transparent); border-radius: 10px; display: grid; gap: 3px; padding: 10px 11px; }',
    '.problem-summary strong { font-size: 11px; }',
    '.problem-summary span { font-size: 9px; line-height: 1.4; opacity: .72; }',
    '.problem-list { display: grid; gap: 7px; }',
    '.problem { background: var(--cbm-surface); border: 1px solid var(--cbm-border); border-left: 3px solid color-mix(in srgb,#ff7a70 78%,transparent); border-radius: 9px; padding: 9px 10px; }',
    '.problem-clean { border-left-color: var(--cbm-accent); }',
    '.problem-header { align-items: center; display: flex; gap: 8px; justify-content: space-between; }',
    '.problem-title { font-size: 11px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.problem-badge { border: 1px solid var(--cbm-border); border-radius: 999px; flex: 0 0 auto; font-size: 8px; font-weight: 850; padding: 3px 6px; text-transform: uppercase; }',
    '.problem-badge[data-tone="danger"] { background: color-mix(in srgb,#ff5f57 11%,Canvas); border-color: color-mix(in srgb,#ff5f57 36%,transparent); }',
    '.problem-badge[data-tone="attention"] { background: color-mix(in srgb,#ffb020 11%,Canvas); border-color: color-mix(in srgb,#ffb020 34%,transparent); }',
    '.problem-identity { display: block; font-family: ui-monospace,SFMono-Regular,Consolas,monospace; font-size: 8px; margin-top: 3px; opacity: .56; overflow-wrap: anywhere; }',
    '.problem-meta { font-size: 9px !important; line-height: 1.4 !important; margin-top: 5px !important; opacity: .76 !important; overflow-wrap: anywhere; }',
    '.settings-grid { display: grid; gap: 10px; grid-template-columns: repeat(2,minmax(0,1fr)); }',
    '.setting { background: var(--cbm-surface); border: 1px solid var(--cbm-border); border-radius: 11px; padding: 12px; }',
    '.setting strong { display: block; font-size: 11px; }',
    '.setting span { display: block; font-size: 10px; line-height: 1.45; margin-top: 4px; opacity: .7; }',
    '.settings-toolbar { align-items: center; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; }',
    '.settings-toolbar > div { min-width: 0; }',
    '.settings-toolbar strong { display: block; font-size: 12px; }',
    '.settings-toolbar span { display: block; font-size: 10px; line-height: 1.45; margin-top: 3px; opacity: .7; }',
    '.settings-groups { display: grid; gap: 10px; grid-template-columns: repeat(2,minmax(0,1fr)); margin-top: 12px; }',
    '.settings-group { background: color-mix(in srgb,Canvas 92%,CanvasText 8%); border: 1px solid var(--cbm-border); border-radius: 12px; overflow: hidden; }',
    '.settings-group-header { border-bottom: 1px solid var(--cbm-border); padding: 10px 11px; }',
    '.settings-group-header strong { display: block; font-size: 11px; }',
    '.settings-group-header span { display: block; font-size: 9px; line-height: 1.4; margin-top: 3px; opacity: .68; }',
    '.setting-control { align-items: center; border-top: 1px solid color-mix(in srgb,CanvasText 9%,transparent); display: grid; gap: 10px; grid-template-columns: minmax(0,1fr) auto; padding: 10px 11px; }',
    '.setting-control:first-of-type { border-top: 0; }',
    '.setting-control-copy strong { display: block; font-size: 10px; }',
    '.setting-control-copy span { display: block; font-size: 9px; line-height: 1.35; margin-top: 2px; opacity: .67; }',
    '.setting-control-actions { align-items: center; display: flex; gap: 6px; }',
    '.setting-control input[type="number"], .setting-control select { background: Canvas; border: 1px solid var(--cbm-border); border-radius: 8px; color: inherit; min-height: 31px; min-width: 92px; padding: 4px 7px; }',
    '.setting-control input[type="checkbox"] { height: 18px; width: 18px; }',
    '.setting-multi-select { display: flex; flex-wrap: wrap; gap: 5px; justify-content: flex-end; max-width: 330px; }',
    '.setting-multi-option { align-items: center; background: color-mix(in srgb,CanvasText 5%,Canvas); border: 1px solid var(--cbm-border); border-radius: 999px; cursor: pointer; display: inline-flex; font-size: 9px; font-weight: 700; gap: 4px; padding: 4px 7px 4px 5px; text-transform: capitalize; }',
    '.setting-multi-option:has(input:checked) { background: color-mix(in srgb,var(--cbm-accent) 11%,Canvas); border-color: color-mix(in srgb,var(--cbm-accent-2) 32%,transparent); }',
    '.setting-multi-option input { height: 14px !important; margin: 0; width: 14px !important; }',
    '.setting-value { background: color-mix(in srgb,CanvasText 6%,Canvas); border: 1px solid var(--cbm-border); border-radius: 8px; font-size: 9px; font-weight: 750; padding: 5px 7px; }',
    '.setting-unit { font-size: 9px; font-weight: 800; opacity: .62; }',
    '.setting-reset { min-height: 30px; padding: 4px 7px; }',
    '.settings-status { font-size: 10px !important; margin-top: 9px !important; opacity: .72; }',
    '.focus[aria-pressed="true"] { border-color: color-mix(in srgb,#39d0aa 48%,transparent); background: color-mix(in srgb,#10a37f 14%,Canvas); }',
    '@media (max-width: 1180px) { .settings-grid,.settings-groups { grid-template-columns: 1fr; } }',
    '@media (max-width: 900px) { .overview-grid { grid-template-columns: 1fr; } }',
    '@media (max-width: 820px) {',
    '  .content { --cbm-content-pad-top: 12px; padding: var(--cbm-content-pad-top) 12px 12px; }',
    '  .workflow-steps { gap: 4px; }',
    '  .workflow-step { min-height: 42px; padding: 6px 7px; }',
    '  .workflow-step small { display: none; }',
    '  .mode-cards { grid-template-columns: 1fr; }',
    '  .card, .card[data-cbm-section="selection-import"], .card[data-cbm-section="live-log"], .card:first-child { grid-column: 1; }',
    '}',
    '@media (max-width: 520px) { .content { --cbm-content-pad-top: 10px; padding: var(--cbm-content-pad-top); } .statusbar { align-items: stretch; } .status-pill { width: 100%; justify-content: space-between; } .header { padding: 9px 10px; } .workflow-shell { padding: 8px 10px; } .workflow-shell-top span { display: none; } .hero { padding: 11px; } }',
    '.active-operation-bar { display: none; }',
    ':host([data-cbm-workflow-busy="true"]) .body { grid-template-rows: auto auto minmax(0,1fr); }',
    ':host([data-cbm-workflow-busy="true"]) .workflow-shell { padding: 6px 16px; }',
    ':host([data-cbm-workflow-busy="true"]) .active-operation-bar { align-items: center; background: color-mix(in srgb,Canvas 90%,var(--cbm-accent) 10%); border-bottom: 1px solid var(--cbm-border); display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 4px 16px; }',
    ':host([data-cbm-workflow-busy="true"]) .tab-panel { gap: 8px; }',
    '.active-operation-bar > strong { font-size: 12.5px; }',
    ':host([data-cbm-density="compact"]) .content { --cbm-content-pad-top: 11px; padding: var(--cbm-content-pad-top) 13px 18px; }',
    ':host([data-cbm-density="compact"]) .tab-panel { gap: 8px; }',
    ':host([data-cbm-density="compact"]) .workflow-card, :host([data-cbm-density="compact"]) .card { padding: 10px; }',
    ':host([data-cbm-density="compact"]) .setting-control { padding: 7px 9px; }',
    ':host([data-cbm-reduced-motion="reduce"]) *, :host([data-cbm-reduced-motion="reduce"]) *::before, :host([data-cbm-reduced-motion="reduce"]) *::after { scroll-behavior: auto !important; transition: none !important; animation: none !important; }',
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after { scroll-behavior: auto !important; transition: none !important; animation: none !important; }',
    '}',

    '/* Final product-polish layer: presentation only; no workflow semantics. */',
    '.manager { --cbm-panel: color-mix(in srgb,Canvas 94%,CanvasText 6%); --cbm-panel-raised: color-mix(in srgb,Canvas 89%,CanvasText 11%); --cbm-panel-soft: color-mix(in srgb,Canvas 96%,CanvasText 4%); --cbm-highlight: color-mix(in srgb,#39d0aa 24%,transparent); --cbm-shadow-sm: 0 6px 18px color-mix(in srgb,CanvasText 8%,transparent); --cbm-shadow-md: 0 14px 38px color-mix(in srgb,CanvasText 11%,transparent); --cbm-shadow-lg: 0 26px 78px color-mix(in srgb,CanvasText 16%,transparent); box-shadow: var(--cbm-shadow-lg), inset 1px 0 0 color-mix(in srgb,CanvasText 7%,transparent); }',
    '.manager::before { background: linear-gradient(90deg,var(--cbm-accent),var(--cbm-accent-2),color-mix(in srgb,var(--cbm-accent) 35%,transparent)); content: ""; height: 2px; left: 0; pointer-events: none; position: absolute; right: 0; top: 0; z-index: 3; }',
    '.launcher { background: linear-gradient(135deg,#10a37f,#08745e 78%); border-color: color-mix(in srgb,#39d0aa 52%,transparent); box-shadow: 0 10px 24px color-mix(in srgb,#10a37f 22%,transparent), inset 0 1px 0 rgba(255,255,255,.18); color: #fff; font-weight: 760; min-height: 38px; transition: transform .16s ease,box-shadow .16s ease,border-color .16s ease,filter .16s ease; }',
    '.launcher:hover { background: linear-gradient(135deg,#18ad88,#0a8068 78%); border-color: color-mix(in srgb,#39d0aa 72%,transparent); box-shadow: 0 14px 30px color-mix(in srgb,#10a37f 28%,transparent), inset 0 1px 0 rgba(255,255,255,.2); filter: saturate(1.05); transform: translateY(-1px); }',
    '.launcher:focus-visible { box-shadow: 0 0 0 3px color-mix(in srgb,#39d0aa 34%,transparent),0 12px 28px color-mix(in srgb,#10a37f 24%,transparent); }',
    '.launcher svg { filter: drop-shadow(0 1px 2px rgba(0,0,0,.18)); }',
    '.launcher-quick-row { gap: 6px; }',
    '.launcher-quick { background: color-mix(in srgb,Canvas 88%,CanvasText 12%); border-color: color-mix(in srgb,CanvasText 15%,transparent); box-shadow: 0 4px 12px color-mix(in srgb,CanvasText 6%,transparent); font-weight: 720; transition: transform .14s ease,background .14s ease,border-color .14s ease,box-shadow .14s ease; }',
    '.launcher-quick:hover { box-shadow: 0 7px 16px color-mix(in srgb,CanvasText 9%,transparent); transform: translateY(-1px); }',
    '.launcher-quick:disabled, .launcher-quick[aria-disabled="true"] { cursor: not-allowed; opacity: 0.45; box-shadow: none; transform: none; }',
    '.launcher-quick:disabled:hover, .launcher-quick[aria-disabled="true"]:hover, .launcher-quick:disabled:focus-visible { background: color-mix(in srgb, CanvasText 8%, Canvas); border-color: color-mix(in srgb, CanvasText 15%, transparent); box-shadow: none; cursor: not-allowed; outline: none; transform: none; }',
    '.header { backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); background: linear-gradient(180deg,color-mix(in srgb,Canvas 90%,transparent),color-mix(in srgb,Canvas 82%,CanvasText 18%)); box-shadow: 0 8px 28px color-mix(in srgb,CanvasText 7%,transparent); position: relative; z-index: 2; }',
    '.brand-mark { box-shadow: 0 10px 26px color-mix(in srgb,#10a37f 28%,transparent), inset 0 1px 0 rgba(255,255,255,.28), inset 0 -1px 0 rgba(0,0,0,.16); position: relative; }',
    '.brand-mark::after { background: linear-gradient(140deg,rgba(255,255,255,.42),transparent 52%); border-radius: 10px; content: ""; inset: 2px; opacity: .45; pointer-events: none; position: absolute; }',
    '.brand-eyebrow { color: color-mix(in srgb,var(--cbm-accent) 76%,CanvasText); display: block; font-size: 8px !important; font-weight: 850; letter-spacing: .115em; line-height: 1.15; margin: 0 0 2px !important; opacity: .9 !important; text-transform: uppercase; }',
    '.title strong { font-size: 15px; font-weight: 760; letter-spacing: -.018em; }',
    '.title #cbm-manager-description { font-size: 10px; margin-top: 2px; opacity: .66; }',
    '.controls .control { backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); background: color-mix(in srgb,Canvas 78%,transparent); border-color: color-mix(in srgb,CanvasText 16%,transparent); box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 74%,transparent); font-size: 10px; font-weight: 720; }',
    '.controls .control:not([disabled]):hover { box-shadow: 0 7px 18px color-mix(in srgb,CanvasText 8%,transparent),inset 0 1px 0 color-mix(in srgb,Canvas 80%,transparent); }',
    '.controls .close { border-color: color-mix(in srgb,CanvasText 28%,transparent); font-weight: 780; }',
    '.controls .close:hover { background: color-mix(in srgb,#ef6a61 11%,Canvas); border-color: color-mix(in srgb,#ef6a61 34%,transparent); }',
    '.statusbar { backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); background: color-mix(in srgb,Canvas 88%,transparent); box-shadow: inset 0 -1px 0 color-mix(in srgb,CanvasText 5%,transparent); }',
    '.status-pill { background: color-mix(in srgb,Canvas 82%,CanvasText 18%); border-color: color-mix(in srgb,CanvasText 13%,transparent); box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 72%,transparent); font-size: 9px; font-weight: 620; }',
    '.status-pill strong { font-size: 8px; font-weight: 900; letter-spacing: .075em; opacity: .68; }',
    '.status-pill[data-kind="source"], .status-pill[data-kind="archive"] { background: color-mix(in srgb,var(--cbm-accent) 7%,Canvas); border-color: color-mix(in srgb,var(--cbm-accent-2) 23%,transparent); }',
    '.workflow-shell { backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); background: linear-gradient(180deg,color-mix(in srgb,Canvas 87%,CanvasText 13%),color-mix(in srgb,Canvas 94%,CanvasText 6%)); box-shadow: 0 8px 24px color-mix(in srgb,CanvasText 5%,transparent); position: relative; z-index: 1; }',
    '.workflow-shell-top strong { color: color-mix(in srgb,CanvasText 82%,var(--cbm-accent)); font-size: 9px; font-weight: 900; letter-spacing: .09em; }',
    '.workflow-shell-top span { font-size: 9px; opacity: .62; }',
    '.workflow-step { background: linear-gradient(180deg,color-mix(in srgb,Canvas 86%,CanvasText 14%),color-mix(in srgb,Canvas 91%,CanvasText 9%)); border-color: color-mix(in srgb,CanvasText 13%,transparent); box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 72%,transparent),0 4px 12px color-mix(in srgb,CanvasText 4%,transparent); }',
    '.workflow-step::before { background: color-mix(in srgb,CanvasText 18%,transparent); box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 44%,transparent); }',
    '.workflow-step[data-stage-state="active"] { background: radial-gradient(circle at 8% 0%,color-mix(in srgb,var(--cbm-accent-2) 16%,transparent),transparent 42%),linear-gradient(145deg,color-mix(in srgb,var(--cbm-accent) 15%,Canvas),color-mix(in srgb,Canvas 91%,CanvasText 9%)); box-shadow: 0 9px 24px color-mix(in srgb,var(--cbm-accent) 13%,transparent),inset 0 1px 0 color-mix(in srgb,Canvas 74%,transparent),inset 0 0 0 1px color-mix(in srgb,var(--cbm-accent-2) 12%,transparent); }',
    '.workflow-step[data-stage-state="active"] span { color: color-mix(in srgb,CanvasText 88%,var(--cbm-accent)); }',
    '.workflow-step[data-stage-state="complete"] { border-color: color-mix(in srgb,var(--cbm-accent) 28%,transparent); }',
    '.workspace { background: var(--cbm-panel-soft); }',
    '.tabs { backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); background: linear-gradient(180deg,color-mix(in srgb,Canvas 84%,CanvasText 16%),color-mix(in srgb,Canvas 91%,CanvasText 9%)); box-shadow: 8px 0 24px color-mix(in srgb,CanvasText 5%,transparent); position: relative; z-index: 1; }',
    '.tab { font-weight: 730; letter-spacing: -.005em; position: relative; transition: background .14s ease,border-color .14s ease,box-shadow .14s ease,transform .14s ease; }',
    '.tab:hover { background: color-mix(in srgb,CanvasText 7%,transparent); transform: translateX(1px); }',
    '.tab[aria-selected="true"] { background: linear-gradient(90deg,color-mix(in srgb,var(--cbm-accent) 17%,Canvas),color-mix(in srgb,var(--cbm-accent) 5%,Canvas)); border-color: color-mix(in srgb,var(--cbm-accent-2) 28%,transparent); box-shadow: inset 3px 0 0 var(--cbm-accent),0 5px 14px color-mix(in srgb,var(--cbm-accent) 8%,transparent); }',
    '.content { background: radial-gradient(circle at 2% 0%,color-mix(in srgb,var(--cbm-accent) 5%,transparent),transparent 24%),linear-gradient(180deg,color-mix(in srgb,Canvas 95%,CanvasText 5%),Canvas 38%); scrollbar-color: color-mix(in srgb,CanvasText 22%,transparent) transparent; }',
    '.hero { border-color: color-mix(in srgb,var(--cbm-accent-2) 36%,transparent); box-shadow: 0 13px 34px color-mix(in srgb,CanvasText 8%,transparent),inset 0 1px 0 color-mix(in srgb,Canvas 68%,transparent); overflow: hidden; position: relative; }',
    '.hero::after { background: linear-gradient(118deg,transparent 54%,color-mix(in srgb,var(--cbm-accent-2) 10%,transparent)); content: ""; inset: 0; pointer-events: none; position: absolute; }',
    '.hero-copy, .hero-actions { position: relative; z-index: 1; }',
    '.hero-copy strong { font-size: 16px; font-weight: 780; letter-spacing: -.018em; }',
    '.hero-copy span { opacity: .68; }',
    '.control { box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 62%,transparent); font-size: 10px; font-weight: 720; }',
    '.control.primary { box-shadow: 0 8px 20px color-mix(in srgb,var(--cbm-accent) 18%,transparent),inset 0 1px 0 rgba(255,255,255,.18); }',
    '.control.primary:not([disabled]):hover { background: linear-gradient(135deg,#18ad88,#0a8068); box-shadow: 0 11px 24px color-mix(in srgb,var(--cbm-accent) 25%,transparent),inset 0 1px 0 rgba(255,255,255,.2); }',
    '.workflow-card, .mode-card, .setting, .card, .disclosure, .kpi, .run-telemetry-item, .problem { border-color: color-mix(in srgb,CanvasText 11%,transparent); box-shadow: var(--cbm-shadow-sm),inset 0 1px 0 color-mix(in srgb,Canvas 58%,transparent); }',
    '.workflow-card { background: linear-gradient(155deg,color-mix(in srgb,Canvas 91%,CanvasText 9%),color-mix(in srgb,Canvas 96%,CanvasText 4%)); }',
    '.workflow-card h2 { font-size: 14px; font-weight: 780; letter-spacing: -.015em; }',
    '.mode-card { background: linear-gradient(160deg,color-mix(in srgb,Canvas 92%,CanvasText 8%),color-mix(in srgb,Canvas 96%,CanvasText 4%)); }',
    '.mode-card::before { opacity: .7; }',
    '.mode-card strong { font-weight: 780; letter-spacing: -.01em; }',
    '.section-heading h2 { font-weight: 800; letter-spacing: -.018em; }',
    '.section-heading p { opacity: .62; }',
    '.state-badge, .run-outcome, .problem-badge { box-shadow: inset 0 1px 0 color-mix(in srgb,Canvas 55%,transparent); }',
    '.settings-group, .setting { background: linear-gradient(155deg,color-mix(in srgb,Canvas 93%,CanvasText 7%),color-mix(in srgb,Canvas 97%,CanvasText 3%)); }',
    '.setting-control input, .setting-control select, .card input[type="search"], .card input[type="date"], .card input[type="file"], .card textarea { background: color-mix(in srgb,Canvas 96%,CanvasText 4%); border-color: color-mix(in srgb,CanvasText 18%,transparent); box-shadow: inset 0 1px 2px color-mix(in srgb,CanvasText 4%,transparent); transition: border-color .14s ease,box-shadow .14s ease,background .14s ease; }',
    '.setting-control input:focus, .setting-control select:focus, .card input[type="search"]:focus, .card input[type="date"]:focus, .card textarea:focus { border-color: color-mix(in srgb,var(--cbm-accent-2) 58%,transparent); box-shadow: 0 0 0 3px color-mix(in srgb,var(--cbm-accent) 10%,transparent),inset 0 1px 2px color-mix(in srgb,CanvasText 4%,transparent); outline: none; }',
    '.disclosure > summary { transition: background .14s ease,color .14s ease; }',
    '.disclosure > summary:hover { background: color-mix(in srgb,var(--cbm-accent) 6%,transparent); }',
    '.progress-track { box-shadow: inset 0 1px 3px color-mix(in srgb,CanvasText 11%,transparent); }',
    '.progress-fill { box-shadow: 0 0 14px color-mix(in srgb,var(--cbm-accent-2) 24%,transparent); }',
    '.progress-track { height: 14px; }',
    '.run-pipeline { background: linear-gradient(155deg,color-mix(in srgb,Canvas 93%,CanvasText 7%),color-mix(in srgb,Canvas 97%,CanvasText 3%)); border: 1px solid color-mix(in srgb,CanvasText 11%,transparent); border-radius: 13px; box-shadow: var(--cbm-shadow-sm),inset 0 1px 0 color-mix(in srgb,Canvas 58%,transparent); display: grid; gap: 10px; padding: 12px; }',
    '.run-pipeline-heading { align-items: end; display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; }',
    '.run-pipeline-heading strong { font-size: 12px; font-weight: 820; letter-spacing: -.01em; }',
    '.run-pipeline-heading span { font-size: 9px; opacity: .62; }',
    '.run-lane { display: grid; gap: 5px; }',
    '.run-lane-top { align-items: center; display: flex; gap: 8px; justify-content: space-between; }',
    '.run-lane-top strong { font-size: 9px; font-weight: 800; }',
    '.run-lane-top span { font-size: 9px; font-variant-numeric: tabular-nums; opacity: .76; }',
    '.run-lane-track { background: color-mix(in srgb,CanvasText 10%,Canvas); border: 1px solid color-mix(in srgb,CanvasText 8%,transparent); border-radius: 999px; height: 9px; overflow: hidden; }',
    '.run-lane-fill { background: linear-gradient(90deg,var(--cbm-accent),var(--cbm-accent-2)); border-radius: inherit; display: block; height: 100%; min-width: 2px; transition: width .2s ease; }',
    '.run-lane-fill[data-indeterminate="true"] { animation: cbm-lane-pulse 1.2s ease-in-out infinite alternate; }',
    '.run-lane small { font-size: 8px; line-height: 1.35; opacity: .58; }',
    '@keyframes cbm-lane-pulse { from { transform: translateX(-10%); opacity: .58; } to { transform: translateX(235%); opacity: 1; } }',
    '@media (min-width: 1280px) { .tab-panel[data-cbm-tab-panel="run"] { grid-template-columns: minmax(0,1.15fr) minmax(340px,.85fr); align-content: start; } .tab-panel[data-cbm-tab-panel="run"] > .section-heading, .tab-panel[data-cbm-tab-panel="run"] > [data-cbm-section="operational-state"] { grid-column: 1 / -1; } .run-pipeline { grid-column: 1; } .run-telemetry { grid-column: 2; grid-template-columns: repeat(2,minmax(0,1fr)); align-content: start; } }',
    '@media (prefers-reduced-motion: reduce) { .run-lane-fill { animation: none !important; transition: none !important; } }',
    '@media (prefers-reduced-motion: reduce) { .launcher,.launcher-quick,.control,.workflow-step,.tab,.mode-card,.disclosure > summary { transition: none !important; transform: none !important; } }',

    '/* Owner readability floor: final cascade authority for desktop typography. */',
    '.brand-eyebrow { font-size: 10.5px !important; line-height: 1.25; }',
    '.title strong { font-size: 18px; line-height: 1.22; }',
    '.title #cbm-manager-description { font-size: 12.5px; line-height: 1.4; }',
    '.controls .control, .control { font-size: 12px; line-height: 1.35; }',
    '.status-pill { font-size: 11.5px; line-height: 1.35; padding: 6px 10px; }',
    '.status-pill strong { font-size: 10.5px; line-height: 1.25; }',
    '.workflow-shell-top strong, .workflow-shell-top span { font-size: 11.5px; line-height: 1.35; }',
    '.workflow-step span { font-size: 12.5px; line-height: 1.3; }',
    '.workflow-step small { font-size: 12px; line-height: 1.4; }',
    '.tab { font-size: 13.5px; min-height: 42px; }',
    '.hero-copy strong { font-size: 17px; }',
    '.hero-copy span { font-size: 13px; line-height: 1.5; }',
    '.workflow-card h2 { font-size: 15px; }',
    '.run-outcome { font-size: 11.5px; line-height: 1.3; padding: 6px 9px; }',
    '.run-telemetry-item { padding: 11px 12px; }',
    '.run-telemetry-item > span { font-size: 10.5px; line-height: 1.3; }',
    '.run-telemetry-item > strong { font-size: 13px; line-height: 1.35; }',
    '.run-telemetry-item > small { font-size: 11.5px; line-height: 1.45; }',
    '.kpi span { font-size: 11.5px; line-height: 1.3; }',
    '.problem-summary strong { font-size: 13px; line-height: 1.35; }',
    '.problem-summary span { font-size: 11.5px; line-height: 1.45; }',
    '.problem-title { font-size: 13px; line-height: 1.35; }',
    '.problem-badge { font-size: 10.5px; line-height: 1.25; padding: 4px 7px; }',
    '.problem-identity { font-size: 10.5px; line-height: 1.4; }',
    '.problem-meta { font-size: 11.5px !important; line-height: 1.45 !important; }',
    '.setting strong { font-size: 13px; line-height: 1.35; }',
    '.setting span { font-size: 12.5px; line-height: 1.5; }',
    '.settings-toolbar strong { font-size: 13.5px; line-height: 1.35; }',
    '.settings-toolbar span { font-size: 12px; line-height: 1.45; }',
    '.settings-group-header strong { font-size: 13px; line-height: 1.35; }',
    '.settings-group-header span { font-size: 11.5px; line-height: 1.45; }',
    '.setting-control-copy strong { font-size: 12.5px; line-height: 1.35; }',
    '.setting-control-copy span { font-size: 11.5px; line-height: 1.45; }',
    '.setting-multi-option, .setting-value, .setting-unit { font-size: 11.5px; line-height: 1.35; }',
    '.settings-status { font-size: 12px !important; line-height: 1.45 !important; }',
    '.run-pipeline-heading strong { font-size: 13px; line-height: 1.35; }',
    '.run-pipeline-heading span { font-size: 11.5px; line-height: 1.4; }',
    '.run-lane-top strong, .run-lane-top span { font-size: 11.5px; line-height: 1.35; }',
    '.run-lane small { font-size: 10.5px; line-height: 1.45; }',
    '/* U3.5 shell compaction: header, guarantees, progress strip, rail/strip navigation, launcher menu */',
    '.header { flex-wrap: wrap; gap: 6px 8px; min-height: 0; padding: 6px 12px; position: relative; }',
    '.brand { align-items: center; display: flex; flex: 1 1 auto; gap: 8px; min-width: 0; }',
    '.brand-mark { border-radius: 8px; height: 26px; width: 26px; box-shadow: none; }',
    '.brand-mark svg { height: 15px; width: 15px; }',
    '.title { align-items: baseline; display: flex; flex-wrap: wrap; gap: 2px 8px; }',
    '.title strong { font-size: 14px; line-height: 1.25; }',
    '.guarantees .brand-eyebrow { display: block; }',
    '.title #cbm-manager-description { border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); height: 1px; margin: -1px; overflow: hidden; padding: 0; position: absolute; white-space: nowrap; width: 1px; }',
    '.build-marker { border: 1px solid color-mix(in srgb,CanvasText 18%,transparent); border-radius: 999px; display: inline-block; font-size: 10.5px; line-height: 1.3; margin: 0; opacity: .78; padding: 1px 7px; }',
    '.build-marker[hidden] { display: none; }',
    '.controls { flex: 0 0 auto; flex-wrap: wrap; gap: 6px; }',
    '.controls .control { min-height: 28px; padding: 3px 10px; }',
    '.guarantees { flex: 0 0 auto; }',
    '.guarantees > summary { border: 1px solid color-mix(in srgb,CanvasText 18%,transparent); border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 650; line-height: 1.3; list-style: none; padding: 3px 10px; white-space: nowrap; }',
    '.guarantees > summary::-webkit-details-marker { display: none; }',
    '.guarantees > summary:focus-visible { outline: 2px solid var(--cbm-accent); outline-offset: 2px; }',
    '.guarantees[open] > summary { background: color-mix(in srgb,var(--cbm-accent) 12%,Canvas); }',
    '.guarantees > .statusbar { background: Canvas; border: 1px solid var(--cbm-border); border-radius: 10px; box-shadow: 0 8px 24px color-mix(in srgb,CanvasText 18%,transparent); display: flex; flex-direction: column; align-items: stretch; gap: 6px; min-height: 0; padding: 10px 12px; position: absolute; right: 12px; top: calc(100% + 4px); width: min(360px,calc(100% - 24px)); z-index: 5; }',
    '.guarantees-version { font-size: 11px; opacity: .7; }',
    '.workflow-shell { padding: 4px 12px 3px; }',
    '.workflow-steps { gap: 4px; min-height: 36px; }',
    '.workflow-step { align-items: center; border-radius: 8px; display: flex; gap: 6px; min-height: 36px; min-width: 0; overflow: hidden; padding: 3px 8px; }',
    '.workflow-step::before { display: none; }',
    '.workflow-step:hover { transform: none; }',
    '.workflow-steps { list-style: none; margin: 0; padding: 0; }',
    '.workflow-steps > li { display: flex; margin: 0; min-width: 0; }',
    '.workflow-steps > li > .workflow-step { flex: 1 1 auto; }',
    '.workflow-step > .step-name { flex: 1 1 auto; font-size: 12px; font-weight: 700; letter-spacing: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; text-transform: none; white-space: nowrap; }',
    '.workflow-step > .step-state { border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); display: block !important; font-size: 12px; height: 1px; margin: -1px; overflow: hidden; padding: 0; position: absolute; white-space: nowrap; width: 1px; }',
    '.workflow-step > .step-marker { flex: 0 0 auto; font-size: 12px; line-height: 1; }',
    '.workflow-step > .step-marker::before { content: "\\25CB"; }',
    '.workflow-step[data-stage-state="active"] > .step-marker::before { content: "\\25CF"; }',
    '.workflow-step[data-stage-state="complete"] > .step-marker::before { content: "\\2713"; }',
    '.workflow-step[data-stage-state="active"] { box-shadow: none; border-style: solid; border-width: 1px 1px 3px 1px; }',
    '.workflow-step[data-stage-state="pending"] { border-style: dashed; }',
    '.workflow-shell-top { gap: 8px; justify-content: flex-start; margin: 3px 0 0; }',
    '.workflow-shell-top strong { display: none; }',
    '.workflow-shell-top span { font-size: 11.5px; line-height: 1.3; text-align: left; }',
    '.workflow-status-slot { font-size: 12px; line-height: 1.3; margin: 2px 0 0 !important; }',
    '.tab-group { display: none; }',
    '.tab[data-cbm-tab="problems"] { margin-top: 0; }',
    '.manager[data-cbm-panel-layout="rail"] .tab-group { color: color-mix(in srgb,CanvasText 62%,transparent); display: block; font-size: 10.5px; font-weight: 800; letter-spacing: .08em; margin: 8px 4px 2px; text-transform: uppercase; }',
    '.manager[data-cbm-panel-layout="rail"] .tab-group:first-child { margin-top: 0; }',
    '.manager[data-cbm-panel-layout="strip"] .workspace { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); }',
    '.manager[data-cbm-panel-layout="strip"] .tabs { border-bottom: 1px solid var(--cbm-border); border-right: 0; flex-direction: row; flex-wrap: wrap; gap: 2px 3px; overflow: visible; padding: 3px 8px; }',
    '.manager[data-cbm-panel-layout="strip"] .tab-group { background: var(--cbm-border); display: block; flex: 0 0 1px; font-size: 0; height: 18px; margin: 0 4px; overflow: hidden; width: 1px; align-self: center; }',
    '.manager[data-cbm-panel-layout="strip"] .tab-group:first-child { display: none; }',
    '.manager[data-cbm-panel-layout="strip"] .tab { flex: 0 0 auto; gap: 0; min-height: 30px; padding: 4px 8px; white-space: nowrap; }',
    '.manager[data-cbm-panel-layout="strip"] .tab::before { display: none; }',
    '.header .brand { flex: 1 1 0; }',
    '.title { flex: 1 1 0; min-width: 0; }',
    '.build-marker { max-width: 100%; overflow-wrap: anywhere; white-space: normal; }',
    '.header .guarantees, .header .controls { flex: 0 0 auto; }',
    '.workflow-step[data-stage-state="active"] { background: transparent; border-color: var(--cbm-accent); border-width: 0 0 3px 0; box-shadow: none; }',
    '.workflow-step[data-stage-state="active"] > .step-marker { color: var(--cbm-accent); }',
    '.action-groups { display: flex; flex: 1 1 320px; flex-wrap: wrap; gap: 10px 16px; min-width: 0; }',
    '.action-group { flex: 1 1 200px; min-width: 0; }',
    '.action-group > h3 { font-size: 12px; font-weight: 750; letter-spacing: .02em; margin: 0 0 4px; }',
    '.action-group > .projection-note { font-size: 12px; line-height: 1.4; margin: 4px 0 0; }',
    '.resume-run-picker:has(select[hidden]) { display: none; }',
    '.control.primary[disabled], .control.primary[aria-disabled="true"] { background: transparent; border-color: color-mix(in srgb,CanvasText 28%,transparent); box-shadow: none; color: inherit; font-weight: 600; }',
    '.recovery-action { flex: 0 1 260px; min-width: 0; }',
    '.recovery-action > .projection-note { font-size: 12px; line-height: 1.4; margin: 4px 0 0; }',
    '.settings-grid > .setting:only-child { grid-column: 1 / -1; }',
    '.setting-control:has(.setting-multi-select) { grid-template-columns: minmax(0,1fr); }',
    '.setting-control:has(.setting-multi-select) > .setting-control-actions { justify-content: flex-start; }',
    '.setting-multi-select { justify-content: flex-start; max-width: none; width: 100%; }',
    '.setting-value.setting-fixed { background: transparent; border: 0; font-weight: 650; padding: 0; }',
    '.setting-hint { font-size: 11.5px; opacity: .72; white-space: nowrap; }',
    '.settings-resume-warning { color: color-mix(in srgb,CanvasText 86%,#b45309); flex: 1 1 100%; font-size: 12px; line-height: 1.4; margin-top: 4px; }',
    '.settings-resume-warning[hidden] { display: none; }',
    '.selection-toolbar { backdrop-filter: none; background: color-mix(in srgb,Canvas 94%,CanvasText 6%); top: calc(-1 * var(--cbm-content-pad-top, 17px)); }',
    '.selection-toolbar.selection-toolbar-inline { position: static; z-index: auto; }',
    '.mode-slot { display: grid; gap: 4px; align-content: stretch; grid-template-rows: 1fr auto; min-width: 0; }',
    '.mode-slot > .mode-card { min-height: 98px; }',
    // U6 pause state: the lanes row already carries an 8px top margin, so a 4px row gap keeps
    // 12px above the lanes instead of a doubled 22px. The 14px column gap is unchanged.
    '.run-focus { flex-wrap: wrap; container-type: inline-size; row-gap: 4px; }',
    // U6: the lane list is dense run metadata. It used to inherit the 16px body size with
    // line-height: normal, which on wider fonts (DejaVu Sans on hosted Linux) wrapped three
    // value cells and pushed .run-kpis below a 1024x768 viewport. Match the 13px run
    // telemetry value type, which keeps it inside the owner readability floor.
    '.run-lanes { display: grid; flex: 1 1 100%; font-size: 13px; gap: 2px 8px; grid-template-columns: max-content minmax(0,1fr); line-height: 1.4; margin: 8px 0 0; width: 100%; }',
    '.run-lanes > dt, .run-lanes > dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }',
    '@container (min-width: 640px) { .run-lanes { grid-template-columns: max-content minmax(0,1fr) max-content minmax(0,1fr); } .run-lanes > dd[data-cbm-lane="run-id"], .run-lanes > dd[data-cbm-lane="acquisition-pause"] { grid-column: 2 / -1; min-width: 0; overflow-wrap: anywhere; } .run-lanes > dt:has(+ dd[data-cbm-lane="run-id"]), .run-lanes > dt:has(+ dd[data-cbm-lane="acquisition-pause"]) { grid-column: 1; min-width: 0; overflow-wrap: anywhere; } .run-lanes > dd[data-cbm-lane="conversation"] { min-width: 0; overflow-wrap: anywhere; } }',
    '.mode-reason { font-size: 12px; line-height: 1.4; margin: 0; }',
    '.mode-reason[hidden] { display: none; }',
    '.log-filters { align-items: end; display: grid; gap: 6px 10px; grid-template-columns: repeat(auto-fit,minmax(150px,1fr)); }',
    '.log-filter { display: grid; font-size: 12px; font-weight: 700; gap: 2px; min-width: 0; }',
    '.log-filter > input { font: inherit; font-weight: 400; min-width: 0; width: 100%; }',
    '.operational-activity-list > li { align-items: baseline; display: grid; gap: 2px 10px; grid-template-columns: 24ch 8ch 12ch minmax(0,1fr); overflow-wrap: anywhere; }',
    '.manager[data-cbm-panel-layout="strip"] .operational-activity-list > li { display: flex; flex-wrap: wrap; }',
    '.operational-activity-list .log-level { font-weight: 750; overflow-wrap: normal; white-space: nowrap; }',
    '.operational-activity-list > li[data-severity="debug"] { font-weight: 400; }',
    '.operational-activity-list > li[data-severity="debug"] .log-level { color: color-mix(in srgb,CanvasText 78%,Canvas); }',
    '.workflow-status-slot { max-height: 3.9em; overflow-y: auto; }',
    '.status-announcer { border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); height: 1px; margin: -1px; overflow: hidden; padding: 0; position: absolute; white-space: nowrap; width: 1px; }',
    '.pause-state { font-size: 12px; font-weight: 650; }',
    '.pause-state[hidden] { display: none; }',
    '[data-cbm-skip-note] { flex: 1 1 100%; line-height: 1.2; }',
    '[data-cbm-skip-note][hidden] { display: none; }',
    '.preflight-group { border-top: 1px solid var(--cbm-border); padding-top: 8px; }',
    '.preflight-group:first-child { border-top: 0; padding-top: 0; }',
    '.preflight-group > h3 { font-size: 12.5px; font-weight: 750; margin: 0 0 4px; }',
    '.preflight-group > p { font-size: 12.5px; line-height: 1.45; margin: 0 0 4px; }',
    '.preflight-group dl { column-gap: 10px; display: grid; font-size: 12.5px; grid-template-columns: minmax(0,max-content) minmax(0,1fr); line-height: 1.45; margin: 0; row-gap: 2px; }',
    '.preflight-group dt { font-weight: 650; }',
    '.preflight-group dd { margin: 0; overflow-wrap: anywhere; }',
    '.preflight-group details { font-size: 12px; margin: 2px 0 0; }',
    '.preflight-group details > summary { cursor: pointer; font-weight: 650; }',
    '.preflight > .hero-actions { background: color-mix(in srgb, Canvas 94%, CanvasText 6%); border-top: 1px solid var(--cbm-border); bottom: -16px; margin: 0 -16px -16px; padding: 10px 16px; position: sticky; z-index: 1; }',
    '.launcher-menu { background: Canvas; border: 1px solid color-mix(in srgb,CanvasText 22%,transparent); border-radius: 12px; box-shadow: 0 4px 14px color-mix(in srgb,CanvasText 22%,transparent); color: CanvasText; margin: 2px 8px 8px 2px; padding: 6px; }',
    '.launcher-disabled-reason { font: 550 11px/1.35 ui-sans-serif,system-ui,sans-serif; margin: 6px 2px 2px; }',
    '.launcher-disabled-reason[hidden] { display: none; }',
    '.launcher-menu-button { appearance: none; background: Canvas; border: 1px solid color-mix(in srgb,CanvasText 22%,transparent); border-radius: 8px; color: CanvasText; cursor: pointer; font: 700 11px/1 ui-sans-serif,system-ui,sans-serif; margin: 0 8px 4px; min-height: 28px; pointer-events: auto; }',
    '/* G2: Recent run logs are neutral run records, not problems. The border reflects the run outcome. */',
    '.problem[data-kind="run"] { border-left-color: color-mix(in srgb,CanvasText 28%,transparent); }',
    '.problem[data-kind="run"][data-status="complete"] { border-left-color: var(--cbm-accent); }',
    '.problem[data-kind="run"][data-status="partial"] { border-left-color: color-mix(in srgb,#ffb020 82%,transparent); }',
    '.problem[data-kind="run"][data-status="stopped"] { border-left-color: color-mix(in srgb,CanvasText 45%,transparent); border-left-style: dashed; }',
    '.problem[data-kind="run"][data-status="failed"] { border-left-color: color-mix(in srgb,#ff7a70 78%,transparent); }',
    '.problem[data-kind="run"] .problem-title { white-space: normal; }',
    '[data-cbm-log-retention-last] { font-size: 12px; line-height: 1.45; margin: 4px 0 8px; opacity: .8; }',
    '[data-cbm-log-retention-last][data-tone="warn"] { color: color-mix(in srgb,CanvasText 86%,#b45309); opacity: 1; }',
    '[data-cbm-log-retention-last][hidden] { display: none; }',
    '/* P2-6: reconnect / forget controls for a remembered archive folder. Hidden until the entrypoint reports a remembered folder. */',
    '.control.subtle-action { background: transparent; border-color: transparent; box-shadow: none; text-decoration: underline; text-underline-offset: 2px; }',
    '.control.subtle-action:not([disabled]):hover { background: color-mix(in srgb,CanvasText 6%,transparent); transform: none; }',
    '.setting .hint { font-size: 12px; line-height: 1.45; margin: 6px 0 0; opacity: .72; }',
    '.hint[hidden], .control[data-cbm-action="reconnect-archive"][hidden], .control[data-cbm-action="forget-archive-folder"][hidden] { display: none; }',
    '</style>',
    '<div class="launcher-cluster">',
    '<div class="launcher-menu" id="cbm-launcher-menu" role="menu" hidden aria-label="Backup actions">',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-menu="open-manager">Open Backup Manager</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-mode="full-export" disabled aria-disabled="true" aria-describedby="cbm-launcher-disabled-reason">Full Export</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-mode="incremental-sync" disabled aria-disabled="true" aria-describedby="cbm-launcher-disabled-reason">Incremental Sync</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-mode="current-thread" data-cbm-quick="current-thread" disabled aria-disabled="true" aria-describedby="cbm-launcher-disabled-reason">Current Thread</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-mode="recovery" data-cbm-show-when="recovery" hidden>Recovery</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-action="resume-run" data-cbm-show-when="resume" hidden>Resume</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-quick="archive">Archive</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-action="verify-archive">Verify Archive</button>',
    '<button class="launcher-quick" type="button" role="menuitem" data-cbm-menu="problems">Problems</button>',
    '<p class="launcher-disabled-reason" id="cbm-launcher-disabled-reason">Attach an archive before Full Export, Incremental Sync, or Current Thread.</p>',
    '</div>',
    '<button class="launcher-menu-button" type="button" aria-label="Open backup menu" aria-haspopup="menu" aria-controls="cbm-launcher-menu" aria-expanded="false">Menu</button>',
    '<button class="launcher" type="button" aria-label="Open ChatGPT Backup Manager" aria-expanded="false">',
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
    '<path fill="currentColor" d="M5 3h11a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 4h10V5H6v2Zm0 4h10V9H6v2Zm0 4h7v-2H6v2Zm0 4h10v-2H6v2Z"/>',
    '</svg>',
    '<span class="launcher-label">Backup</span>',
    '</button>',
    '</div>',
    '<section class="manager" data-cbm-panel-layout="strip" role="dialog" aria-modal="false" aria-labelledby="cbm-manager-title" aria-describedby="cbm-manager-description" hidden>',
    '<header class="header">',
    '<div class="brand">',
    '<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm1.2 4.2v7.6h2.2v-2.3h2.2c2.2 0 3.7-1 3.7-2.8 0-1.7-1.4-2.5-3.4-2.5H7.2Zm2.2 1.7h2.2c.9 0 1.5.3 1.5 1 0 .7-.6 1-1.6 1H9.4v-2Z"/></svg></span>',
    '<div class="title">',
    '<strong id="cbm-manager-title">ChatGPT Backup Manager</strong>',
    '<span class="build-marker" data-cbm-build-marker hidden></span>',
    '<span id="cbm-manager-description">Signed-in live backup · canonical archive · verified outcomes</span>',
    '</div>',
    '</div>',
    '<details class="guarantees" data-cbm-guarantees>',
    '<summary>Guarantees</summary>',
    '<div class="statusbar" aria-label="Backup manager guarantees">',
    '<span class="brand-eyebrow">Local-first · verified archive</span>',
    '<span class="status-pill" data-kind="source"><strong>Source</strong><span>Signed-in ChatGPT primary</span></span>',
    '<span class="status-pill" data-kind="archive"><strong>Archive</strong><span>Local canonical authority</span></span>',
    '<span class="status-pill" data-kind="safety"><strong>Safety</strong><span>Manual run · paced · no bypass</span></span>',
    '<span class="guarantees-version">Interface version <span data-cbm-entrypoint-version></span></span>',
    '</div>',
    '</details>',
    '<div class="controls">',
    '<button class="control minimize" type="button" title="Minimize to the launcher">Minimize</button>',
    '<button class="control focus" type="button" aria-pressed="false" title="Expand over the full viewport">Full screen</button>',
    '<button class="control close" type="button">Close</button>',
    '</div>',
    '</header>',
    '<main class="body">',
    '<section class="workflow-shell" aria-label="Backup workflow">',
    '<ol class="workflow-steps" aria-label="Backup workflow progress">',
    '<li><button class="workflow-step" type="button" data-cbm-stage="destination"><span class="step-marker" aria-hidden="true"></span><span class="step-name">1 Destination</span><small class="step-state">, next</small></button></li>',
    '<li><button class="workflow-step" type="button" data-cbm-stage="scan"><span class="step-marker" aria-hidden="true"></span><span class="step-name">2 Scan</span><small class="step-state">, next</small></button></li>',
    '<li><button class="workflow-step" type="button" data-cbm-stage="select"><span class="step-marker" aria-hidden="true"></span><span class="step-name">3 Select</span><small class="step-state">, next</small></button></li>',
    '<li><button class="workflow-step" type="button" data-cbm-stage="run"><span class="step-marker" aria-hidden="true"></span><span class="step-name">4 Run</span><small class="step-state">, next</small></button></li>',
    '<li><button class="workflow-step" type="button" data-cbm-stage="review"><span class="step-marker" aria-hidden="true"></span><span class="step-name">5 Review</span><small class="step-state">, next</small></button></li>',
    '</ol>',
    '<div class="workflow-shell-top"><strong>Backup workflow</strong><span data-cbm-stage-description>Choose or reconnect the canonical local archive.</span></div>',
    '<p class="projection-note workflow-status-slot" aria-live="off" data-cbm-workflow-status>Canonical workflow engine is not attached.</p>',
    '<p class="status-announcer" role="status" aria-live="polite" aria-atomic="true" data-cbm-status-announcer></p>',
    '</section>',
    '<section class="active-operation-bar" role="region" aria-label="Active operation" data-cbm-active-operation-bar><strong data-cbm-active-operation-heading>Operation in progress</strong><div class="hero-actions"><button class="control" type="button" data-cbm-action="pause-acquisition" aria-pressed="false" aria-disabled="true" disabled>Pause acquisition</button><button class="control" type="button" data-cbm-action="skip-current" aria-disabled="true" disabled>Skip next conversation</button><button class="control" type="button" data-cbm-action="stop-run" aria-disabled="true" disabled>Stop active run</button></div><span class="pause-state" data-cbm-skip-note hidden>Skip applies to backup runs, not to this scan.</span><span class="pause-state" id="cbm-lease-wait-reason" data-cbm-lease-wait-reason hidden>Pause and Skip become available when the backup starts. Stop can still cancel it now.</span><span class="pause-state" data-cbm-pause-state hidden>Acquisition paused. Local processing of in-flight work continues.</span></section>',
    '<div class="workspace">',
    '<nav class="tabs" role="tablist" aria-orientation="horizontal" aria-label="Backup Manager sections">',
    '<span class="tab-group" aria-hidden="true">Back up</span>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-overview" aria-controls="cbm-panel-overview" data-cbm-tab="overview" aria-selected="true">Dashboard</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-selection" aria-controls="cbm-panel-selection" data-cbm-tab="selection" aria-selected="false">Scan &amp; Select</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-run" aria-controls="cbm-panel-run" data-cbm-tab="run" aria-selected="false">Run</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-review" aria-controls="cbm-panel-review" data-cbm-tab="review" aria-selected="false">Results</button>',
    '<span class="tab-group" aria-hidden="true">Archive</span>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-archive" aria-controls="cbm-panel-archive" data-cbm-tab="archive" aria-selected="false">Archive &amp; Verify</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-problems" aria-controls="cbm-panel-problems" data-cbm-tab="problems" aria-selected="false">Problems</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-settings" aria-controls="cbm-panel-settings" data-cbm-tab="settings" aria-selected="false">Settings</button>',
    '<button class="tab" type="button" role="tab" id="cbm-tab-activity" aria-controls="cbm-panel-activity" data-cbm-tab="activity" aria-selected="false">Logs</button>',
    '</nav>',
    '<section class="content">',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-overview" aria-labelledby="cbm-tab-overview" data-cbm-tab-panel="overview">',
    '<div class="hero">',
    '<div class="hero-copy"><strong data-cbm-hero-title>Back up ChatGPT with a local canonical archive</strong><span id="cbm-hero-text" data-cbm-hero-text>Choose a destination, scan the signed-in account, select scope, run, then review terminal accounting and archive health.</span></div>',
    '<div class="hero-actions"><button class="control" type="button" data-cbm-action="reconnect-archive" aria-describedby="cbm-hero-text" hidden>Reconnect archive</button><button class="control primary" type="button" data-cbm-action="attach-archive">Choose archive</button><button class="control" type="button" data-cbm-action="scan-live">Scan ChatGPT</button></div>',
    '</div>',
    '<div class="overview-grid">',
    '<section class="workflow-card"><h2>Destination</h2><p>File System Access archive used as canonical local authority.</p><div class="workflow-card-footer"><span class="state-badge" data-cbm-destination-state>Not attached</span><button class="control" type="button" data-cbm-action="attach-archive">Attach</button></div></section>',
    '<section class="workflow-card"><h2>Signed-in scan</h2><p>Refresh conversations, Projects, sources, and attachment inventory from the current ChatGPT session.</p><div class="workflow-card-footer"><span class="state-badge" data-cbm-scan-state>Not scanned</span><button class="control" type="button" data-cbm-action="scan-live">Scan</button></div></section>',
    '</div>',
    '<div class="section-heading"><div><h2>Backup modes</h2><p>Live signed-in acquisition is primary. Import is an advanced fallback.</p></div></div>',
    '<div class="mode-cards" aria-label="Available workflow modes">',
    '<div class="mode-slot"><button class="mode-card" type="button" data-cbm-mode="full-export" aria-describedby="cbm-mode-reason-full-export" aria-disabled="true" disabled><strong>Full Export</strong><span>Acquire the selected live inventory and reconcile every chosen object into the canonical archive.</span></button><p class="projection-note mode-reason" id="cbm-mode-reason-full-export" data-cbm-mode-reason="full-export">Attach a local archive before starting a backup.</p></div>',
    '<div class="mode-slot"><button class="mode-card" type="button" data-cbm-mode="incremental-sync" aria-describedby="cbm-mode-reason-incremental-sync" aria-disabled="true" disabled><strong>Incremental Sync</strong><span>Reconcile changed and selected content while preserving revision semantics and verification.</span></button><p class="projection-note mode-reason" id="cbm-mode-reason-incremental-sync" data-cbm-mode-reason="incremental-sync">Attach a local archive before starting a backup.</p></div>',
    '<div class="mode-slot"><button class="mode-card" type="button" data-cbm-mode="current-thread" aria-describedby="cbm-mode-reason-current-thread" aria-disabled="true" disabled><strong>Current Thread</strong><span>Back up the conversation currently open at /c/&lt;conversation-id&gt;.</span></button><p class="projection-note mode-reason" id="cbm-mode-reason-current-thread" data-cbm-mode-reason="current-thread">Attach a local archive before starting a backup.</p></div>',
    '<div class="mode-slot"><button class="mode-card" type="button" data-cbm-mode="recovery" aria-describedby="cbm-mode-reason-recovery" aria-disabled="true" disabled><strong>Recovery</strong><span>Resume or repair only when the canonical engine reports a recoverable interrupted or problem state.</span></button><p class="projection-note mode-reason" id="cbm-mode-reason-recovery" data-cbm-mode-reason="recovery">Recovery needs an attached archive.</p></div>',
    '</div>',
    '<section class="card" data-cbm-section="dashboard" aria-label="Dashboard"><h2>Dashboard</h2><p data-cbm-dashboard-body>No archive is attached. Attach a destination to see archive identity, counts, verification, and resumable state.</p></section>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-selection" aria-labelledby="cbm-tab-selection" data-cbm-tab-panel="selection" hidden>',
    '<div class="section-heading"><div><h2>Select backup content</h2><p>Search, filter, group, and inspect exactly what will enter the run.</p></div><div class="hero-actions"><button class="control" type="button" data-cbm-action="scan-live">Scan ChatGPT</button></div></div>',
    '<section class="card" data-cbm-section="selection-import" aria-label="Selection and import"><h2>Selection</h2><p>No canonical inventory projection is attached.</p></section>',
    '<div class="selection-footer" role="group" aria-label="Run selected content" data-cbm-selection-footer><strong class="selection-footer-count" data-cbm-selection-footer-count>0 conversations selected</strong><div class="selection-footer-action"><button class="control primary" type="button" data-cbm-action="run-selected-sync" aria-disabled="true" aria-describedby="cbm-run-selected-reason" disabled>Run selected</button><small class="run-selected-reason" id="cbm-run-selected-reason" data-cbm-run-selected-reason role="status">Attach or create a local archive before running a backup.</small></div></div>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-run" aria-labelledby="cbm-tab-run" data-cbm-tab-panel="run" hidden>',
    '<div class="section-heading"><div><h2>Live operation</h2><p>Acquisition, processing, retries, verification, and commit state.</p></div><div class="hero-actions"><button class="control primary" type="button" data-cbm-action="resume-run" aria-disabled="true" disabled>Resume interrupted run</button></div></div>',
    '<label class="resume-run-picker"><span>Interrupted lineage</span><select data-cbm-resume-run-select aria-label="Interrupted run" disabled hidden></select></label>',
    '<p class="projection-note" data-cbm-resume-state>No resumable interrupted run is currently detected.</p>',
    '<section class="card" data-cbm-section="operational-state" aria-label="Operational state" aria-live="off" aria-atomic="false"><h2>Operational state</h2><p>No canonical runtime projection is attached.</p></section>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-review" aria-labelledby="cbm-tab-review" data-cbm-tab-panel="review" hidden>',
    '<div class="section-heading"><div><h2>Results</h2><p>Terminal accounting and explicit next actions.</p></div></div>',
    '<section class="card" data-cbm-section="review" aria-label="Backup review" aria-live="polite"><p>No completed run yet. Results appear here after a backup run. Earlier run logs are under Logs &rsaquo; Recent run logs.</p></section>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-archive" aria-labelledby="cbm-tab-archive" data-cbm-tab-panel="archive" hidden>',
    '<div class="section-heading"><div><h2>Archive & Verify</h2><p>Canonical index, revisions, reader, semantics, reports, and verification.</p></div><div class="action-groups">' +
    '<section class="action-group" role="group" aria-labelledby="cbm-ag-verify" data-cbm-action-group="verify"><h3 id="cbm-ag-verify">Verify</h3><div class="hero-actions"><button class="control primary" type="button" data-cbm-action="verify-archive" aria-describedby="cbm-verify-reason" aria-disabled="true" disabled>Verify archive integrity</button></div><p class="projection-note" id="cbm-verify-reason" data-cbm-group-reason="verify" hidden></p></section>' +
    '<section class="action-group" role="group" aria-labelledby="cbm-ag-outputs" data-cbm-action-group="outputs"><h3 id="cbm-ag-outputs">Outputs</h3><div class="hero-actions"><button class="control" type="button" data-cbm-action="refresh-outputs" aria-describedby="cbm-outputs-reason" aria-disabled="true" disabled>Refresh outputs</button></div><p class="projection-note" id="cbm-outputs-reason" data-cbm-group-reason="outputs" hidden></p><p class="projection-note">Rebuild reading copies locally from each accepted Raw. No ChatGPT request, no new revision.</p></section>' +
    '<section class="action-group" role="group" aria-labelledby="cbm-ag-derived" data-cbm-action-group="derived"><h3 id="cbm-ag-derived">Optional derived copies</h3><div class="hero-actions"><button class="control" type="button" data-cbm-action="generate-derived" aria-describedby="cbm-derived-reason" aria-disabled="true" disabled>Generate & verify derived outputs</button><button class="control" type="button" data-cbm-action="regenerate-reader" aria-describedby="cbm-derived-reason" aria-disabled="true" disabled>Regenerate Offline Reader</button></div><p class="projection-note" id="cbm-derived-reason" data-cbm-group-reason="derived" hidden></p><p class="projection-note">Offline Reader and Redacted Share Copy are derived and never change archived content. Share Copy redaction is pattern-based and can miss private details; review it before sharing.</p></section>' +
    '</div></div>',
    '<section class="card" data-cbm-section="archive-verification" aria-label="Archive integrity verification" aria-live="polite"><h2>Archive integrity verification</h2><div data-cbm-archive-verification-body><p class="projection-note">Not run in this session. Verify archive integrity re-hashes canonical files against the Archive Index without contacting ChatGPT.</p></div></section>',
    '<section class="card" data-cbm-section="archive-visibility" aria-label="Archive visibility"><h2>Archive visibility</h2><p>No canonical Archive Index projection is attached.</p></section>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-problems" aria-labelledby="cbm-tab-problems" data-cbm-tab-panel="problems" hidden>',
    '<div class="section-heading"><div><h2>Problems</h2><p>Failures, unavailable objects, collisions, retries, and integrity warnings.</p></div><div class="recovery-action"><button class="control" type="button" data-cbm-action="run-recovery" aria-disabled="true" aria-describedby="cbm-recovery-reason" disabled>Recovery</button><p class="projection-note" id="cbm-recovery-reason">Recovery is available when the archive reports a recoverable state.</p></div></div>',
    '<section class="card" data-cbm-section="problems" aria-label="Problems" aria-live="polite"><p data-cbm-problems-empty>No unresolved problems. Problems from earlier runs stay listed here until they are resolved.</p></section>' +
    '<section class="card" data-cbm-section="diagnostics" aria-label="Diagnostics"><h2>Diagnostics</h2><p>A sanitized support file. It excludes conversation content and high-risk identifiers. It is not the full forensic log. Review it before sharing.</p><div class="hero-actions"><button class="control" type="button" data-cbm-action="export-troubleshooting">Export troubleshooting bundle</button></div><span class="projection-note" data-cbm-troubleshooting-status role="status" aria-live="polite"></span></section>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-settings" aria-labelledby="cbm-tab-settings" data-cbm-tab-panel="settings" hidden>',
    '<div class="section-heading"><div><h2>Settings</h2><p>Persistent runtime pacing and interface preferences, with canonical archive invariants kept explicit.</p></div></div>',
    '<div class="settings-grid">',
    '<section class="setting"><strong>Archive destination</strong><span id="cbm-settings-archive-state" data-cbm-settings-archive-state>No local archive attached.</span><div class="hero-actions"><button class="control" type="button" data-cbm-action="reconnect-archive" aria-describedby="cbm-settings-archive-state" hidden>Reconnect archive</button><button class="control" type="button" data-cbm-action="attach-archive">Choose folder</button><button class="control" type="button" data-cbm-action="refresh-archive">Refresh health</button><button class="control subtle-action" type="button" data-cbm-action="forget-archive-folder" aria-describedby="cbm-forget-hint" hidden>Forget this folder</button></div><p class="hint" id="cbm-forget-hint" data-cbm-forget-hint hidden>Removes the remembered folder from this browser only. Archive files are not touched.</p></section>',
    '</div>',
    '<section class="card" data-cbm-section="settings-controls" aria-label="Persistent settings"><p>Loading persistent settings…</p></section>',
    '<details class="disclosure" data-cbm-about-guarantees><summary>About these guarantees</summary><div class="disclosure-body"><div class="settings-grid">',
    '<section class="setting"><strong>Source policy</strong><span>Signed-in ChatGPT remains primary. Official export import is intentionally isolated under Advanced source / recovery.</span></section>',
    '<section class="setting"><strong>Canonical integrity</strong><span>Comparison, staged promotion, SHA-256 integrity, SQLite indexing, collision resolution, revisions, and independent verification remain engine-owned invariants.</span></section>',
    '<section class="setting"><strong>Qualified interface</strong><span>Shadow DOM isolation, sidebar preservation, keyboard focus, responsive reflow, contrast, and reduced-motion support remain part of the browser gate.</span></section>',
    '<section class="setting"><strong>Forensic retention</strong><span>Run logs follow the Run log retention setting under Activity &amp; diagnostics. Logs show at least the seven most recent indexed runs, and failed or problem-bearing evidence stays local until the owner removes it.</span></section>',
    '</div></div></details>',
    '</section>',
    '<section class="tab-panel" role="tabpanel" id="cbm-panel-activity" aria-labelledby="cbm-tab-activity" data-cbm-tab-panel="activity" hidden>',
    '<div class="section-heading"><div><h2>Logs</h2><p>Detailed activity is stored in the selected archive\'s activity log. The run journal keeps canonical run events and high-severity failures.</p></div><div class="hero-actions"><button class="control" type="button" data-cbm-action="pause-log" aria-describedby="cbm-log-toolbar-status">Pause log</button><button class="control" type="button" data-cbm-action="copy-activity-log" aria-describedby="cbm-log-toolbar-status">Copy log</button><button class="control" type="button" data-cbm-action="export-activity-log" aria-describedby="cbm-log-toolbar-status">Export NDJSON</button></div><p class="projection-note" id="cbm-log-toolbar-status" data-cbm-log-toolbar-status aria-live="off" hidden></p></div>',
    '<div class="selection-toolbar log-filters"><label class="log-filter"><span>Search</span><input data-cbm-log-search placeholder="Search log"></label><label class="log-filter"><span>Conversation ID</span><input data-cbm-log-conversation placeholder="Conversation id"></label><label class="log-filter"><span>Project</span><input data-cbm-log-project placeholder="Project"></label><label class="log-filter"><span>Lane or category</span><input data-cbm-log-lane placeholder="Lane or category"></label></div>',
    '<section class="card" data-cbm-section="session-activity" aria-label="Current operational activity" aria-live="off" aria-atomic="false"><h2>Current operational activity</h2><p>No operational events have been observed yet.</p></section>',
    '<section class="card" data-cbm-section="live-log" aria-label="Run forensic log" aria-live="off" aria-atomic="false"><h2>Run forensic log</h2><p>No durable run stream is currently projected.</p></section>',
    '<section class="card" data-cbm-section="recent-runs" aria-label="Recent forensic runs"><h2>Recent run logs</h2><p>Attach an archive to inspect at least the seven most recent indexed run logs.</p></section>',
    '</section>',
    '</section>',
    '</div>',
    '<section class="preflight" data-cbm-preflight hidden role="dialog" aria-modal="true" aria-labelledby="cbm-preflight-title"><h2 id="cbm-preflight-title" data-cbm-preflight-title>Review</h2><div data-cbm-preflight-body></div><div class="hero-actions"><button class="control primary" type="button" data-cbm-preflight-confirm>Continue</button><button class="control" type="button" data-cbm-preflight-cancel>Cancel</button></div></section>',
    '</main>',
    '</section>',
  ].join("");
}

function diagnosticsDebugEnabled(
  windowValue: Window,
): boolean {
  try {
    return new URL(
      windowValue.location.href,
    ).searchParams.get("cbm-debug") ===
      "diagnostics";
  } catch {
    return false;
  }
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
  options: OperationalManagerOptions = {},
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
  host.dataset.cbmHostSurface = "viewport-portal";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = managerMarkup();

  const queriedMenuButton =
    shadow.querySelector<HTMLButtonElement>(".launcher-menu-button");
  const queriedLauncher =
    shadow.querySelector<HTMLButtonElement>(".launcher");
  const queriedCluster =
    shadow.querySelector<HTMLElement>(".launcher-cluster");
  const queriedMenu =
    shadow.querySelector<HTMLElement>(".launcher-menu");
  const queriedPanel =
    shadow.querySelector<HTMLElement>(".manager");
  const queriedCloseButton =
    shadow.querySelector<HTMLButtonElement>(".close");
  const queriedMinimizeButton =
    shadow.querySelector<HTMLButtonElement>(".minimize");
  const queriedFocusButton =
    shadow.querySelector<HTMLButtonElement>(".focus");
  const queriedQuickCurrentThread =
    shadow.querySelector<HTMLButtonElement>('[data-cbm-quick="current-thread"]');
  const queriedArchiveLauncher =
    shadow.querySelector<HTMLButtonElement>('[data-cbm-quick="archive"]');
  const queriedStageDescription =
    shadow.querySelector<HTMLElement>("[data-cbm-stage-description]");
  if (
    queriedMenuButton === null ||
    queriedLauncher === null ||
    queriedCluster === null ||
    queriedMenu === null ||
    queriedPanel === null ||
    queriedCloseButton === null ||
    queriedMinimizeButton === null ||
    queriedFocusButton === null ||
    queriedQuickCurrentThread === null ||
    queriedArchiveLauncher === null ||
    queriedStageDescription === null
  ) {
    throw new Error("T042 operational manager template is incomplete");
  }
  const menuButton = queriedMenuButton;
  const launcher = queriedLauncher;
  const cluster = queriedCluster;
  const menu = queriedMenu;
  const panel = queriedPanel;
  const closeButton = queriedCloseButton;
  const minimizeButton = queriedMinimizeButton;
  const focusButton = queriedFocusButton;
  const stageDescription = queriedStageDescription;
  const tabList = shadow.querySelector<HTMLElement>('[role="tablist"]');
  const tabButtons = Array.from(
    shadow.querySelectorAll<HTMLButtonElement>("button[data-cbm-tab]"),
  );
  const tabPanels = Array.from(
    shadow.querySelectorAll<HTMLElement>("[data-cbm-tab-panel]"),
  );
  const stageButtons = Array.from(
    shadow.querySelectorAll<HTMLButtonElement>("button[data-cbm-stage]"),
  );
  const copyActivityButtons = Array.from(
    shadow.querySelectorAll<HTMLButtonElement>(
      'button[data-cbm-action="copy-activity-log"]',
    ),
  );
  const exportActivityButtons = Array.from(
    shadow.querySelectorAll<HTMLButtonElement>(
      'button[data-cbm-action="export-activity-log"]',
    ),
  );

  let frozenActivityLog:
    | ReturnType<typeof operationalActivitySnapshot>
    | null = null;
  const renderActivity = (): void => {
    const section =
      shadow.querySelector<HTMLElement>(
        '[data-cbm-section="session-activity"]',
      );
    if (section === null) {
      return;
    }
    const doc =
      documentValue;
    const heading =
      doc.createElement("h2");
    heading.textContent =
      "Current operational activity";
    const stats =
      operationalActivityStats();
    const summary =
      doc.createElement("div");
    const summaryLine =
      doc.createElement("p");
    summaryLine.className =
      "projection-note";
    const detailsDisclosure =
      doc.createElement("details");
    detailsDisclosure.className =
      "disclosure";
    const detailsSummary =
      doc.createElement("summary");
    detailsSummary.textContent =
      "Log details";
    const detailsBody =
      doc.createElement("div");
    detailsBody.className =
      "disclosure-body";
    const detailsText =
      doc.createElement("p");
    detailsText.className =
      "projection-note";
    detailsBody.append(detailsText);
    detailsDisclosure.append(
      detailsSummary,
      detailsBody,
    );
    summary.append(
      summaryLine,
      detailsDisclosure,
    );
    const localPath =
      host.dataset
        .cbmActivityLogPath ??
      "not attached";
    summaryLine.textContent =
      `${String(stats.eventCount)} retained event(s) · persistence failures ${String(stats.persistenceFailures + stats.archivePersistenceFailures)} · local activity sink ${stats.archiveSinkAttached ? "attached" : "not attached"}`;
    detailsText.textContent =
      `${String(stats.eventCount)} retained event(s) · view newest ${String(OPERATIONAL_ACTIVITY_RETENTION_CONTRACT.uiEventLimit)} · Copy/Export newest ${String(OPERATIONAL_ACTIVITY_RETENTION_CONTRACT.exportEventLimit)} retained · memory cap ${String(OPERATIONAL_ACTIVITY_RETENTION_CONTRACT.memoryEventLimit)} · archive policy ${OPERATIONAL_ACTIVITY_RETENTION_CONTRACT.archivePolicy} · run-log durable through ${String(stats.durableThroughActivitySequence)} · local archive activity durable through ${String(stats.archiveDurableThroughActivitySequence)} · persistence failures ${String(stats.persistenceFailures + stats.archivePersistenceFailures)} · forensic logger ${stats.forensicLoggerAttached ? "attached" : "not attached"} · local activity sink ${stats.archiveSinkAttached ? "attached" : "not attached"} · local path ${localPath}.`;
    const configuredFilters =
      (() => {
        const serialized =
          host.dataset
            .cbmLiveLogFilters;
        if (
          serialized === undefined
        ) {
          return null;
        }
        try {
          const parsed =
            JSON.parse(serialized) as unknown;
          // Round 7b: the live-log filter vocabulary (Settings) is not the
          // event-category vocabulary. When every option is selected (the
          // default) no category filter is active; otherwise events match
          // through liveLogFilterKeys().
          if (
            !Array.isArray(parsed) ||
            !parsed.every(
              (value) =>
                typeof value === "string",
            )
          ) {
            return null;
          }
          const selected = new Set(
            parsed as string[],
          );
          return LIVE_LOG_FILTER_VOCABULARY.every(
            (option) => selected.has(option),
          )
            ? null
            : selected;
        } catch {
          return null;
        }
      })();
    const logSearch = (
      shadow.querySelector<HTMLInputElement>(
        "[data-cbm-log-search]",
      )?.value ?? ""
    )
      .trim()
      .toLocaleLowerCase();
    const conversationFilter = (
      shadow.querySelector<HTMLInputElement>(
        "[data-cbm-log-conversation]",
      )?.value ?? host.dataset.cbmLogConversation ?? ""
    )
      .trim()
      .toLocaleLowerCase();
    const projectFilter = (
      shadow.querySelector<HTMLInputElement>(
        "[data-cbm-log-project]",
      )?.value ?? ""
    )
      .trim()
      .toLocaleLowerCase();
    const laneFilter = (
      shadow.querySelector<HTMLInputElement>(
        "[data-cbm-log-lane]",
      )?.value ?? ""
    )
      .trim()
      .toLocaleLowerCase();
    const logPaused =
      host.dataset.cbmLogPaused === "true";
    // Round 7: a search/filter scans the whole retained in-memory journal
    // (not only the newest view window, which high-volume filesystem debug
    // events can flush within seconds) and then shows the newest matches.
    const anyTextFilter =
      logSearch.length > 0 ||
      conversationFilter.length > 0 ||
      projectFilter.length > 0 ||
      laneFilter.length > 0 ||
      configuredFilters !== null;
    const liveEvents = (anyTextFilter
      ? operationalActivitySnapshot()
      : operationalActivitySnapshot(
          OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
        )
    ).filter((event) => {
          if (
            configuredFilters !== null &&
            !liveLogFilterKeys(event).some(
              (key) =>
                configuredFilters.has(key),
            )
          ) {
            return false;
          }
          const haystack = [
            event.category,
            event.eventType,
            event.message ?? "",
            JSON.stringify(event.data ?? {}),
          ]
            .join(" ")
            .toLocaleLowerCase();
          if (
            logSearch.length > 0 &&
            !haystack.includes(logSearch)
          ) {
            return false;
          }
          if (
            conversationFilter.length > 0 &&
            !haystack.includes(conversationFilter)
          ) {
            return false;
          }
          if (
            projectFilter.length > 0 &&
            !haystack.includes(projectFilter)
          ) {
            return false;
          }
          if (
            laneFilter.length > 0 &&
            !haystack.includes(laneFilter) &&
            !event.category
              .toLocaleLowerCase()
              .includes(laneFilter)
          ) {
            return false;
          }
          return true;
        }).slice(-OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT);
    if (logPaused) {
      frozenActivityLog ??= liveEvents;
    } else {
      frozenActivityLog = null;
    }
    const events = frozenActivityLog ?? liveEvents;
    // Round 4: explain why the list can be shorter than the retained count
    // (newest-N view window, active filters, or a paused/frozen view).
    const viewWindowCount =
      Math.min(
        stats.eventCount,
        OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
      );
    const activeFilters: string[] = [];
    if (configuredFilters !== null) {
      activeFilters.push("category");
    }
    if (logSearch.length > 0) {
      activeFilters.push("search");
    }
    if (conversationFilter.length > 0) {
      activeFilters.push("conversation");
    }
    if (projectFilter.length > 0) {
      activeFilters.push("project");
    }
    if (laneFilter.length > 0) {
      activeFilters.push("lane");
    }
    const shown =
      doc.createElement("p");
    shown.className =
      "projection-note";
    shown.dataset.cbmActivityShown =
      String(events.length);
    shown.textContent =
      (anyTextFilter
        ? `Showing ${String(events.length)} matching event(s) in the newest-${String(OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT)} matches view, searched across all ${String(stats.eventCount)} retained event(s)`
        : `Showing ${String(events.length)} of ${String(viewWindowCount)} event(s) in the newest-${String(OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT)} view`) +
      (activeFilters.length > 0
        ? ` · filters active: ${activeFilters.join(", ")} (clear them to see all)`
        : "") +
      (frozenActivityLog !== null
        ? " · view paused (resume to refresh)"
        : "") +
      ".";
    summary.after(shown);
    const verbose =
      host.dataset.cbmLogVerbosity ===
      "verbose";
    if (events.length === 0) {
      const empty =
        doc.createElement("p");
      empty.textContent =
        stats.eventCount > 0
          ? "No retained events match the current filters."
          : "No operational events have been observed yet.";
      section.replaceChildren(
        heading,
        summary,
        shown,
        empty,
      );
      return;
    }
    const list =
      doc.createElement("ol");
    list.className =
      "operational-activity-list";
    for (const event of events) {
      const item =
        doc.createElement("li");
      const detail = activityEventDetail(
        event.severity,
        event.message,
        verbose,
        event.data,
      );
      item.dataset.severity =
        event.severity;
      const time =
        doc.createElement("span");
      time.className = "log-time";
      time.textContent =
        event.occurredAt;
      const level =
        doc.createElement("span");
      level.className = "log-level";
      level.textContent =
        event.severity.toUpperCase();
      const category =
        doc.createElement("span");
      category.className = "log-category";
      category.textContent =
        event.category;
      const eventName =
        doc.createElement("span");
      eventName.className = "log-event";
      eventName.textContent =
        `${event.eventType}${detail}`;
      item.append(
        time,
        level,
        category,
        eventName,
      );
      list.append(item);
    }
    section.replaceChildren(
      heading,
      summary,
      shown,
      list,
    );
    if (
      host.dataset.cbmAutoScroll !==
      "false"
    ) {
      list.scrollTop =
        list.scrollHeight;
    }
  };

  let placement: LauncherPlacement = Object.freeze({
    kind: "fixed-fallback",
    selector: null,
    target: null,
  });

  // U5-A1: the visible workflow status slot is a ticker (aria-live off). The
  // single hidden polite announcer is driven by a structured policy.
  const statusSlot = shadow.querySelector<HTMLElement>(
    "[data-cbm-workflow-status]",
  );
  const statusAnnouncer = shadow.querySelector<HTMLElement>(
    "[data-cbm-status-announcer]",
  );
  let announcerResetTimer: ReturnType<typeof setTimeout> | null = null;
  const announcePolicy = createStatusAnnouncementPolicy({
    now: () => Date.now(),
    setTimer: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer: (handle) =>
      globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
    announce: (text) => {
      if (statusAnnouncer === null) {
        return;
      }
      if (announcerResetTimer !== null) {
        globalThis.clearTimeout(announcerResetTimer);
        announcerResetTimer = null;
      }
      if (statusAnnouncer.textContent === text) {
        // Clear first so identical text is announced again.
        statusAnnouncer.textContent = "";
        announcerResetTimer = globalThis.setTimeout(() => {
          announcerResetTimer = null;
          statusAnnouncer.textContent = text;
        }, 100);
        return;
      }
      statusAnnouncer.textContent = text;
    },
  });
  const statusSlotObserver = new MutationObserver(() => {
    if (statusSlot === null) {
      return;
    }
    const text = (statusSlot.textContent ?? "").trim();
    if (text === "") {
      return;
    }
    if (statusSlot.dataset.cbmStatusKind === "progress") {
      const count = Number(statusSlot.dataset.cbmStatusCount ?? "0");
      announcePolicy.write({
        kind: "progress",
        text,
        phase: statusSlot.dataset.cbmStatusPhase ?? "",
        count: Number.isFinite(count) ? count : 0,
        rateLimited:
          statusSlot.dataset.cbmStatusRateLimited === "true",
      });
      return;
    }
    announcePolicy.write({ kind: "event", text });
  });
  if (statusSlot !== null) {
    statusSlotObserver.observe(statusSlot, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  }
  // U5-A2: one structured observer over the existing runtime-status attribute
  // announces each major run phase once. Terminal phases are announced by the
  // workflow-status event write that accompanies every terminal render.
  const runtimeSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="operational-state"]',
  );
  const announcedRunPhases = new Set<string>();
  const runtimePhaseObserver = new MutationObserver(() => {
    const phase = runtimeSection?.dataset.cbmRuntimeStatus;
    if (phase === "starting" || phase === "running") {
      if (!announcedRunPhases.has(phase)) {
        announcedRunPhases.add(phase);
        announcePolicy.announceMajor(
          phase === "starting" ? "Preparing backup" : "Backup in progress",
        );
      }
      return;
    }
    if (
      phase === "complete" ||
      phase === "partial" ||
      phase === "cancelled" ||
      phase === "failed" ||
      phase === "no-active-run"
    ) {
      announcedRunPhases.clear();
    }
  });
  if (runtimeSection !== null) {
    runtimePhaseObserver.observe(runtimeSection, {
      attributeFilter: ["data-cbm-runtime-status"],
      attributes: true,
    });
  }
  let lastObservedBusy = host.dataset.cbmWorkflowBusy;
  const statusBusyObserver = new MutationObserver(() => {
    if (host.dataset.cbmWorkflowBusy === lastObservedBusy) {
      return;
    }
    lastObservedBusy = host.dataset.cbmWorkflowBusy;
    announcePolicy.reset();
    if (lastObservedBusy === "false") {
      announcedRunPhases.clear();
    }
  });
  statusBusyObserver.observe(host, {
    attributeFilter: ["data-cbm-workflow-busy"],
    attributes: true,
  });
  // U5-D: modal focus management for the confirmation dialog. While it is
  // shown the rest of the manager is inert, focus starts on Confirm (or
  // Cancel), Tab stays inside, and focus returns where it came from.
  const preflightDialog = shadow.querySelector<HTMLElement>(
    "[data-cbm-preflight]",
  );
  let preflightReturnFocus: HTMLElement | null = null;
  // A launcher menu item that started a confirmation; opening the manager
  // moves focus programmatically, so the menu item is the real opener.
  let preflightMenuInvoker: HTMLElement | null = null;
  const onMenuInvoke = (event: Event): void => {
    const item = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '[role="menuitem"]',
    );
    preflightMenuInvoker = item ?? null;
  };
  const clearMenuInvoker = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest(".launcher-menu") === null) {
      preflightMenuInvoker = null;
    }
  };
  shadow.addEventListener("pointerdown", clearMenuInvoker, true);
  shadow.addEventListener("keydown", clearMenuInvoker, true);
  let preflightWasOpen = false;
  const preflightInertTargets = (): HTMLElement[] =>
    Array.from(
      shadow.querySelectorAll<HTMLElement>(
        ".manager > .header, .workflow-shell, [data-cbm-active-operation-bar], .workspace",
      ),
    );
  const isFocusable = (element: HTMLElement | null): element is HTMLElement =>
    element !== null &&
    element.isConnected &&
    !(element as HTMLButtonElement).disabled &&
    element.getClientRects().length > 0 &&
    element.closest("[hidden], [inert]") === null;
  const preflightFocusables = (): HTMLElement[] =>
    preflightDialog === null
      ? []
      : Array.from(
          preflightDialog.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter(isFocusable);
  const onPreflightKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Tab" || preflightDialog === null || preflightDialog.hidden) {
      return;
    }
    const focusables = preflightFocusables();
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const current = shadow.activeElement;
    if (event.shiftKey && (current === first || !preflightDialog.contains(current))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !preflightDialog.contains(current))) {
      event.preventDefault();
      first.focus();
    }
  };
  preflightDialog?.addEventListener("keydown", onPreflightKeyDown);
  const syncPreflightFocus = (): void => {
    if (preflightDialog === null) {
      return;
    }
    const isOpen = !preflightDialog.hidden;
    if (isOpen === preflightWasOpen) {
      return;
    }
    preflightWasOpen = isOpen;
    if (isOpen) {
      const active = shadow.activeElement;
      preflightReturnFocus =
        preflightMenuInvoker ??
        (active instanceof HTMLElement && !preflightDialog.contains(active)
          ? active
          : null);
      preflightMenuInvoker = null;
      for (const target of preflightInertTargets()) {
        target.inert = true;
      }
      const confirmButton = preflightDialog.querySelector<HTMLElement>(
        "[data-cbm-preflight-confirm]",
      );
      const cancelButton = preflightDialog.querySelector<HTMLElement>(
        "[data-cbm-preflight-cancel]",
      );
      (isFocusable(confirmButton) ? confirmButton : cancelButton)?.focus();
      return;
    }
    for (const target of preflightInertTargets()) {
      target.inert = false;
    }
    const stored: HTMLElement | null = preflightReturnFocus;
    preflightReturnFocus = null;
    const fromLauncherMenu =
      stored !== null && stored.closest(".launcher-menu") !== null;
    if (isFocusable(stored)) {
      stored.focus();
      return;
    }
    const launcherButton = shadow.querySelector<HTMLElement>(".launcher");
    if (fromLauncherMenu && isFocusable(launcherButton)) {
      launcherButton.focus();
      return;
    }
    shadow
      .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.focus();
  };
  const preflightObserver = new MutationObserver(syncPreflightFocus);
  if (preflightDialog !== null) {
    preflightObserver.observe(preflightDialog, {
      attributeFilter: ["hidden"],
      attributes: true,
    });
  }
  const buildMarker = shadow.querySelector<HTMLElement>(
    "[data-cbm-build-marker]",
  );
  const versionMarker = shadow.querySelector<HTMLElement>(
    "[data-cbm-entrypoint-version]",
  );
  if (versionMarker !== null) {
    versionMarker.textContent = OPERATIONAL_MANAGER_UI_VERSION;
  }
  const syncBuildMarker = (): void => {
    if (buildMarker === null) {
      return;
    }
    const buildId = host.dataset.cbmBuildId ?? "";
    buildMarker.textContent = buildId === "" ? "" : `Build ${buildId}`;
    buildMarker.hidden = buildId === "";
  };
  syncBuildMarker();
  const buildMarkerObserver = new MutationObserver(syncBuildMarker);
  buildMarkerObserver.observe(host, {
    attributeFilter: ["data-cbm-build-id"],
    attributes: true,
  });
  let destroyed = false;
  let open = false;
  let menuOpen = false;
  let focusMode = false;
  let currentTab: OperationalManagerTab = "overview";
  let currentStage: OperationalWorkflowStage = "destination";

  const isTab = (value: string | undefined): value is OperationalManagerTab =>
    value !== undefined && (TABS as readonly string[]).includes(value);
  const isStage = (value: string | undefined): value is OperationalWorkflowStage =>
    value !== undefined && (WORKFLOW_STAGES as readonly string[]).includes(value);

  function updatePanelViewport(): void {
    if (destroyed) {
      return;
    }
    queueMicrotask(() => {
      if (!destroyed && !panel.hidden) {
        measureNavigation(panel.clientWidth);
      }
    });
    if (focusMode) {
      panel.style.left = "0px";
      panel.style.top = "0px";
      panel.style.width = `${String(finiteNonNegative(windowValue.innerWidth))}px`;
      panel.style.height = `${String(finiteNonNegative(windowValue.innerHeight))}px`;
      panel.dataset.preservesSidebar = "false";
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

  function accountAnchorRect(
    sidebar: Element | null,
  ): RectLike | null {
    if (
      placement.kind === "before-control" &&
      placement.target !== null &&
      typeof placement.target.getBoundingClientRect === "function"
    ) {
      return rectLike(placement.target.getBoundingClientRect());
    }
    // UI-3: the launcher must clear the account row even when no profile
    // control matched (append-sidebar / fixed-fallback placements).
    const account = firstRenderableCandidate(
      documentValue,
      CHATGPT_ACCOUNT_ROW_SELECTORS,
    );
    if (
      account !== null &&
      !host.contains(account.target)
    ) {
      return rectLike(account.target.getBoundingClientRect());
    }
    const probed = probeAccountRowRect(sidebar);
    if (sidebar === null) {
      return probed;
    }
    const candidates = Array.from(
      sidebar.querySelectorAll(
        'button, a[href], [role="button"], img',
      ),
    )
      .filter((element) => !host.contains(element))
      .map((element) => rectLike(element.getBoundingClientRect()));
    if (probed !== null) {
      candidates.push(probed);
    }
    return computeSidebarFooterRect(
      rectLike(sidebar.getBoundingClientRect()),
      candidates,
    );
  }

  /**
   * Markup-independent probe: hit-test the bottom-left of the sidebar (or of
   * the viewport when no sidebar is resolved) and take the nearest clickable
   * ancestor that is not part of this manager.
   */
  function probeAccountRowRect(
    sidebar: Element | null,
  ): RectLike | null {
    if (typeof documentValue.elementsFromPoint !== "function") {
      return null;
    }
    const base =
      sidebar === null
        ? { left: 0, bottom: windowValue.innerHeight }
        : rectLike(sidebar.getBoundingClientRect());
    const points: Array<[number, number]> = [
      [base.left + 24, base.bottom - 24],
      [base.left + 24, base.bottom - 40],
    ];
    for (const [x, y] of points) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || y < 0) {
        continue;
      }
      for (const element of documentValue.elementsFromPoint(x, y)) {
        if (element === host || host.contains(element)) {
          continue;
        }
        const clickable = element.closest(
          'button, a[href], [role="button"], [role="menuitem"]',
        );
        if (
          clickable !== null &&
          (sidebar === null || sidebar.contains(clickable))
        ) {
          return rectLike(clickable.getBoundingClientRect());
        }
      }
    }
    return null;
  }

  function positionLauncherCluster(): void {
    const sidebar = resolveVisibleSidebar(
      documentValue,
      windowValue.innerWidth,
    );
    const box = computeLauncherClusterBox(
      {
        width: windowValue.innerWidth,
        height: windowValue.innerHeight,
      },
      sidebar === null
        ? null
        : rectLike(sidebar.getBoundingClientRect()),
      accountAnchorRect(sidebar),
    );
    const bottom = box.top + box.height;
    const room = Math.max(box.height, bottom);
    cluster.style.maxHeight = `${String(room)}px`;
    const measured = Math.min(
      cluster.offsetHeight || box.height,
      room,
    );
    cluster.style.left = `${String(box.left)}px`;
    cluster.style.top = `${String(Math.max(0, bottom - measured))}px`;
    cluster.style.maxWidth = `${String(box.width)}px`;
    cluster.style.width = "max-content";
    cluster.dataset.avoidsAccount = String(box.avoidsAccount);
  }

  function mountViewportPortal(): void {
    host.style.display = "block";
    host.style.position = "fixed";
    host.style.inset = "0";
    host.style.zIndex = "2147483000";
    host.style.pointerEvents = "none";
    host.style.margin = "0";
    host.style.border = "0";
    host.style.padding = "0";
    host.style.background = "transparent";
    host.style.width = "100%";
    host.style.height = "100%";
    host.style.overflow = "visible";
    if (host.parentElement !== documentValue.body) {
      documentValue.body.append(host);
    }
  }

  function applyPlacement(): void {
    if (destroyed) {
      return;
    }
    const next = resolveLauncherPlacement(documentValue);
    placement = next;
    cluster.classList.toggle(
      "launcher-cluster--fallback",
      next.kind === "fixed-fallback",
    );
    mountViewportPortal();
    host.dataset.cbmPlacement = placement.kind;
    host.dataset.cbmAnchorSelector = placement.selector ?? "";
    host.dataset.cbmHostSurface = "viewport-portal";
    positionLauncherCluster();
    observeCurrentSidebar();
    updatePanelViewport();
  }

  function updateLauncherState(): void {
    launcher.setAttribute(
      "aria-expanded",
      String(menuOpen || open),
    );
    launcher.setAttribute(
      "aria-label",
      open
        ? "Minimize ChatGPT Backup Manager"
        : "Open ChatGPT Backup Manager",
    );
    // UI-3: no native title tooltip; it rendered over the account name/plan
    // text and the footer Upgrade button. The accessible name is unchanged.
    launcher.removeAttribute("title");
    launcher.dataset.cbmLauncherState = open
      ? "minimize"
      : menuOpen
        ? "close-menu"
        : "open-menu";
  }

  function setMenuOpen(next: boolean): void {
    if (destroyed) {
      return;
    }
    menuOpen = next;
    menu.hidden = !menuOpen;
    menuButton.setAttribute("aria-expanded", String(menuOpen));
    updateLauncherState();
    positionLauncherCluster();
  }

  function updateTabs(): void {
    for (const button of tabButtons) {
      const tab = button.dataset.cbmTab;
      if (!isTab(tab)) continue;
      const selected = tab === currentTab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const content of tabPanels) {
      const tab = content.dataset.cbmTabPanel;
      if (!isTab(tab)) continue;
      content.hidden = tab !== currentTab;
    }
    host.dataset.cbmActiveTab = currentTab;
  }

  function measureNavigation(width: number): void {
    if (destroyed || !(width > 0)) {
      return;
    }
    const wasRail = panel.dataset.cbmPanelLayout === "rail";
    const next = wasRail ? (width < 936 ? "strip" : "rail") : (width >= 960 ? "rail" : "strip");
    if (panel.dataset.cbmPanelLayout !== next) {
      panel.dataset.cbmPanelLayout = next;
    }
    tabList?.setAttribute("aria-orientation", next === "rail" ? "vertical" : "horizontal");
  }

  function scrollActiveTabIntoView(): void {
    if (panel.dataset.cbmPanelLayout !== "strip") {
      return;
    }
    const selected = tabButtons.find(
      (button) => button.dataset.cbmTab === currentTab,
    );
    if (selected !== undefined && typeof selected.scrollIntoView === "function") {
      selected.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function updateWorkflowStage(): void {
    const activeIndex = WORKFLOW_STAGES.indexOf(currentStage);
    for (const button of stageButtons) {
      const stage = button.dataset.cbmStage;
      if (!isStage(stage)) continue;
      const index = WORKFLOW_STAGES.indexOf(stage);
      button.dataset.stageState =
        index < activeIndex ? "complete" : index === activeIndex ? "active" : "pending";
      const stateText = button.querySelector<HTMLElement>(".step-state");
      if (stateText !== null) {
        stateText.textContent =
          index < activeIndex ? ", done" : index === activeIndex ? ", current step" : ", next";
      }
      if (index === activeIndex) {
        button.setAttribute("aria-current", "step");
      } else {
        button.removeAttribute("aria-current");
      }
    }
    const descriptions: Record<OperationalWorkflowStage, string> = {
      destination: "Choose or reconnect the canonical local archive.",
      scan: "Refresh inventory from the signed-in ChatGPT session.",
      select: "Filter and choose conversations, Projects, sources, and attachments.",
      run: "Observe acquisition, processing, retry, verification, and archive commit state.",
      review: "Inspect terminal accounting, problems, archive health, and durable evidence.",
    };
    stageDescription.textContent = descriptions[currentStage];
    host.dataset.cbmWorkflowStage = currentStage;
  }

  function activateTab(tab: OperationalManagerTab): void {
    if (destroyed) return;
    const priorTab =
      currentTab;
    currentTab = tab;
    updateTabs();
    scrollActiveTabIntoView();
    if (priorTab !== tab) {
      recordOperationalActivity({
        category: "ui",
        eventType: "ui.tab-activated",
        message:
          "Backup Manager tab changed.",
        data: Object.freeze({
          from: priorTab,
          to: tab,
        }),
      });
    }
    if (
      tab === "activity" &&
      host.dataset.cbmAutoScroll !== "false"
    ) {
      queueMicrotask(() => {
        if (destroyed) return;
        const log =
          shadow.querySelector<HTMLElement>(
            ".live-log",
          );
        if (log !== null) {
          log.scrollTop =
            log.scrollHeight;
        }
      });
    }
  }

  function setWorkflowStage(stage: OperationalWorkflowStage): void {
    if (destroyed) return;
    const priorStage =
      currentStage;
    currentStage = stage;
    updateWorkflowStage();
    if (priorStage !== stage) {
      recordOperationalActivity({
        category: "ui",
        eventType:
          "ui.workflow-stage-changed",
        message:
          "Backup workflow stage changed.",
        data: Object.freeze({
          from: priorStage,
          to: stage,
        }),
      });
    }
  }

  function setFocusMode(enabled: boolean): void {
    if (destroyed) return;
    focusMode = enabled;
    focusButton.setAttribute("aria-pressed", String(focusMode));
    focusButton.textContent = focusMode ? "Exit full screen" : "Full screen";
    panel.dataset.focusMode = String(focusMode);
    updatePanelViewport();
    recordOperationalActivity({
      category: "ui",
      eventType: "ui.focus-mode-changed",
      message:
        focusMode
          ? "Backup Manager expanded to focus mode."
          : "Backup Manager restored sidebar-preserving mode.",
      data: Object.freeze({
        focusMode,
      }),
    });
  }

  function openManager(): void {
    if (destroyed || open) {
      return;
    }
    open = true;
    menuOpen = false;
    menu.hidden = true;
    panel.hidden = false;
    updateLauncherState();
    positionLauncherCluster();
    updatePanelViewport();
    closeButton.focus({ preventScroll: true });
    recordOperationalActivity({
      category: "ui",
      eventType: "ui.manager-opened",
      message:
        "Backup Manager opened.",
      data: Object.freeze({
        activeTab: currentTab,
        workflowStage:
          currentStage,
      }),
    });
  }

  function closeManager(): void {
    if (destroyed || !open) {
      return;
    }
    open = false;
    menuOpen = false;
    menu.hidden = true;
    panel.hidden = true;
    updateLauncherState();
    positionLauncherCluster();
    launcher.focus({ preventScroll: true });
    recordOperationalActivity({
      category: "ui",
      eventType: "ui.manager-closed",
      message:
        "Backup Manager minimized to the launcher.",
      data: Object.freeze({
        activeTab: currentTab,
        workflowStage:
          currentStage,
      }),
    });
  }

  function toggleManager(): void {
    if (destroyed) {
      return;
    }
    if (open) {
      closeManager();
      return;
    }
    openManager();
  }
  function toggleBackupMenu(): void {
    if (destroyed) {
      return;
    }
    const opening = !menuOpen;
    setMenuOpen(opening);
    if (opening) {
      focusMenuItem(0);
    }
  }

  const onTabClick = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement;
    const tab = button.dataset.cbmTab;
    if (isTab(tab)) activateTab(tab);
  };
  const onTabKeyDown = (event: KeyboardEvent): void => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const current = event.currentTarget as HTMLButtonElement;
    const index = tabButtons.indexOf(current);
    if (index < 0) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabButtons.length - 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
    else nextIndex = (index + 1) % tabButtons.length;
    const next = tabButtons[nextIndex];
    const tab = next?.dataset.cbmTab;
    if (next !== undefined && isTab(tab)) {
      activateTab(tab);
      next.focus();
    }
  };
  const onStageClick = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement;
    const stage = button.dataset.cbmStage;
    if (!isStage(stage)) return;
    setWorkflowStage(stage);
    activateTab(STAGE_TAB[stage]);
  };

  const controlDescriptor = (
    target: Element,
  ): Readonly<Record<string, string | null>> =>
    Object.freeze({
      tag:
        target.tagName.toLowerCase(),
      type:
        target instanceof HTMLInputElement ||
        target instanceof HTMLButtonElement
          ? target.type
          : null,
      name:
        target.getAttribute("name"),
      ariaLabel:
        target.getAttribute("aria-label"),
      action:
        target.getAttribute(
          "data-cbm-action",
        ),
      tab:
        target.getAttribute(
          "data-cbm-tab",
        ),
      stage:
        target.getAttribute(
          "data-cbm-stage",
        ),
      mode:
        target.getAttribute(
          "data-cbm-mode",
        ),
      quick:
        target.getAttribute(
          "data-cbm-quick",
        ),
    });

  const onManagerControlClick = (
    event: Event,
  ): void => {
    const target =
      event
        .composedPath()
        .find(
          (candidate) =>
            candidate instanceof Element &&
            candidate.matches(
              "button, summary, a",
            ),
        );
    if (!(target instanceof Element)) {
      return;
    }
    recordOperationalActivity({
      category: "ui",
      eventType:
        "ui.control-activated",
      message:
        "Backup Manager control activated.",
      data:
        controlDescriptor(target),
    });
  };

  const onManagerControlChange = (
    event: Event,
  ): void => {
    const target =
      event
        .composedPath()
        .find(
          (candidate) =>
            candidate instanceof Element &&
            candidate.matches(
              "input, select, textarea",
            ),
        );
    if (!(target instanceof Element)) {
      return;
    }
    recordOperationalActivity({
      category: "ui",
      eventType:
        "ui.control-changed",
      message:
        "Backup Manager control changed. User-entered values are intentionally omitted from this activity event.",
      data:
        controlDescriptor(target),
    });
  };

  let activityRenderTimer:
    number | null = null;
  const scheduleActivityRender =
    (): void => {
      if (
        destroyed ||
        activityRenderTimer !== null
      ) {
        return;
      }
      activityRenderTimer =
        windowValue.setTimeout(
          () => {
            activityRenderTimer =
              null;
            if (!destroyed) {
              renderActivity();
            }
          },
          100,
        );
    };
  const unsubscribeActivity =
    subscribeOperationalActivity(
      scheduleActivityRender,
    );
  // The page-world diagnostics bridge is deliberately opt-in. The query
  // parameter is documented for local harnesses and never enabled by the
  // normal ChatGPT userscript URL.
  const exposeDiagnostics =
    options.exposeDiagnostics ??
    diagnosticsDebugEnabled(windowValue);
  const diagnosticsHost =
    windowValue as Window & {
      __CBM_DIAGNOSTICS__?: {
        readonly version: string;
        readonly snapshot: () =>
          ReturnType<
            typeof operationalActivitySnapshot
          >;
        readonly ndjson: () => string;
        readonly stats: () =>
          ReturnType<
            typeof operationalActivityStats
          >;
      };
    };
  const diagnosticsApi =
    Object.freeze({
      version:
        "cbm-diagnostics-1",
      snapshot: () =>
        operationalActivitySanitizedSnapshot(),
      ndjson: () =>
        operationalActivityNdjson(
          OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
        ),
      stats: () =>
        operationalActivityStats(),
    });
  if (exposeDiagnostics) {
    diagnosticsHost.__CBM_DIAGNOSTICS__ =
      diagnosticsApi;
  }

  // Toolbar feedback: one visible slot beside the Logs buttons, announced through the existing
  // single polite announcer policy. The slot itself stays aria-live off.
  const logToolbarStatus = shadow.querySelector<HTMLElement>(
    "[data-cbm-log-toolbar-status]",
  );
  const showLogToolbarStatus = (text: string): void => {
    if (logToolbarStatus !== null) {
      logToolbarStatus.textContent = text;
      logToolbarStatus.hidden = false;
    }
    announcePolicy.write({ kind: "event", text });
  };

  const copyActivity = (): void => {
    const payload =
      operationalActivityNdjson(
        OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
      );
    recordOperationalActivity({
      category: "ui",
      eventType:
        "ui.activity-copy-requested",
      message:
        "Copy Activity log requested.",
      data: Object.freeze({
        byteSize:
          new TextEncoder()
            .encode(payload).byteLength,
      }),
    });
    const clipboard =
      windowValue.navigator.clipboard;
    if (
      clipboard === undefined ||
      typeof clipboard.writeText !==
        "function"
    ) {
      recordOperationalActivity({
        category: "error",
        eventType:
          "ui.activity-copy-unavailable",
        severity: "warn",
        message:
          "Clipboard API is unavailable; use Export NDJSON instead.",
      });
      showLogToolbarStatus("Clipboard is unavailable here. Use Export NDJSON instead.");
      return;
    }
    void Promise.resolve()
      .then(() => clipboard.writeText(payload))
      .then(
        () => {
          recordOperationalActivity({
            category: "ui",
            eventType:
              "ui.activity-copy-complete",
            message:
              "Activity log copied to clipboard.",
          });
          showLogToolbarStatus("Log copied to the clipboard.");
        },
        (error: unknown) => {
          recordOperationalActivity({
            category: "error",
            eventType:
              "ui.activity-copy-failed",
            severity: "error",
            message:
              "Activity log copy failed.",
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
          showLogToolbarStatus("Could not copy the log. Use Export NDJSON instead.");
        },
      );
  };

  const exportActivity = (): void => {
    const payload =
      operationalActivityNdjson(
        OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
      );
    recordOperationalActivity({
      category: "ui",
      eventType:
        "ui.activity-export-requested",
      message:
        "Activity log export requested.",
      data: Object.freeze({
        byteSize:
          new TextEncoder()
            .encode(payload).byteLength,
      }),
    });
    let href: string;
    try {
      const blob =
        new Blob(
          [payload],
          {
            type:
              "application/x-ndjson;charset=utf-8",
          },
        );
      href =
        globalThis.URL.createObjectURL(
          blob,
        );
      const anchor =
        documentValue.createElement("a");
      anchor.href = href;
      anchor.download =
        "chatgpt-backup-manager-activity-" +
        new Date()
          .toISOString()
          .replaceAll(":", "-") +
        ".ndjson";
      anchor.style.display =
        "none";
      documentValue.body.append(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      recordOperationalActivity({
        category: "error",
        eventType: "ui.activity-export-failed",
        severity: "error",
        message: "Activity log export could not be handed to the browser.",
        data: Object.freeze({
          errorName: error instanceof Error ? error.name : "UnknownError",
        }),
      });
      showLogToolbarStatus("Could not export the log. Try Copy log instead.");
      return;
    }
    windowValue.setTimeout(
      () =>
        globalThis.URL.revokeObjectURL(
          href,
        ),
      0,
    );
    recordOperationalActivity({
      category: "ui",
      eventType:
        "ui.activity-export-complete",
      message:
        "Activity log export was handed to the browser download flow.",
    });
    showLogToolbarStatus("Log export handed to the browser. Check your downloads for the NDJSON file.");
  };

  for (const button of copyActivityButtons) {
    button.addEventListener(
      "click",
      copyActivity,
    );
  }
  for (const button of exportActivityButtons) {
    button.addEventListener(
      "click",
      exportActivity,
    );
  }

  updateLauncherState();
  updateTabs();
  updateWorkflowStage();
  renderActivity();
  recordOperationalActivity({
    category: "ui",
    eventType: "ui.manager-mounted",
    message:
      "Backup Manager UI mounted.",
  });
  shadow.addEventListener(
    "click",
    onManagerControlClick,
  );
  shadow.addEventListener(
    "change",
    onManagerControlChange,
  );
  const onMenuClick = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement) || target.disabled) {
      return;
    }
    const menuAction = target.dataset.cbmMenu;
    const quick = target.dataset.cbmQuick;
    setMenuOpen(false);
    if (menuAction === "open-manager") {
      openManager();
      return;
    }
    if (menuAction === "problems") {
      openManager();
      activateTab("problems");
      return;
    }
    if (
      menuAction === "verify-archive" ||
      target.dataset.cbmAction === "verify-archive" ||
      quick === "archive"
    ) {
      openManager();
      activateTab("archive");
      return;
    }
    if (
      target.dataset.cbmMode !== undefined ||
      target.dataset.cbmAction === "resume-run"
    ) {
      openManager();
      setWorkflowStage("run");
      activateTab("run");
    }
  };
  function focusableMenuItems(): HTMLButtonElement[] {
    return Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ).filter((item) => !item.hidden && !item.disabled);
  }
  function focusMenuItem(index: number): void {
    const items = focusableMenuItems();
    for (const item of items) {
      item.tabIndex = -1;
    }
    const target = items[index];
    if (target !== undefined) {
      target.tabIndex = 0;
      target.focus();
    }
  }
  const onMenuKeyDown = (event: KeyboardEvent): void => {
    const items = focusableMenuItems();
    const active = shadow.activeElement;
    const current = items.findIndex((item) => item === active);
    const next = nextMenuItemIndex(current, items.length, event.key);
    if (next !== null) {
      event.preventDefault();
      focusMenuItem(next);
      return;
    }
    if (event.key === "Tab") {
      setMenuOpen(false);
    }
  };
  const onLauncherKeyDown = (event: KeyboardEvent): void => {
    if (
      (event.key === "ArrowDown" || event.key === "ArrowUp") &&
      !open
    ) {
      event.preventDefault();
      if (!menuOpen) {
        setMenuOpen(true);
      }
      focusMenuItem(
        event.key === "ArrowUp"
          ? focusableMenuItems().length - 1
          : 0,
      );
    }
  };
  launcher.addEventListener("click", toggleManager);
  menuButton.addEventListener("click", toggleBackupMenu);
  launcher.addEventListener("keydown", onLauncherKeyDown);
  menu.addEventListener("keydown", onMenuKeyDown);
  menu.addEventListener("click", onMenuInvoke, true);
  menu.addEventListener("click", onMenuClick);
  closeButton.addEventListener("click", closeManager);
  minimizeButton.addEventListener("click", closeManager);
  focusButton.addEventListener("click", () => setFocusMode(!focusMode));
  for (const button of tabButtons) {
    button.addEventListener("click", onTabClick);
    button.addEventListener("keydown", onTabKeyDown);
  }
  for (const button of stageButtons) {
    button.addEventListener("click", onStageClick);
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") {
      return;
    }
    const preflight = shadow.querySelector<HTMLElement>(
      "[data-cbm-preflight]",
    );
    if (
      preflight !== null &&
      !preflight.hidden
    ) {
      event.preventDefault();
      event.stopPropagation();
      shadow
        .querySelector<HTMLButtonElement>(
          "[data-cbm-preflight-cancel]",
        )
        ?.click();
      return;
    }
    if (menuOpen && !open) {
      event.preventDefault();
      setMenuOpen(false);
      launcher.focus();
      return;
    }
    if (open) {
      event.preventDefault();
      closeManager();
    }
  };
  const onPointerDown = (event: Event): void => {
    if (!menuOpen) {
      return;
    }
    if (event.composedPath().includes(cluster)) {
      return;
    }
    setMenuOpen(false);
  };
  const onResize = (): void => {
    positionLauncherCluster();
    updatePanelViewport();
  };

  documentValue.addEventListener("keydown", onKeyDown);
  documentValue.addEventListener("pointerdown", onPointerDown, true);
  const onScroll = (): void => {
    positionLauncherCluster();
  };
  documentValue.addEventListener("scroll", onScroll, true);
  windowValue.addEventListener("resize", onResize, { passive: true });
  const pauseLogButton = shadow.querySelector<HTMLButtonElement>(
    '[data-cbm-action="pause-log"]',
  );
  pauseLogButton?.addEventListener("click", () => {
    host.dataset.cbmLogPaused =
      host.dataset.cbmLogPaused === "true" ? "false" : "true";
    if (pauseLogButton !== null) {
      pauseLogButton.textContent =
        host.dataset.cbmLogPaused === "true"
          ? "Resume log"
          : "Pause log";
    }
    showLogToolbarStatus(
      host.dataset.cbmLogPaused === "true"
        ? "Log view paused. New events wait until you resume."
        : "Log view resumed.",
    );
    renderActivity();
  });
  for (const selector of [
    "[data-cbm-log-search]",
    "[data-cbm-log-conversation]",
    "[data-cbm-log-project]",
    "[data-cbm-log-lane]",
  ]) {
    shadow
      .querySelector<HTMLInputElement>(selector)
      ?.addEventListener("input", () => {
        renderActivity();
      });
  }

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
  // UI-3: sidebar expand/collapse often changes only size/attributes.
  const ResizeObserverCtor = (
    windowValue as unknown as { ResizeObserver?: typeof ResizeObserver }
  ).ResizeObserver;
  const sidebarResizeObserver =
    typeof ResizeObserverCtor === "function"
      ? new ResizeObserverCtor(() => {
          if (!destroyed) {
            positionLauncherCluster();
            updatePanelViewport();
          }
        })
      : null;
  // U3.5: rail/strip is chosen from the measured manager panel width.
  const panelWidthObserver =
    typeof ResizeObserverCtor === "function"
      ? new ResizeObserverCtor((entries) => {
          const entry = entries[entries.length - 1];
          measureNavigation(entry?.contentRect.width ?? panel.clientWidth);
        })
      : null;
  panelWidthObserver?.observe(panel);
  let observedSidebar: Element | null = null;
  const observeCurrentSidebar = (): void => {
    if (sidebarResizeObserver === null || destroyed) {
      return;
    }
    const nextSidebar = resolveVisibleSidebar(
      documentValue,
      windowValue.innerWidth,
    );
    if (nextSidebar === observedSidebar) {
      return;
    }
    if (observedSidebar !== null) {
      sidebarResizeObserver.unobserve(observedSidebar);
    }
    observedSidebar = nextSidebar;
    if (sidebarResizeObserver !== null && observedSidebar !== null) {
      sidebarResizeObserver.observe(observedSidebar);
    }
  };
  observeCurrentSidebar();

  const controller: OperationalManagerController = Object.freeze({
    version: OPERATIONAL_MANAGER_UI_VERSION,
    host,
    launcher,
    panel,
    isOpen: () => open,
    activeTab: () => currentTab,
    workflowStage: () => currentStage,
    isFocusMode: () => focusMode,
    open: openManager,
    close: closeManager,
    activateTab,
    setWorkflowStage,
    setFocusMode,
    refreshPlacement: applyPlacement,
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      statusSlotObserver.disconnect();
      statusBusyObserver.disconnect();
      runtimePhaseObserver.disconnect();
      preflightObserver.disconnect();
      menu.removeEventListener("click", onMenuInvoke, true);
      shadow.removeEventListener("pointerdown", clearMenuInvoker, true);
      shadow.removeEventListener("keydown", clearMenuInvoker, true);
      preflightDialog?.removeEventListener("keydown", onPreflightKeyDown);
      announcePolicy.dispose();
      if (announcerResetTimer !== null) {
        globalThis.clearTimeout(announcerResetTimer);
        announcerResetTimer = null;
      }
      buildMarkerObserver.disconnect();
      panelWidthObserver?.disconnect();
      observer.disconnect();
      sidebarResizeObserver?.disconnect();
      launcher.removeEventListener("keydown", onLauncherKeyDown);
      menu.removeEventListener("keydown", onMenuKeyDown);
      documentValue.removeEventListener("keydown", onKeyDown);
      documentValue.removeEventListener("pointerdown", onPointerDown, true);
      documentValue.removeEventListener("scroll", onScroll, true);
      windowValue.removeEventListener("resize", onResize);
      launcher.removeEventListener("click", toggleManager);
      menu.removeEventListener("click", onMenuClick);
      closeButton.removeEventListener("click", closeManager);
      minimizeButton.removeEventListener("click", closeManager);
      for (const button of tabButtons) {
        button.removeEventListener("click", onTabClick);
        button.removeEventListener("keydown", onTabKeyDown);
      }
      for (const button of stageButtons) {
        button.removeEventListener("click", onStageClick);
      }
      shadow.removeEventListener(
        "click",
        onManagerControlClick,
      );
      shadow.removeEventListener(
        "change",
        onManagerControlChange,
      );
      for (const button of copyActivityButtons) {
        button.removeEventListener(
          "click",
          copyActivity,
        );
      }
      for (const button of exportActivityButtons) {
        button.removeEventListener(
          "click",
          exportActivity,
        );
      }
      unsubscribeActivity();
      if (
        activityRenderTimer !== null
      ) {
        windowValue.clearTimeout(
          activityRenderTimer,
        );
        activityRenderTimer =
          null;
      }
      if (
        exposeDiagnostics &&
        diagnosticsHost.__CBM_DIAGNOSTICS__ ===
        diagnosticsApi
      ) {
        delete diagnosticsHost
          .__CBM_DIAGNOSTICS__;
      }
      recordOperationalActivity({
        category: "ui",
        eventType: "ui.manager-destroyed",
        message:
          "Backup Manager UI destroyed.",
      });
      CONTROLLERS.delete(host);
      host.remove();
    },
  });

  CONTROLLERS.set(host, controller);
  applyPlacement();
  return controller;
}
