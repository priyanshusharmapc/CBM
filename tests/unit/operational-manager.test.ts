import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CHATGPT_LAUNCHER_CONTROL_SELECTORS,
  CHATGPT_SIDEBAR_SELECTORS,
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
});
