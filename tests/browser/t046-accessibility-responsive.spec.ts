import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

async function openForegroundManager(
  page: Page,
): Promise<void> {
  const launcher = page.getByRole("button", {
    name: /^(Open|Minimize) ChatGPT Backup Manager$/,
  });
  if (
    (await launcher.getAttribute("aria-expanded")) !==
    "true"
  ) {
    await launcher.click();
    await page
      .getByRole("menuitem", {
        name: "Open Backup Manager",
      })
      .click();
  }
}

const VIEWPORTS = Object.freeze([
  { width: 1920, height: 1080 },
  { width: 1600, height: 900 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
] as const);

let tempDirectory = "";
let harnessPath = "";

test.beforeAll(async () => {
  tempDirectory = await mkdtemp(
    path.join(tmpdir(), "cbm-t046-"),
  );
  harnessPath = path.join(
    tempDirectory,
    "qualification-harness.js",
  );
  await build({
    entryPoints: [
      "tests/browser/fixtures/t046-harness.ts",
    ],
    outfile: harnessPath,
    bundle: true,
    platform: "browser",
    format: "iife",
    target: ["es2022"],
    charset: "utf8",
    legalComments: "none",
    sourcemap: false,
    minify: false,
    treeShaking: true,
    logLevel: "silent",
  });
});

test.afterAll(async () => {
  if (tempDirectory.length > 0) {
    await rm(tempDirectory, {
      recursive: true,
      force: true,
    });
  }
});

function hostHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>T046 synthetic ChatGPT surface</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    background: Canvas;
    color: CanvasText;
    font-family: system-ui, sans-serif;
    overflow: hidden;
  }
  [data-testid="sidebar"] {
    background: color-mix(in srgb, CanvasText 5%, Canvas);
    border-right: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
    bottom: 0;
    contain: paint;
    left: 0;
    overflow: hidden;
    position: fixed;
    top: 0;
    transform: translateZ(0);
    width: 260px;
  }
  #stale-nav { display: none; }
  .sidebar-title { padding: 16px; }
  .profile-wrap {
    bottom: 12px;
    left: 8px;
    position: absolute;
    right: 8px;
  }
  [data-testid="sidebar-profile-section"] {
    background: Canvas;
    border: 1px solid color-mix(in srgb, CanvasText 20%, transparent);
    border-radius: 8px;
    color: CanvasText;
    min-height: 38px;
    width: 100%;
  }
  #host-content {
    margin-left: 260px;
    min-height: 100vh;
    padding: 24px;
  }
</style>
</head>
<body>
<nav id="stale-nav" aria-label="Chat history">
  <button type="button" aria-label="Open profile">Hidden profile</button>
</nav>
<aside data-testid="sidebar" aria-label="Chat history">
  <div class="sidebar-title">Synthetic ChatGPT navigation</div>
  <div class="profile-wrap">
    <button data-testid="sidebar-profile-section" type="button">Account</button>
  </div>
</aside>
<main id="host-content">
  <h1>Synthetic local qualification target</h1>
  <p>No personal ChatGPT account is used.</p>
</main>
</body>
</html>`;
}

async function waitForHarness(page: import("@playwright/test").Page): Promise<void> {
  await page.waitForFunction(() =>
    (window as Window & {
      __cbmQualificationReady?: boolean;
    }).__cbmQualificationReady === true,
  );
}

async function contrastRatio(
  page: import("@playwright/test").Page,
): Promise<number> {
  return page.evaluate(() => {
    const host = document.getElementById(
      "chatgpt-backup-manager-ui",
    );
    const panel = host?.shadowRoot?.querySelector(
      ".manager",
    );
    if (!(panel instanceof HTMLElement)) {
      throw new Error("manager missing");
    }
    const style = getComputedStyle(panel);

    function rgb(value: string): readonly number[] {
      const legacy = value.match(
        /rgba?\((\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)/,
      );
      if (legacy !== null) {
        return [
          Number(legacy[1]),
          Number(legacy[2]),
          Number(legacy[3]),
        ];
      }
      const srgb = value.match(
        /color\(srgb\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))\s+([+-]?(?:\d+\.?\d*|\.\d+))/,
      );
      if (srgb !== null) {
        return [
          Number(srgb[1]) * 255,
          Number(srgb[2]) * 255,
          Number(srgb[3]) * 255,
        ];
      }
      throw new Error(
        "unsupported computed color " + value,
      );
    }

    function luminance(parts: readonly number[]): number {
      const channel = (value: number): number => {
        const normalized = value / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * channel(parts[0] ?? 0) +
        0.7152 * channel(parts[1] ?? 0) +
        0.0722 * channel(parts[2] ?? 0)
      );
    }

    const foreground = luminance(rgb(style.color));
    const background = luminance(
      rgb(style.backgroundColor),
    );
    const light = Math.max(foreground, background);
    const dark = Math.min(foreground, background);
    return (light + 0.05) / (dark + 0.05);
  });
}

for (const viewport of VIEWPORTS) {
  test(
    `T046 rendered accessibility/responsive qualification ${viewport.width}x${viewport.height}`,
    async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({
        reducedMotion: "reduce",
        colorScheme: "light",
      });
      await page.setContent(hostHtml());

      await page.evaluate(() => {
        (
          window as Window & {
            __accountClicks?: number;
          }
        ).__accountClicks = 0;
        document
          .querySelector(
            '[data-testid="sidebar-profile-section"]',
          )
          ?.addEventListener("click", () => {
            const target = window as Window & {
              __accountClicks?: number;
            };
            target.__accountClicks =
              (target.__accountClicks ?? 0) + 1;
          });
      });

      const harness = await readFile(
        harnessPath,
        "utf8",
      );
      await page.addScriptTag({ content: harness });
      await waitForHarness(page);

      const placementStable = await page.evaluate(async () => {
        const host = document.getElementById(
          "chatgpt-backup-manager-ui",
        );
        const target = document.querySelector(
          '[data-testid="sidebar-profile-section"]',
        );
        if (host === null || target === null) {
          return false;
        }
        let childMutations = 0;
        const observer = new MutationObserver((records) => {
          childMutations += records.filter(
            (record) => record.type === "childList",
          ).length;
        });
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
        });
        await new Promise<void>((resolve) =>
          setTimeout(resolve, 50),
        );
        observer.disconnect();
        const launcherCluster =
          host.shadowRoot?.querySelector(
            ".launcher-cluster",
          );
        if (!(launcherCluster instanceof HTMLElement)) {
          return false;
        }
        const accountRect = target.getBoundingClientRect();
        const launcherRect =
          launcherCluster.getBoundingClientRect();
        const separated =
          launcherRect.bottom <= accountRect.top ||
          launcherRect.top >= accountRect.bottom ||
          launcherRect.right <= accountRect.left ||
          launcherRect.left >= accountRect.right;
        const sidebar = document.querySelector(
          '[data-testid="sidebar"]',
        );
        return (
          host.parentElement === document.body &&
          sidebar?.contains(host) !== true &&
          host.dataset.cbmHostSurface === "viewport-portal" &&
          separated &&
          childMutations === 0
        );
      });
      expect(placementStable).toBe(true);

      const launcher = page.getByRole("button", {
        name: "Open ChatGPT Backup Manager",
      });
      await expect(launcher).toBeVisible();
      await expect(launcher).toHaveAttribute(
        "aria-expanded",
        "false",
      );

      let launcherFocused = false;
      for (
        let index = 0;
        index < 4 && !launcherFocused;
        index += 1
      ) {
        await page.keyboard.press("Tab");
        launcherFocused = await page.evaluate(() => {
          const host = document.getElementById(
            "chatgpt-backup-manager-ui",
          );
          return (
            host?.shadowRoot?.activeElement?.classList.contains(
              "launcher",
            ) === true
          );
        });
      }
      expect(launcherFocused).toBe(true);

      const focusBoxShadow = await launcher.evaluate(
        (element) =>
          getComputedStyle(element).boxShadow,
      );
      expect(focusBoxShadow).not.toBe("none");

      await page.keyboard.press("Enter");

      const actionMenu = page.getByRole("menu", {
        name: "Backup actions",
      });
      await expect(actionMenu).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Full Export",
        }),
      ).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Incremental Sync",
        }),
      ).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Current Thread",
        }),
      ).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Archive",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Verify Archive",
        }),
      ).toBeVisible();
      await expect(
        actionMenu.getByRole("menuitem", {
          name: "Problems",
        }),
      ).toBeVisible();
      const labelClipped = await page.evaluate(() => {
        const host = document.getElementById(
          "chatgpt-backup-manager-ui",
        );
        const label =
          host?.shadowRoot?.querySelector(
            ".launcher-label",
          );
        if (!(label instanceof HTMLElement)) {
          return false;
        }
        const box = label.getBoundingClientRect();
        return box.width <= 1 && box.height <= 1;
      });
      expect(labelClipped).toBe(true);

      const dialog = page.getByRole("dialog", {
        name: "ChatGPT Backup Manager",
      });
      await expect(dialog).toBeHidden();
      await actionMenu
        .getByRole("menuitem", {
          name: "Open Backup Manager",
        })
        .click();
      await expect(dialog).toBeVisible();
      const painted = await dialog.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const x = Math.min(
          window.innerWidth - 2,
          Math.max(0, rect.left + Math.min(rect.width / 2, 80)),
        );
        const y = Math.min(
          window.innerHeight - 2,
          Math.max(0, rect.top + 24),
        );
        const hit = document.elementFromPoint(x, y);
        const host = document.getElementById(
          "chatgpt-backup-manager-ui",
        );
        return (
          hit === host ||
          (host?.contains(hit) ?? false) ||
          (host?.shadowRoot?.contains(hit ?? null) ?? false)
        );
      });
      expect(painted).toBe(true);
      await expect(dialog).toHaveAttribute(
        "aria-modal",
        "false",
      );

      const close = page.getByRole("button", {
        name: "Close",
      });
      await expect(close).toBeFocused();

      await expect(
        page.getByRole("button", {
          name: /1 Destination/,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: /5 Review/,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", {
          name: "Dashboard",
        }),
      ).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page
        .getByRole("tab", {
          name: "Scan & Select",
        })
        .click();
      await expect(
        page.getByRole("tab", {
          name: "Scan & Select",
        }),
      ).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page
        .getByRole("tab", {
          name: "Settings",
        })
        .click();
      await expect(
        page.getByText(
          "Persistent preferences",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByLabel(
          "Minimum request spacing",
        ),
      ).toBeVisible();
      await expect(
        page.getByLabel(
          "Density",
        ),
      ).toBeVisible();
      await page
        .getByRole("tab", {
          name: "Dashboard",
        })
        .click();

      const sidebar =
        page.getByTestId("sidebar");
      const sidebarBox = await sidebar.boundingBox();
      const panelBox = await dialog.boundingBox();
      expect(sidebarBox).not.toBeNull();
      expect(panelBox).not.toBeNull();
      if (sidebarBox === null || panelBox === null) {
        throw new Error("rendered geometry missing");
      }

      expect(Math.round(sidebarBox.width)).toBe(260);
      expect(Math.round(panelBox.x)).toBe(260);
      expect(Math.round(panelBox.width)).toBe(
        viewport.width - 260,
      );
      expect(Math.round(panelBox.height)).toBe(
        viewport.height,
      );
      expect(panelBox.x).toBeGreaterThanOrEqual(
        sidebarBox.x + sidebarBox.width,
      );

      const workflowBox = await dialog
        .locator(".workflow-shell")
        .boundingBox();
      const workspaceBox = await dialog
        .locator(".workspace")
        .boundingBox();
      expect(workflowBox).not.toBeNull();
      expect(workspaceBox).not.toBeNull();
      if (
        workflowBox === null ||
        workspaceBox === null
      ) {
        throw new Error(
          "PS workflow geometry missing",
        );
      }
      expect(
        Math.round(workflowBox.x),
      ).toBe(
        Math.round(panelBox.x),
      );
      expect(
        Math.round(workspaceBox.x),
      ).toBe(
        Math.round(panelBox.x),
      );
      expect(
        Math.round(workflowBox.width),
      ).toBe(
        Math.round(panelBox.width),
      );
      expect(
        Math.round(workspaceBox.width),
      ).toBe(
        Math.round(panelBox.width),
      );
      expect(
        workspaceBox.y,
      ).toBeGreaterThanOrEqual(
        workflowBox.y +
          workflowBox.height -
          1,
      );

      const overflow = await dialog.evaluate(
        (element) => ({
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        }),
      );
      expect(overflow.scrollWidth).toBeLessThanOrEqual(
        overflow.clientWidth,
      );

      const interactive = dialog.locator(
        "button, input, select, textarea",
      );
      const count = await interactive.count();
      expect(count).toBeGreaterThan(5);
      for (let index = 0; index < count; index += 1) {
        const control = interactive.nth(index);
        if (!(await control.isVisible())) {
          continue;
        }
        await control.scrollIntoViewIfNeeded();
        const box = await control.boundingBox();
        expect(box).not.toBeNull();
        if (box === null) {
          continue;
        }
        expect(
          box.x,
          `interactive ${String(index)} left edge`,
        ).toBeGreaterThanOrEqual(panelBox.x - 1);
        expect(
          box.x + box.width,
          `interactive ${String(index)} right edge`,
        ).toBeLessThanOrEqual(
          panelBox.x + panelBox.width + 1,
        );
      }

      await expect(
        page.locator(
          '#chatgpt-backup-manager-ui [data-cbm-section="operational-state"]',
        ),
      ).toHaveAttribute("aria-live", "off");
      await expect(
        page.locator(
          '#chatgpt-backup-manager-ui [data-cbm-section="live-log"]',
        ),
      ).toHaveAttribute("aria-live", "off");

      const statusText = await page
        .locator(
          "#chatgpt-backup-manager-ui .state-item",
        )
        .allTextContents();
      expect(statusText.length).toBeGreaterThan(10);
      expect(
        statusText.every(
          (value) => value.trim().length > 0,
        ),
      ).toBe(true);

      const reducedMotion = await close.evaluate(
        (element) => {
          const style = getComputedStyle(element);
          return {
            transitionDuration:
              style.transitionDuration,
            animationDuration: style.animationDuration,
          };
        },
      );
      expect(reducedMotion.transitionDuration).toBe("0s");
      expect(reducedMotion.animationDuration).toBe("0s");

      expect(await contrastRatio(page)).toBeGreaterThanOrEqual(
        4.5,
      );

      const account =
        page.getByTestId("sidebar-profile-section");
      await account.click();
      await expect(dialog).toBeVisible();
      expect(
        await page.evaluate(
          () =>
            (
              window as Window & {
                __accountClicks?: number;
              }
            ).__accountClicks,
        ),
      ).toBe(1);

      await close.focus();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(launcher).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      expect(
        await page.evaluate(() => {
          const host = document.getElementById(
            "chatgpt-backup-manager-ui",
          );
          return (
            host?.shadowRoot?.activeElement?.classList.contains(
              "launcher",
            ) === true
          );
        }),
      ).toBe(true);

      await openForegroundManager(page);
      await expect(dialog).toBeVisible();

      const screenshot = testInfo.outputPath(
        `t046-${String(viewport.width)}x${String(viewport.height)}.png`,
      );
      await page.screenshot({
        path: screenshot,
        fullPage: false,
      });
      await testInfo.attach(
        `T046 ${String(viewport.width)}x${String(viewport.height)}`,
        {
          path: screenshot,
          contentType: "image/png",
        },
      );
    },
  );
}


test("T046 product surfaces render active Run and persistent Settings states", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  await page.emulateMedia({
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  await page.setContent(hostHtml());
  const harness = await readFile(
    harnessPath,
    "utf8",
  );
  await page.addScriptTag({
    content: harness,
  });
  await waitForHarness(page);

  await openForegroundManager(page);

  const dialog = page.getByRole("dialog", {
    name: "ChatGPT Backup Manager",
  });
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    (
      window as Window & {
        __cbmRenderActiveRun?: () => void;
      }
    ).__cbmRenderActiveRun?.();
  });
  await page
    .getByRole("tab", {
      name: "Run",
    })
    .click();

  const runFocus = page.locator(
    "#chatgpt-backup-manager-ui .run-focus",
  );
  await expect(runFocus).toContainText(
    "Qualification conversation 6",
  );
  await expect(
    page.getByRole("progressbar", {
      name: "Backup progress",
    }),
  ).toHaveAttribute(
    "aria-valuenow",
    "42",
  );
  await expect(runFocus).toContainText(
    "42%",
  );
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui .run-outcomes",
    ),
  ).toContainText(
    "Committed 4",
  );
  const telemetry = page.locator(
    "#chatgpt-backup-manager-ui .run-telemetry",
  );
  await expect(telemetry).toContainText(
    "Signed-in live",
  );
  await expect(telemetry).toContainText(
    "1 running · 2 queued",
  );
  await expect(telemetry).toContainText(
    "17 ok · 1 failed",
  );
  await expect(telemetry).toContainText(
    "adaptive slowdown level 1",
  );

  const runScreenshot =
    testInfo.outputPath(
      "t046-active-run.png",
    );
  await page.screenshot({
    path: runScreenshot,
    fullPage: false,
  });
  await testInfo.attach(
    "T046 active Run dashboard",
    {
      path: runScreenshot,
      contentType: "image/png",
    },
  );

  const runTypography =
    await page.evaluate(() => {
      const host =
        document.getElementById(
          "chatgpt-backup-manager-ui",
        );
      const root =
        host?.shadowRoot;
      const value = (
        selector: string,
      ): number => {
        const element =
          root?.querySelector(
            selector,
          );
        if (
          !(element instanceof HTMLElement)
        ) {
          throw new Error(
            "missing run typography target " +
              selector,
          );
        }
        return Number.parseFloat(
          getComputedStyle(
            element,
          ).fontSize,
        );
      };
      return {
        runOutcome:
          value(
            ".run-outcome",
          ),
        telemetryLabel:
          value(
            ".run-telemetry-item > span",
          ),
        telemetryValue:
          value(
            ".run-telemetry-item > strong",
          ),
        telemetryDetail:
          value(
            ".run-telemetry-item > small",
          ),
        runLaneDetail:
          value(
            ".run-lane small",
          ),
      };
    });
  expect(
    runTypography.runOutcome,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    runTypography.telemetryLabel,
  ).toBeGreaterThanOrEqual(10.5);
  expect(
    runTypography.telemetryValue,
  ).toBeGreaterThanOrEqual(13);
  expect(
    runTypography.telemetryDetail,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    runTypography.runLaneDetail,
  ).toBeGreaterThanOrEqual(10.5);

  await page
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await expect(
    page.getByText(
      "Persistent preferences",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByLabel(
      "Minimum request spacing",
    ),
  ).toBeVisible();
  await expect(
    page.getByLabel("Density"),
  ).toBeVisible();
  await page.getByText("About these guarantees", { exact: true }).click();
  await expect(
    page.getByText(
      "Forensic retention",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      /seven most recent indexed runs/i,
    ),
  ).toBeVisible();
  const scopes = page.getByRole(
    "group",
    { name: "Scan scopes" },
  );
  await expect(scopes).toBeVisible();
  await expect(
    scopes.locator(
      'input[type="checkbox"]:checked',
    ),
  ).toHaveCount(4);
  await expect(
    page.getByLabel(
      "Immediate retry count",
    ),
  ).toHaveValue("2");
  await expect(
    page.getByLabel(
      "Late retry rounds",
    ),
  ).toHaveValue("1");
  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui [data-setting-id="acquisition.requestSpacingMs"]',
    ),
  ).toContainText("ms");
  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui [data-setting-id="ui.logPanePercent"]',
    ),
  ).toContainText("%");

  const logPaneSize =
    page.getByLabel(
      "Log pane size",
    );
  await logPaneSize.fill("20");
  await logPaneSize.press("Tab");
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui .settings-status",
    ),
  ).toContainText(
    "Log pane size updated.",
  );

  await page.evaluate(() => {
    (
      window as Window & {
        __cbmRenderOperationalState?: () => void;
      }
    ).__cbmRenderOperationalState?.();
  });
  const activityTab =
    page.getByRole("tab", {
      name: "Logs",
    });
  await activityTab.click();
  await expect(
    page.getByRole("button", {
      name: "Copy log",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Export NDJSON",
    }),
  ).toBeVisible();
  const activityState =
    await page.evaluate(() => {
      const diagnostics =
        (
          window as Window & {
            __CBM_DIAGNOSTICS__?: {
              readonly snapshot: () =>
                readonly {
                  readonly eventType: string;
                }[];
              readonly stats: () => {
                readonly eventCount: number;
              };
            };
          }
        ).__CBM_DIAGNOSTICS__;
      return {
        available:
          diagnostics !== undefined,
        count:
          diagnostics?.stats()
            .eventCount ?? 0,
        eventTypes:
          diagnostics?.snapshot()
            .map(
              (event) =>
                event.eventType,
            ) ?? [],
      };
    });
  expect(
    activityState.available,
  ).toBe(true);
  expect(
    activityState.count,
  ).toBeGreaterThan(0);
  expect(
    activityState.eventTypes,
  ).toContain(
    "ui.manager-opened",
  );
  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui [data-cbm-section="session-activity"]',
    ),
  ).toContainText(
    "Current operational activity",
  );

  const typography =
    await page.evaluate(() => {
      const host =
        document.getElementById(
          "chatgpt-backup-manager-ui",
        );
      const root =
        host?.shadowRoot;
      const value = (
        selector: string,
      ): number => {
        const element =
          root?.querySelector(
            selector,
          );
        if (
          !(element instanceof HTMLElement)
        ) {
          throw new Error(
            "missing typography target " +
              selector,
          );
        }
        return Number.parseFloat(
          getComputedStyle(
            element,
          ).fontSize,
        );
      };
      return {
        brandEyebrow:
          value(
            ".brand-eyebrow",
          ),
        headerControl:
          value(
            ".controls .control",
          ),
        statusLabel:
          value(
            ".status-pill strong",
          ),
        workflowTop:
          value(
            ".workflow-shell-top span",
          ),
        tab: value(".tab"),
        helper:
          value(
            ".workflow-step small",
          ),
        badge:
          value(
            ".state-badge",
          ),
        body:
          value(
            ".card p",
          ),
        settingsGroupHelp:
          value(
            ".settings-group-header span",
          ),
        settingsControlLabel:
          value(
            ".setting-control-copy strong",
          ),
        settingsControlHelp:
          value(
            ".setting-control-copy span",
          ),
        settingsChoice:
          value(
            ".setting-multi-option",
          ),
        settingsValue:
          value(
            ".setting-value",
          ),
        liveLog:
          value(
            ".live-log li",
          ),
      };
    });
  expect(
    typography.brandEyebrow,
  ).toBeGreaterThanOrEqual(10.5);
  expect(
    typography.headerControl,
  ).toBeGreaterThanOrEqual(12);
  expect(
    typography.statusLabel,
  ).toBeGreaterThanOrEqual(10.5);
  expect(
    typography.workflowTop,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    typography.tab,
  ).toBeGreaterThanOrEqual(13);
  expect(
    typography.helper,
  ).toBeGreaterThanOrEqual(12);
  expect(
    typography.badge,
  ).toBeGreaterThanOrEqual(12);
  expect(
    typography.body,
  ).toBeGreaterThanOrEqual(13);
  expect(
    typography.settingsGroupHelp,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    typography.settingsControlLabel,
  ).toBeGreaterThanOrEqual(12.5);
  expect(
    typography.settingsControlHelp,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    typography.settingsChoice,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    typography.settingsValue,
  ).toBeGreaterThanOrEqual(11.5);
  expect(
    typography.liveLog,
  ).toBeGreaterThanOrEqual(12.5);

  const liveLog = page.locator(
    "#chatgpt-backup-manager-ui .live-log",
  );
  await expect(liveLog).toBeVisible();
  const logGeometry =
    await liveLog.evaluate(
      (element) => {
        const style =
          getComputedStyle(element);
        return {
          maxHeight:
            style.maxHeight,
          scrollHeight:
            element.scrollHeight,
          clientHeight:
            element.clientHeight,
          scrollTop:
            element.scrollTop,
        };
      },
    );
  expect(logGeometry.maxHeight).toBe(
    "180px",
  );
  expect(
    logGeometry.scrollHeight,
  ).toBeGreaterThan(
    logGeometry.clientHeight,
  );
  expect(
    logGeometry.scrollTop,
  ).toBeGreaterThan(0);

  await page
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  const autoScroll =
    page.getByLabel(
      "Auto-scroll",
    );
  await autoScroll.uncheck();
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui .settings-status",
    ),
  ).toContainText(
    "Auto-scroll updated.",
  );
  await activityTab.click();
  await expect(liveLog).toBeVisible();
  await liveLog.evaluate(
    (element) => {
      element.scrollTop = 0;
    },
  );
  await expect
    .poll(() =>
      liveLog.evaluate(
        (element) =>
          element.scrollTop,
      ),
    )
    .toBe(0);
  await page
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await activityTab.click();
  await expect
    .poll(() =>
      liveLog.evaluate(
        (element) =>
          element.scrollTop,
      ),
    )
    .toBe(0);

  await page
    .getByRole("tab", {
      name: "Settings",
    })
    .click();

  const settingsScreenshot =
    testInfo.outputPath(
      "t046-settings.png",
    );
  await page.screenshot({
    path: settingsScreenshot,
    fullPage: false,
  });
  await testInfo.attach(
    "T046 Settings surface",
    {
      path: settingsScreenshot,
      contentType: "image/png",
    },
  );

  const overflow =
    await dialog.evaluate(
      (element) => ({
        scrollWidth:
          element.scrollWidth,
        clientWidth:
          element.clientWidth,
      }),
    );
  expect(
    overflow.scrollWidth,
  ).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
});


test("post-convergence import UI contains invalid-input failures inside the manager", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1280,
    height: 720,
  });
  await page.setContent(hostHtml());

  await page.evaluate(() => {
    const target = window as Window & {
      __cbmUnhandled?: string[];
    };
    target.__cbmUnhandled = [];
    window.addEventListener(
      "unhandledrejection",
      (event) => {
        target.__cbmUnhandled?.push(
          event.reason instanceof Error
            ? event.reason.message
            : String(event.reason),
        );
        event.preventDefault();
      },
    );
  });

  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  const harness = await readFile(
    harnessPath,
    "utf8",
  );
  await page.addScriptTag({ content: harness });
  await waitForHarness(page);

  await openForegroundManager(page);

  const dialog = page.getByRole("dialog", {
    name: "ChatGPT Backup Manager",
  });
  await expect(dialog).toBeVisible();
  await page
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();
  await page
    .getByText(
      "Advanced source / recovery import",
      { exact: true },
    )
    .click();

  await page
    .getByRole("button", {
      name: "Assess selected export",
    })
    .click();

  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui .source-diagnostics',
    ),
  ).toContainText(
    "choose a ZIP or JSON export before assessment",
  );

  const manual = page.getByRole("textbox", {
    name: "Pasted conversations JSON",
  });
  await manual.fill("{not-json");
  await page
    .getByRole("button", {
      name: "Assess pasted conversations JSON",
    })
    .click();

  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui .source-diagnostics',
    ),
  ).toContainText(
    /invalid|parse|JSON/i,
  );

  await page.waitForTimeout(50);

  expect(pageErrors).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        (
          window as Window & {
            __cbmUnhandled?: string[];
          }
        ).__cbmUnhandled ?? [],
    ),
  ).toEqual([]);
});


test("post-convergence selection search preserves keyboard focus across rerenders", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1280,
    height: 720,
  });
  await page.setContent(hostHtml());
  const harness = await readFile(
    harnessPath,
    "utf8",
  );
  await page.addScriptTag({ content: harness });
  await waitForHarness(page);

  await openForegroundManager(page);
  await page
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();

  const search = page.getByRole("searchbox", {
    name: "Search conversations",
  });
  await search.focus();
  await search.pressSequentially("project", {
    delay: 10,
  });

  const currentSearch = page.getByRole("searchbox", {
    name: "Search conversations",
  });
  await expect(currentSearch).toHaveValue(
    "project",
  );
  await expect(currentSearch).toBeFocused();
});

test("post-convergence invalid date range is contained without corrupting selection state", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1280,
    height: 720,
  });
  await page.setContent(hostHtml());
  const harness = await readFile(
    harnessPath,
    "utf8",
  );
  await page.addScriptTag({ content: harness });
  await waitForHarness(page);

  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await openForegroundManager(page);
  await page
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();

  const to = page.getByLabel("To date");
  await to.fill("2026-10-01");

  const from = page.getByLabel("From date");
  await from.fill("2026-10-31");

  await expect(
    page.locator(
      '#chatgpt-backup-manager-ui .selection-warning',
    ),
  ).toContainText(
    "dateFrom cannot be after dateTo",
  );
  await expect(
    page.getByLabel("From date"),
  ).toHaveValue("");
  await expect(
    page.getByLabel("To date"),
  ).toHaveValue("2026-10-01");
  expect(pageErrors).toEqual([]);
});


test("U3.5 shell semantics: labels, ARIA tab wiring, progress strip, layout hysteresis and geometry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.setContent(hostHtml());
  await page.addScriptTag({ content: await readFile(harnessPath, "utf8") });
  await waitForHarness(page);
  await openForegroundManager(page);

  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await expect(dialog).toBeVisible();

  // Eight visible labels map to unchanged data-cbm-tab IDs.
  const labelMap: ReadonlyArray<readonly [string, string]> = [
    ["Dashboard", "overview"],
    ["Scan & Select", "selection"],
    ["Run", "run"],
    ["Results", "review"],
    ["Archive & Verify", "archive"],
    ["Problems", "problems"],
    ["Settings", "settings"],
    ["Logs", "activity"],
  ];
  for (const [label, id] of labelMap) {
    const tab = dialog.getByRole("tab", { name: label, exact: true });
    await expect(tab).toHaveAttribute("data-cbm-tab", id);
    await expect(tab).toHaveAttribute("id", `cbm-tab-${id}`);
    await expect(tab).toHaveAttribute("aria-controls", `cbm-panel-${id}`);
    const panel = dialog.locator(`[data-cbm-tab-panel="${id}"]`);
    await expect(panel).toHaveAttribute("id", `cbm-panel-${id}`);
    await expect(panel).toHaveAttribute("aria-labelledby", `cbm-tab-${id}`);
  }
  await expect(dialog.getByRole("tab")).toHaveCount(8);

  // Progress strip: ordered list, one list item per stage button.
  const steps = dialog.getByRole("list", { name: "Backup workflow progress" });
  await expect(steps).toHaveCount(1);
  expect(await steps.evaluate((el) => el.tagName)).toBe("OL");
  await expect(steps.locator(":scope > li > button[data-cbm-stage]")).toHaveCount(5);
  await expect(steps.getByRole("button", { name: /^1 Destination\s*, current step$/ })).toHaveAttribute("aria-current", "step");
  await expect(steps.getByRole("button", { name: /^2 Scan\s*, next$/ })).toHaveCount(1);
  for (const name of ["3 Select", "4 Run", "5 Review"]) {
    await expect(steps.getByRole("button", { name: new RegExp(`^${name}\\s*, next$`) })).toHaveCount(1);
  }

  // Full screen label and unchanged aria-pressed.
  const focus = dialog.getByRole("button", { name: "Full screen", exact: true });
  await expect(focus).toHaveAttribute("aria-pressed", "false");
  await focus.click();
  const exit = dialog.getByRole("button", { name: "Exit full screen", exact: true });
  await expect(exit).toHaveAttribute("aria-pressed", "true");
  await exit.click();
  await expect(dialog.getByRole("button", { name: "Full screen", exact: true })).toHaveAttribute("aria-pressed", "false");

  // Layout attribute, orientation and height budget follow the measured width.
  const state = () =>
    page.evaluate(() => {
      const root = document.getElementById("chatgpt-backup-manager-ui")?.shadowRoot;
      const manager = root?.querySelector<HTMLElement>(".manager");
      const list = root?.querySelector<HTMLElement>('[role="tablist"]');
      const active = root?.querySelector<HTMLElement>('[data-cbm-tab-panel]:not([hidden])');
      if (!manager || !list || !active) throw new Error("shell missing");
      const m = manager.getBoundingClientRect();
      const cs = getComputedStyle(manager);
      const content =
        m.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
      return {
        layout: manager.dataset.cbmPanelLayout,
        orientation: list.getAttribute("aria-orientation"),
        content,
        panelTop: active.getBoundingClientRect().top - m.top,
        width: m.width,
      };
    });
  // B1/B2: geometry at a given panel width, measured before any tab is activated.
  const shellGeometry = () =>
    page.evaluate(() => {
      const root = document.getElementById("chatgpt-backup-manager-ui")?.shadowRoot;
      const list = root?.querySelector<HTMLElement>('[role="tablist"]');
      const summary = root?.querySelector<HTMLElement>(".guarantees > summary");
      const close = root?.querySelector<HTMLElement>(".controls .close");
      if (!list || !summary || !close) throw new Error("shell missing");
      const l = list.getBoundingClientRect();
      const tabs = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]')).map((tab) => {
        const r = tab.getBoundingClientRect();
        return {
          id: tab.dataset.cbmTab ?? "",
          inside: r.width > 0 && r.left >= l.left - 6 && r.right <= l.right + 6 && r.top >= l.top - 6 && r.bottom <= l.bottom + 6,
        };
      });
      return {
        tabs,
        scrollWidth: list.scrollWidth,
        clientWidth: list.clientWidth,
        headerTopDelta: Math.abs(close.getBoundingClientRect().top - summary.getBoundingClientRect().top),
      };
    });
  for (const [viewportWidth, panelWidth] of [
    [944, 684],
    [1024, 764],
  ] as const) {
    await page.setViewportSize({ width: viewportWidth, height: 768 });
    await expect.poll(async () => Math.abs((await state()).width - panelWidth) <= 6).toBe(true);
    const before = await state();
    expect(before.layout, `strip layout at ${panelWidth}`).toBe("strip");
    const geometry = await shellGeometry();
    expect(geometry.tabs.map((tab) => tab.id)).toEqual(labelMap.map(([, id]) => id));
    for (const tab of geometry.tabs) {
      expect(tab.inside, `tab ${tab.id} inside tablist at ${panelWidth}`).toBe(true);
    }
    expect(geometry.scrollWidth, `tablist overflow at ${panelWidth}`).toBeLessThanOrEqual(geometry.clientWidth + 1);
    if (panelWidth === 684) {
      expect(geometry.headerTopDelta, "Close and Guarantees share the first header row").toBeLessThanOrEqual(6);
    }
  }
  await page.setViewportSize({ width: 720, height: 768 });
  await expect.poll(async () => (await state()).width <= 480).toBe(true);

  const initial = await state();
  expect(initial.content).toBeLessThan(936);
  expect(initial.layout).toBe("strip");
  expect(initial.orientation).toBe("horizontal");
  expect(initial.panelTop).toBeLessThanOrEqual(240 + 8);

  // Every tab stays inside the strip after activation.
  for (const [label, id] of labelMap) {
    await dialog.getByRole("tab", { name: label, exact: true }).click();
    const inside = await page.evaluate((tabId) => {
      const root = document.getElementById("chatgpt-backup-manager-ui")?.shadowRoot;
      const list = root?.querySelector<HTMLElement>('[role="tablist"]')?.getBoundingClientRect();
      const tab = root?.querySelector<HTMLElement>(`[data-cbm-tab="${tabId}"]`)?.getBoundingClientRect();
      if (!list || !tab) return false;
      return tab.left >= list.left - 6 && tab.right <= list.right + 6 && tab.top >= list.top - 6 && tab.bottom <= list.bottom + 6;
    }, id);
    expect(inside, `tab ${id} inside strip`).toBe(true);
  }

  // Wide panel switches to rail with vertical orientation; hysteresis band holds the state.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await state()).layout).toBe("rail");
  expect((await state()).orientation).toBe("vertical");
  for (const [, id] of labelMap) {
    await dialog.locator(`[data-cbm-tab="${id}"]`).click();
    const inside = await page.evaluate((tabId) => {
      const root = document.getElementById("chatgpt-backup-manager-ui")?.shadowRoot;
      const list = root?.querySelector<HTMLElement>('[role="tablist"]')?.getBoundingClientRect();
      const tab = root?.querySelector<HTMLElement>(`[data-cbm-tab="${tabId}"]`)?.getBoundingClientRect();
      if (!list || !tab) return false;
      return tab.left >= list.left - 6 && tab.right <= list.right + 6 && tab.top >= list.top - 6 && tab.bottom <= list.bottom + 6;
    }, id);
    expect(inside, `tab ${id} inside rail`).toBe(true);
  }
  await page.setViewportSize({ width: 720, height: 768 });
  await expect.poll(async () => (await state()).layout).toBe("strip");
  expect((await state()).orientation).toBe("horizontal");

  // B5: hysteresis band (936-960) keeps the layout it was entered with.
  const viewportOffset = 720 - (await state()).content;
  const enterBand = async (from: "rail" | "strip") => {
    await page.setViewportSize({ width: from === "rail" ? 1440 : 720, height: 900 });
    await expect.poll(async () => (await state()).layout).toBe(from);
    await page.setViewportSize({ width: Math.round(948 + viewportOffset), height: 900 });
    await expect.poll(async () => {
      const { content } = await state();
      return content >= 940 && content <= 956;
    }).toBe(true);
    const inBand = await state();
    expect(inBand.layout, `entered from ${from} stays ${from} at ${Math.round(inBand.content)}`).toBe(from);
    expect(inBand.orientation).toBe(from === "rail" ? "vertical" : "horizontal");
  };
  await enterBand("rail");
  await enterBand("strip");
  await page.setViewportSize({ width: 720, height: 768 });
  await expect.poll(async () => (await state()).layout).toBe("strip");

  // B5: height budget at manager panel width ~684 beside the 260 px sidebar.
  await page.setViewportSize({ width: 944, height: 768 });
  await expect.poll(async () => Math.abs((await state()).width - 684) <= 6).toBe(true);
  expect((await state()).panelTop).toBeLessThanOrEqual(240 + 8);
  await page.setViewportSize({ width: 720, height: 768 });
  await expect.poll(async () => (await state()).layout).toBe("strip");

  // B6: current progress step is visually distinct from the selected tab.
  const distinct = await page.evaluate(() => {
    const root = document.getElementById("chatgpt-backup-manager-ui")?.shadowRoot;
    const step = root?.querySelector<HTMLElement>('.workflow-step[aria-current="step"]');
    const tab = root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!step || !tab) return null;
    const s = getComputedStyle(step);
    return { stepBg: s.backgroundColor + "|" + s.backgroundImage, tabBg: getComputedStyle(tab).backgroundColor + "|" + getComputedStyle(tab).backgroundImage };
  });
  expect(distinct).not.toBeNull();
  expect(distinct?.stepBg).not.toBe(distinct?.tabBg);

  // U4-1: Archive & Verify groups hold exactly their action IDs; one primary in the header.
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Archive & Verify", level: 2 })).toBeVisible();
  const archiveHeader = dialog.locator('[data-cbm-tab-panel="archive"] > .section-heading');
  const groupActions = async (name: string) =>
    archiveHeader.getByRole("group", { name, exact: true }).locator("[data-cbm-action]").evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).dataset.cbmAction),
    );
  expect(await groupActions("Verify")).toEqual(["verify-archive"]);
  expect(await groupActions("Outputs")).toEqual(["refresh-outputs"]);
  expect(await groupActions("Optional derived copies")).toEqual(["generate-derived", "regenerate-reader"]);
  await expect(archiveHeader.locator(".control.primary")).toHaveCount(1);
  await expect(archiveHeader.locator(".control.primary")).toHaveAttribute("data-cbm-action", "verify-archive");
  for (const id of ["verify-archive", "refresh-outputs", "generate-derived", "regenerate-reader"]) {
    await expect(dialog.locator(`[data-cbm-action="${id}"]`)).toHaveCount(1);
  }
  await expect(archiveHeader).toContainText("Rebuild reading copies locally from each accepted Raw.");
  await expect(archiveHeader).toContainText("can miss private details");
  // U4-2: Diagnostics lives in Problems outside the re-rendered problems card; empty states.
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const problemsPanel = dialog.locator('[data-cbm-tab-panel="problems"]');
  const diagnostics = problemsPanel.locator('[data-cbm-section="diagnostics"]');
  await expect(diagnostics.locator('[data-cbm-action="export-troubleshooting"]')).toHaveCount(1);
  await expect(diagnostics.locator("[data-cbm-troubleshooting-status]")).toHaveCount(1);
  await expect(dialog.locator('[data-cbm-action="export-troubleshooting"]')).toHaveCount(1);
  await expect(dialog.locator("[data-cbm-troubleshooting-status]")).toHaveCount(1);
  await expect(problemsPanel.locator('[data-cbm-section="problems"] [data-cbm-action="export-troubleshooting"]')).toHaveCount(0);
  await expect(diagnostics).toContainText("A sanitized support file.");
  await expect(problemsPanel.locator('[data-cbm-section="problems"]')).toContainText(
    "No unresolved problems. Problems from earlier runs stay listed here until they are resolved.",
  );
  const recovery = problemsPanel.locator('[data-cbm-action="run-recovery"]');
  await expect(recovery).toBeDisabled();
  await expect(recovery).toHaveAccessibleDescription("Recovery is available when the archive reports a recoverable state.");
  await dialog.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(dialog.locator('[data-cbm-section="review"]')).toContainText(
    "No completed run yet. Results appear here after a backup run. Earlier run logs are under Logs",
  );
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await expect(dialog.locator('[data-cbm-tab-panel="run"] .resume-run-picker')).toBeHidden();
  await expect(dialog.locator('[data-cbm-tab-panel="run"] [data-cbm-action="resume-run"]')).toBeDisabled();
  const runPrimary = await dialog.locator('[data-cbm-action="resume-run"]').evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundImage + s.backgroundColor, weight: s.fontWeight };
  });
  expect(runPrimary.bg).not.toContain("gradient");
  // U4-3: Settings order, collapsed guarantees, fixed values, hints, resume warning.
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  const settingsPanel = dialog.locator('[data-cbm-tab-panel="settings"]');
  const about = settingsPanel.locator("details[data-cbm-about-guarantees]");
  await expect(about).not.toHaveAttribute("open", "");
  await expect(about.locator("summary")).toHaveText("About these guarantees");
  const order = await settingsPanel.evaluate((panel) => {
    const top = (sel: string) => panel.querySelector(sel)?.getBoundingClientRect().top ?? -1;
    return [top('[data-cbm-action="attach-archive"]'), top('[data-cbm-section="settings-controls"]'), top("details[data-cbm-about-guarantees]")];
  });
  expect(order[0]).toBeGreaterThan(0);
  expect(order[0]).toBeLessThan(order[1] as number);
  expect(order[1]).toBeLessThan(order[2] as number);
  await about.locator("summary").click();
  await expect(about).toContainText("Logs show at least the seven most recent indexed runs");
  await expect(about).not.toContainText("Activity exposes");
  await about.locator("summary").click();
  const fixedTexts = await settingsPanel.locator(".setting-value.setting-fixed").allTextContents();
  expect(fixedTexts.length).toBeGreaterThan(0);
  for (const text of fixedTexts) expect(text === "Required" || text.startsWith("Fixed: "), text).toBe(true);
  const msInput = settingsPanel.locator('[data-setting-id$="Ms"] input[type="number"]').first();
  const hintId = await msInput.getAttribute("aria-describedby");
  expect(hintId).not.toBeNull();
  await expect(settingsPanel.locator(`[id="${hintId}"]`)).toHaveText(/^= /);
  const stacked = await settingsPanel.locator(".setting-control:has(.setting-multi-select)").first().evaluate((row) => {
    const copy = row.querySelector(".setting-control-copy")!.getBoundingClientRect();
    const group = row.querySelector(".setting-multi-select")!.getBoundingClientRect();
    return { copyBottom: copy.bottom, groupTop: group.top, copyWidth: copy.width, rowWidth: row.getBoundingClientRect().width };
  });
  expect(stacked.groupTop).toBeGreaterThanOrEqual(stacked.copyBottom - 6);
  expect(stacked.copyWidth).toBeGreaterThanOrEqual(stacked.rowWidth * 0.8);
  const resumeWarning = settingsPanel.locator(".settings-resume-warning");
  await expect(resumeWarning).toBeHidden();
  await page.evaluate(() => {
    document.getElementById("chatgpt-backup-manager-ui")?.setAttribute("data-cbm-resumable-run-count", "1");
  });
  await expect(resumeWarning).toBeVisible();
  await expect(resumeWarning).toContainText("An interrupted run exists. Resetting execution settings can block Resume");
  await page.evaluate(() => {
    document.getElementById("chatgpt-backup-manager-ui")?.setAttribute("data-cbm-resumable-run-count", "0");
  });
  await expect(resumeWarning).toBeHidden();
  // U4-4: Logs heading, labelled filters, Log details disclosure, row columns, DEBUG contrast.
  await dialog.getByRole("tab", { name: "Logs", exact: true }).click();
  const logsPanel = dialog.locator('[data-cbm-tab-panel="activity"]');
  await expect(logsPanel.getByRole("heading", { name: "Logs", level: 2, exact: true })).toBeVisible();
  const logsHeader = logsPanel.locator(":scope > .section-heading");
  await expect(logsHeader).not.toContainText("T028");
  await expect(logsHeader).toContainText("Detailed activity is stored in the selected archive's activity log.");
  for (const [label, attr] of [
    ["Search", "data-cbm-log-search"],
    ["Conversation ID", "data-cbm-log-conversation"],
    ["Project", "data-cbm-log-project"],
    ["Lane or category", "data-cbm-log-lane"],
  ] as const) {
    const filter = logsPanel.getByLabel(label, { exact: true });
    await expect(filter).toHaveCount(1);
    await expect(filter).toHaveAttribute(attr, "");
  }
  const details = logsPanel.locator('[data-cbm-section="session-activity"] details');
  await expect(details).toHaveCount(1);
  await expect(details).not.toHaveAttribute("open", "");
  await expect(details.locator("summary")).toHaveText("Log details");
  await expect(logsPanel.locator('[data-cbm-section="session-activity"] > div > p.projection-note').first()).toContainText(
    /retained event\(s\) · persistence failures \d+ · local activity sink (attached|not attached)/,
  );
  const firstRow = logsPanel.locator(".operational-activity-list > li").first();
  await expect(firstRow.locator(":scope > span")).toHaveCount(4);
  await expect(firstRow.locator(".log-level")).toHaveText(/^(DEBUG|INFO|WARN|ERROR)$/);
  const debugContrast = await logsPanel.evaluate((panel) => {
    const list = panel.querySelector(".operational-activity-list");
    if (!list) return null;
    const li = document.createElement("li");
    li.dataset.severity = "debug";
    li.innerHTML = '<span class="log-time">t</span><span class="log-level">DEBUG</span><span class="log-category">c</span><span class="log-event">e</span>';
    list.append(li);
    const level = li.querySelector(".log-level") as HTMLElement;
    const rgb = (css: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
    };
    const lum = (v: number[]) => 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
    const fg = lum(rgb(getComputedStyle(level).color));
    const bg = lum(rgb("white"));
    li.remove();
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  expect(debugContrast).not.toBeNull();
  expect(debugContrast as number).toBeGreaterThanOrEqual(4.5);
  // Launcher menu keeps its item set.
  await dialog.getByRole("button", { name: "Minimize" }).click();
  await page.getByRole("button", { name: /^Open ChatGPT Backup Manager$/ }).click();
  const menu = page.getByRole("menu", { name: "Backup actions" });
  await expect(menu).toBeVisible();
  const background = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background).not.toBe("rgba(0, 0, 0, 0)");
  expect(await menu.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
  expect(await menu.getByRole("menuitem").allTextContents()).toEqual([
    "Open Backup Manager",
    "Full Export",
    "Incremental Sync",
    "Current Thread",
    "Archive",
    "Verify Archive",
    "Problems",
  ]);
});

test("U5-A1: one visible ticker slot, one hidden polite announcer, structured announcement policy", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(hostHtml());
  await page.addScriptTag({ content: await readFile(harnessPath, "utf8") });
  await waitForHarness(page);
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const slot = dialog.locator("[data-cbm-workflow-status]");
  const announcer = dialog.locator("[data-cbm-status-announcer]");
  await expect(slot).toHaveCount(1);
  await expect(announcer).toHaveCount(1);
  await expect(slot).toHaveAttribute("aria-live", "off");
  await expect(slot).not.toHaveAttribute("role", /.+/);
  await expect(announcer).toHaveAttribute("role", "status");
  await expect(announcer).toHaveAttribute("aria-live", "polite");
  await expect(announcer).toHaveAttribute("aria-atomic", "true");
  // Hidden visually but still in the accessibility tree.
  const hidden = await announcer.evaluate((node) => {
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return {
      display: style.display,
      visibility: style.visibility,
      ariaHidden: node.closest("[aria-hidden='true']") !== null,
      width: box.width,
      height: box.height,
    };
  });
  expect(hidden.display).not.toBe("none");
  expect(hidden.visibility).toBe("visible");
  expect(hidden.ariaHidden).toBe(false);
  expect(hidden.width).toBeLessThanOrEqual(2);
  expect(hidden.height).toBeLessThanOrEqual(2);
  const ticker = await slot.evaluate((node) => {
    const style = getComputedStyle(node);
    return { overflowY: style.overflowY, maxHeight: parseFloat(style.maxHeight), lineHeight: parseFloat(style.lineHeight) };
  });
  expect(ticker.overflowY).toBe("auto");
  expect(ticker.maxHeight).toBeLessThanOrEqual(ticker.lineHeight * 3 + 2);

  const result = await page.evaluate(async () => {
    const root = document.getElementById("chatgpt-backup-manager-ui")!.shadowRoot!;
    const host = document.getElementById("chatgpt-backup-manager-ui")!;
    const slotEl = root.querySelector<HTMLElement>("[data-cbm-workflow-status]")!;
    const announcerEl = root.querySelector<HTMLElement>("[data-cbm-status-announcer]")!;
    const log: string[] = [];
    new MutationObserver(() => {
      const text = announcerEl.textContent ?? "";
      if (text !== "") log.push(text);
    }).observe(announcerEl, { characterData: true, childList: true, subtree: true });
    const settle = async () => {
      await Promise.resolve();
      await Promise.resolve();
    };
    const progress = async (phase: string, count: number, rate: boolean, elapsed: number) => {
      slotEl.dataset.cbmStatusKind = "progress";
      slotEl.dataset.cbmStatusPhase = phase;
      slotEl.dataset.cbmStatusCount = String(count);
      slotEl.dataset.cbmStatusRateLimited = String(rate);
      slotEl.textContent = `${phase} · discovered ${count} · ${elapsed} s elapsed`;
      await settle();
    };
    const event = async (text: string) => {
      delete slotEl.dataset.cbmStatusKind;
      slotEl.textContent = text;
      await settle();
    };
    const marks: number[] = [];
    // 1) Same-phase progress with a rising count and elapsed time: one announcement.
    for (let index = 0; index < 10; index += 1) await progress("Listing conversations", index, false, index);
    marks.push(log.length);
    // 2) Rate limiting start and end announce once each; countdown-only changes are silent.
    await progress("Listing conversations", 9, true, 11);
    await progress("Listing conversations", 9, true, 12);
    await progress("Listing conversations", 9, true, 13);
    marks.push(log.length);
    await progress("Listing conversations", 9, false, 14);
    marks.push(log.length);
    // 3) Phase change announces immediately.
    await progress("Listing Projects", 9, false, 15);
    marks.push(log.length);
    // 4) Event text announces immediately; identical text right after is silent.
    await event("Signed-in scan found 12 conversations.");
    marks.push(log.length);
    await event("Signed-in scan found 12 conversations.");
    marks.push(log.length);
    // 5) busy -> idle resets state; the same progress announces again.
    host.dataset.cbmWorkflowBusy = "true";
    await settle();
    host.dataset.cbmWorkflowBusy = "false";
    await settle();
    await progress("Listing Projects", 9, false, 16);
    marks.push(log.length);
    const visible = slotEl.textContent;
    return { marks, visible, log };
  });
  expect(result.marks).toEqual([1, 2, 3, 4, 5, 5, 6]);
  expect(result.visible).toBe("Listing Projects · discovered 9 · 16 s elapsed");
  expect(result.log[0]).toBe("Listing conversations, 0 found");
  await expect(slot).toHaveText("Listing Projects · discovered 9 · 16 s elapsed");
  await expect(announcer).toHaveCount(1);
  await expect(slot).toHaveCount(1);
});

test("U5-A2: major run phases announce once; per-object updates and log events stay silent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(hostHtml());
  await page.addScriptTag({ content: await readFile(harnessPath, "utf8") });
  await waitForHarness(page);
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  for (const selector of [
    '[data-cbm-section="operational-state"]',
    '[data-cbm-section="live-log"]',
    '[data-cbm-section="session-activity"]',
  ]) {
    await expect(dialog.locator(selector)).toHaveAttribute("aria-live", "off");
  }
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveCount(1);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveCount(1);
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();

  const result = await page.evaluate(async () => {
    const host = document.getElementById("chatgpt-backup-manager-ui")!;
    const root = host.shadowRoot!;
    const announcerEl = root.querySelector<HTMLElement>("[data-cbm-status-announcer]")!;
    const slotEl = root.querySelector<HTMLElement>("[data-cbm-workflow-status]")!;
    const log: string[] = [];
    let observers = 0;
    new MutationObserver(() => {
      const text = announcerEl.textContent ?? "";
      if (text !== "") log.push(text);
    }).observe(announcerEl, { characterData: true, childList: true, subtree: true });
    observers += 1;
    const settle = async () => {
      await Promise.resolve();
      await Promise.resolve();
    };
    const w = window as unknown as {
      __cbmRenderRunPhase: (phase: string, completed: number) => void;
      __cbmRecordActivity: (count: number) => void;
    };
    const liveRegions = Array.from(root.querySelectorAll<HTMLElement>(".live-log")).map((node) => node.getAttribute("aria-live"));
    const run = async (label: string) => {
      const before = log.length;
      w.__cbmRenderRunPhase("starting", 0);
      await settle();
      w.__cbmRenderRunPhase("running", 0);
      await settle();
      for (let completed = 1; completed <= 10; completed += 1) {
        w.__cbmRenderRunPhase("running", completed);
        await settle();
      }
      const phaseAnnouncements = log.slice(before);
      host.dataset.cbmWorkflowBusy = "true";
      await settle();
      slotEl.textContent = "incremental-sync settled: committed 10 (" + label + ")";
      await settle();
      w.__cbmRenderRunPhase("complete", 10);
      await settle();
      const afterTerminal = log.slice(before);
      host.dataset.cbmWorkflowBusy = "false";
      await settle();
      return { phaseAnnouncements, afterTerminal };
    };
    const first = await run("one");
    const second = await run("two");
    const beforeLogs = log.length;
    w.__cbmRecordActivity(20);
    await settle();
    return { first, second, logAnnouncements: log.length - beforeLogs, liveRegions, observers };
  });
  expect(result.first.phaseAnnouncements).toEqual(["Preparing backup", "Backup in progress"]);
  expect(result.first.afterTerminal).toEqual([
    "Preparing backup",
    "Backup in progress",
    "incremental-sync settled: committed 10 (one)",
  ]);
  expect(result.second.phaseAnnouncements).toEqual(["Preparing backup", "Backup in progress"]);
  expect(result.second.afterTerminal).toEqual([
    "Preparing backup",
    "Backup in progress",
    "incremental-sync settled: committed 10 (two)",
  ]);
  expect(result.logAnnouncements).toBe(0);
  expect(result.liveRegions).toEqual(["off"]);
  await dialog.getByRole("tab", { name: "Logs", exact: true }).click();
  await expect(dialog.locator('[data-cbm-section="session-activity"]')).toHaveAttribute("aria-live", "off");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveCount(1);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveCount(1);
  await expect(dialog.locator('[data-cbm-status-announcer][aria-live="polite"]')).toHaveCount(1);
  await expect(dialog.locator('[data-cbm-workflow-status][aria-live="polite"], [data-cbm-workflow-status][role="status"]')).toHaveCount(0);
});
