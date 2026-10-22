import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CHATGPT_LAUNCHER_CONTROL_SELECTORS,
  CHATGPT_SIDEBAR_SELECTORS,
  computeLauncherClusterBox,
  computeOperationalViewport,
  resolveLauncherPlacement,
  type SemanticDomQueryPort,
} from "../../src/ui/operational-manager.js";
import {
  SIDEBAR_DOM_FIXTURES,
} from "../fixtures/suite-a/sidebar-dom-fixtures.js";

function fakeElement(name: string): Element {
  return { nodeName: name } as unknown as Element;
}

function queryPort(
  selectors: readonly string[],
): SemanticDomQueryPort {
  const elements = new Map(
    selectors.map((selector) => [
      selector,
      fakeElement(selector),
    ]),
  );
  return {
    querySelector(selector: string): Element | null {
      return elements.get(selector) ?? null;
    },
  };
}

interface AnchorBoxStyle {
  readonly display: string;
  readonly visibility: string;
}

interface AnchorDoubleOptions {
  readonly display: string;
  readonly visibility: string;
  readonly connected: boolean;
  readonly width: number;
  readonly height: number;
  readonly clientRectCount: number;
  readonly parent: Element | null;
}

function anchorDocument(
  styles: ReadonlyMap<Element, AnchorBoxStyle>,
): { defaultView: { getComputedStyle(element: Element): CSSStyleDeclaration } } {
  return {
    defaultView: {
      getComputedStyle(element: Element): CSSStyleDeclaration {
        const style = styles.get(element);
        if (style === undefined) {
          throw new Error("anchor double is missing a computed style");
        }
        return style as unknown as CSSStyleDeclaration;
      },
    },
  };
}

function anchorDouble(
  documentValue: {
    defaultView: {
      getComputedStyle(element: Element): CSSStyleDeclaration;
    };
  },
  styles: Map<Element, AnchorBoxStyle>,
  options: Partial<AnchorDoubleOptions> = {},
): Element {
  const width = options.width ?? 36;
  const height = options.height ?? 36;
  const element = {
    nodeName: "BUTTON",
    ownerDocument: documentValue,
    parentElement: options.parent ?? null,
    isConnected: options.connected ?? true,
    getBoundingClientRect(): DOMRect {
      return {
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        width,
        height,
        x: 0,
        y: 0,
        toJSON(): Record<string, never> {
          return {};
        },
      } as DOMRect;
    },
    getClientRects(): DOMRectList {
      const length =
        options.clientRectCount ??
        (width > 0 && height > 0 ? 1 : 0);
      return { length } as DOMRectList;
    },
  } as unknown as Element;
  styles.set(element, {
    display: options.display ?? "block",
    visibility: options.visibility ?? "visible",
  });
  return element;
}

function placementPort(
  matches: ReadonlyMap<string, readonly Element[]>,
): SemanticDomQueryPort {
  return {
    querySelector(selector: string): Element | null {
      return matches.get(selector)?.[0] ?? null;
    },
    querySelectorAll(selector: string): readonly Element[] {
      return matches.get(selector) ?? [];
    },
  };
}

describe("T042 operational manager shell", () => {
  it("ships a disabled-by-default explicit Manual Resume control distinct from generic Recovery", () => {
    const source =
      readFileSync(
        new URL(
          "../../src/ui/operational-manager.ts",
          import.meta.url,
        ),
        "utf8",
      );
    expect(source).toContain(
      'data-cbm-action="resume-run"',
    );
    expect(source).toContain(
      ">Resume interrupted run</button>",
    );
    expect(source).toContain(
      'data-cbm-resume-state',
    );
    expect(source).toContain(
      'data-cbm-mode="recovery"',
    );
    expect(source).toContain(
      'aria-disabled="true" disabled>Resume interrupted run',
    );
  });

  it("prefers semantic profile/workspace controls before sidebar container fallbacks", () => {
    const control = CHATGPT_LAUNCHER_CONTROL_SELECTORS[0]!;
    const sidebar = CHATGPT_SIDEBAR_SELECTORS[0]!;
    const placement = resolveLauncherPlacement(
      queryPort([sidebar, control]),
    );

    expect(placement.kind).toBe("before-control");
    expect(placement.selector).toBe(control);
    expect(placement.target).not.toBeNull();
  });

  it("skips a hidden profile-nav candidate and keeps selector order", () => {
    const styles = new Map<Element, AnchorBoxStyle>();
    const documentValue = anchorDocument(styles);
    const hiddenNav = anchorDouble(
      documentValue,
      styles,
      {
        display: "none",
        width: 0,
        height: 0,
        clientRectCount: 0,
      },
    );
    const profileSelector =
      'nav button[aria-label*="profile" i]';
    const earlierSelector =
      CHATGPT_LAUNCHER_CONTROL_SELECTORS[0]!;
    expect(CHATGPT_LAUNCHER_CONTROL_SELECTORS).toContain(
      profileSelector,
    );
    expect(
      CHATGPT_LAUNCHER_CONTROL_SELECTORS.indexOf(
        earlierSelector,
      ),
    ).toBeLessThan(
      CHATGPT_LAUNCHER_CONTROL_SELECTORS.indexOf(
        profileSelector as (typeof CHATGPT_LAUNCHER_CONTROL_SELECTORS)[number],
      ),
    );

    const zeroLayout = anchorDouble(
      documentValue,
      styles,
      { width: 0, height: 0, clientRectCount: 0 },
    );
    const visibilityHidden = anchorDouble(
      documentValue,
      styles,
      { visibility: "hidden", width: 48, height: 32 },
    );
    const visibilityCollapse = anchorDouble(
      documentValue,
      styles,
      { visibility: "collapse", width: 48, height: 32 },
    );
    const disconnected = anchorDouble(
      documentValue,
      styles,
      { connected: false, width: 48, height: 32 },
    );
    const hiddenChild = anchorDouble(
      documentValue,
      styles,
      {
        parent: hiddenNav,
        display: "inline-flex",
        width: 36,
        height: 36,
      },
    );
    const noClientRect = anchorDouble(
      documentValue,
      styles,
      { width: 36, height: 36, clientRectCount: 0 },
    );
    const visible = anchorDouble(documentValue, styles);
    const laterVisible = anchorDouble(
      documentValue,
      styles,
      { width: 40, height: 40 },
    );

    const placement = resolveLauncherPlacement(
      placementPort(
        new Map([
          [earlierSelector, [zeroLayout]],
          [
            profileSelector,
            [
              hiddenChild,
              visibilityHidden,
              visibilityCollapse,
              disconnected,
              noClientRect,
              visible,
              laterVisible,
            ],
          ],
        ]),
      ),
    );

    expect(placement.kind).toBe("before-control");
    expect(placement.selector).toBe(profileSelector);
    expect(placement.target).toBe(visible);
  });

  it("keeps sidebar and fixed fallbacks when no visible anchor exists", () => {
    const styles = new Map<Element, AnchorBoxStyle>();
    const documentValue = anchorDocument(styles);
    const hiddenNav = anchorDouble(
      documentValue,
      styles,
      {
        display: "none",
        width: 0,
        height: 0,
        clientRectCount: 0,
      },
    );
    const hiddenProfile = anchorDouble(
      documentValue,
      styles,
      {
        parent: hiddenNav,
        width: 0,
        height: 0,
        clientRectCount: 0,
      },
    );
    const visibleSidebar = anchorDouble(
      documentValue,
      styles,
      { width: 260, height: 900 },
    );
    const profileSelector =
      'nav button[aria-label*="profile" i]';
    const sidebarSelector = CHATGPT_SIDEBAR_SELECTORS[0]!;
    const navSelector = "nav";
    expect(CHATGPT_SIDEBAR_SELECTORS).toContain(navSelector);
    expect(
      CHATGPT_SIDEBAR_SELECTORS.indexOf(sidebarSelector),
    ).toBeLessThan(
      CHATGPT_SIDEBAR_SELECTORS.indexOf(
        navSelector as (typeof CHATGPT_SIDEBAR_SELECTORS)[number],
      ),
    );

    const appended = resolveLauncherPlacement(
      placementPort(
        new Map([
          [profileSelector, [hiddenProfile]],
          [sidebarSelector, [visibleSidebar]],
          [navSelector, [hiddenNav]],
        ]),
      ),
    );
    expect(appended.kind).toBe("append-sidebar");
    expect(appended.selector).toBe(sidebarSelector);
    expect(appended.target).toBe(visibleSidebar);

    const fixed = resolveLauncherPlacement(
      placementPort(
        new Map([
          [profileSelector, [hiddenProfile]],
          [navSelector, [hiddenNav]],
        ]),
      ),
    );
    expect(fixed.kind).toBe("fixed-fallback");
    expect(fixed.selector).toBeNull();
    expect(fixed.target).toBeNull();
  });

  it("falls back through sidebar anchors and finally a fixed launcher", () => {
    for (const fixture of SIDEBAR_DOM_FIXTURES) {
      const placement = resolveLauncherPlacement(
        queryPort(fixture.selectors),
      );

      if (fixture.selectors.length === 0) {
        expect(placement.kind, fixture.name).toBe(
          "fixed-fallback",
        );
        expect(placement.selector, fixture.name).toBeNull();
      } else if (
        fixture.selectors.some((selector) =>
          CHATGPT_LAUNCHER_CONTROL_SELECTORS.includes(
            selector as (typeof CHATGPT_LAUNCHER_CONTROL_SELECTORS)[number],
          ),
        )
      ) {
        expect(placement.kind, fixture.name).toBe(
          "before-control",
        );
      } else {
        expect(placement.kind, fixture.name).toBe(
          "append-sidebar",
        );
      }
    }
  });

  it("uses the available content viewport without covering a visible left sidebar", () => {
    for (const fixture of SIDEBAR_DOM_FIXTURES) {
      const layout = computeOperationalViewport(
        fixture.viewport,
        fixture.sidebar,
      );

      expect(layout.top, fixture.name).toBe(0);
      expect(layout.height, fixture.name).toBe(
        fixture.viewport.height,
      );
      expect(layout.left, fixture.name).toBeGreaterThanOrEqual(0);
      expect(
        layout.left + layout.width,
        fixture.name,
      ).toBe(fixture.viewport.width);

      if (fixture.sidebar === null) {
        expect(layout.preservesSidebar, fixture.name).toBe(false);
        expect(layout.left, fixture.name).toBe(0);
      } else {
        expect(layout.preservesSidebar, fixture.name).toBe(true);
        expect(layout.left, fixture.name).toBe(
          fixture.sidebar.right,
        );
        expect(layout.width, fixture.name).toBe(
          fixture.viewport.width - fixture.sidebar.right,
        );
      }
    }
  });

  it("ignores implausible overlays instead of treating them as the ChatGPT sidebar", () => {
    const viewport = { width: 1000, height: 700 };
    const hugeOverlay = {
      left: 0,
      top: 0,
      right: 800,
      bottom: 700,
      width: 800,
      height: 700,
    };
    const floatingPanel = {
      left: 200,
      top: 20,
      right: 500,
      bottom: 650,
      width: 300,
      height: 630,
    };

    expect(
      computeOperationalViewport(viewport, hugeOverlay),
    ).toEqual({
      left: 0,
      top: 0,
      width: 1000,
      height: 700,
      preservesSidebar: false,
    });
    expect(
      computeOperationalViewport(viewport, floatingPanel),
    ).toEqual({
      left: 0,
      top: 0,
      width: 1000,
      height: 700,
      preservesSidebar: false,
    });
  });

  it("reserves the launcher above a bottom account control inside the sidebar", () => {
    const viewport = { width: 1280, height: 900 };
    const sidebar = {
      left: 0,
      top: 0,
      right: 260,
      bottom: 900,
      width: 260,
      height: 900,
    };
    const account = {
      left: 8,
      top: 850,
      right: 252,
      bottom: 888,
      width: 244,
      height: 38,
    };
    const box = computeLauncherClusterBox(
      viewport,
      sidebar,
      account,
    );

    expect(box.avoidsAccount).toBe(true);
    expect(box.left).toBeGreaterThanOrEqual(sidebar.left);
    expect(box.left + box.width).toBeLessThanOrEqual(sidebar.right);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.top + box.height).toBeLessThanOrEqual(account.top);
    expect(box.left).toBeLessThan(account.right);
    expect(box.left + box.width).toBeGreaterThan(account.left);
  });

  it("keeps a fallback launcher inside the viewport when the sidebar is not a left rail", () => {
    const viewport = { width: 1000, height: 700 };
    const overlay = {
      left: 200,
      top: 20,
      right: 500,
      bottom: 650,
      width: 300,
      height: 630,
    };
    const account = {
      left: 400,
      top: 560,
      right: 660,
      bottom: 620,
      width: 260,
      height: 60,
    };
    const box = computeLauncherClusterBox(
      viewport,
      overlay,
      account,
    );

    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.top + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.avoidsAccount).toBe(true);
  });

  it("reports when a short sidebar cannot clear the account control", () => {
    const viewport = { width: 900, height: 120 };
    const sidebar = {
      left: 0,
      top: 0,
      right: 240,
      bottom: 120,
      width: 240,
      height: 120,
    };
    const account = {
      left: 8,
      top: 8,
      right: 232,
      bottom: 110,
      width: 224,
      height: 102,
    };
    const box = computeLauncherClusterBox(
      viewport,
      sidebar,
      account,
    );

    expect(box.avoidsAccount).toBe(false);
  });
});
