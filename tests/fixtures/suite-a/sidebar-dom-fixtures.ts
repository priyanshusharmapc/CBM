import type {
  RectLike,
  ViewportSize,
} from "../../../src/ui/operational-manager.js";

export interface SidebarDomFixture {
  readonly name: string;
  readonly selectors: readonly string[];
  readonly viewport: ViewportSize;
  readonly sidebar: RectLike | null;
}

export const SIDEBAR_DOM_FIXTURES:
  readonly SidebarDomFixture[] = Object.freeze([
    {
      name: "desktop semantic profile anchor",
      selectors: Object.freeze([
        '[data-testid="sidebar"]',
        '[data-testid="sidebar-profile-section"]',
      ]),
      viewport: { width: 1440, height: 900 },
      sidebar: {
        left: 0,
        top: 0,
        right: 260,
        bottom: 900,
        width: 260,
        height: 900,
      },
    },
    {
      name: "desktop fallback nav anchor",
      selectors: Object.freeze([
        'nav[aria-label*="chat" i]',
      ]),
      viewport: { width: 1024, height: 768 },
      sidebar: {
        left: 0,
        top: 0,
        right: 224,
        bottom: 768,
        width: 224,
        height: 768,
      },
    },
    {
      name: "tablet collapsed sidebar",
      selectors: Object.freeze(["aside"]),
      viewport: { width: 768, height: 1024 },
      sidebar: {
        left: 0,
        top: 0,
        right: 64,
        bottom: 1024,
        width: 64,
        height: 1024,
      },
    },
    {
      name: "mobile sidebar absent",
      selectors: Object.freeze([]),
      viewport: { width: 390, height: 844 },
      sidebar: null,
    },
  ]);
