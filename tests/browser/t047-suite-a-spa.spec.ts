import {
  expect,
  test,
} from "@playwright/test";

function syntheticHostHtml(): string {
  const items = Array.from(
    { length: 50 },
    (_, index) =>
      `<a href="/c/virtual-${String(index)}" data-history-index="${String(index)}">Conversation ${String(index)}</a>`,
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>T047 Suite A synthetic SPA</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { overflow: hidden; font-family: system-ui, sans-serif; }
  [data-testid="sidebar"] {
    border-right: 1px solid #aaa;
    bottom: 0;
    contain: paint;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    left: 0;
    overflow: hidden;
    position: fixed;
    top: 0;
    transform: translateZ(0);
    width: 260px;
  }
  #history {
    overflow: auto;
    padding: 8px;
  }
  #history a { display: block; min-height: 24px; }
  #profile-region { padding: 8px; }
  [data-testid="sidebar-profile-section"] {
    min-height: 36px;
    width: 100%;
  }
  #app-main {
    margin-left: 260px;
    min-height: 100vh;
    padding: 24px;
  }
</style>
</head>
<body>
<aside data-testid="sidebar" aria-label="Chat history">
  <strong>Suite A synthetic ChatGPT</strong>
  <nav id="history" data-total-conversations="10000">
    ${items}
  </nav>
  <div id="profile-region">
    <button data-testid="sidebar-profile-section" type="button">Account</button>
  </div>
</aside>
<main id="app-main" data-route="/c/virtual-0">
  <h1>Conversation route</h1>
  <div id="virtualized-chat" data-total-messages="5000">
    <article data-message-index="0">opening message</article>
    <article data-message-index="2500">middle message</article>
    <article data-message-index="4999">trailing message</article>
  </div>
</main>
</body>
</html>`;
}

async function waitForManager(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page.waitForFunction(() => {
    const host = document.getElementById(
      "chatgpt-backup-manager-ui",
    );
    return host?.shadowRoot?.querySelector(
      ".launcher",
    ) !== null;
  });
}

test("T047 Suite A direct-injection SPA survives virtualization, route changes, and React-like rebuilds", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });

  const unexpectedNetwork: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (
      (url.startsWith("http://") ||
        url.startsWith("https://")) &&
      !url.startsWith("http://suite-a.local/")
    ) {
      unexpectedNetwork.push(url);
    }
  });

  await page.route(
    "http://suite-a.local/**",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: syntheticHostHtml(),
      });
    },
  );
  await page.goto("http://suite-a.local/");
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });
  await waitForManager(page);

  const launcher = page.getByRole("button", {
    name: "Open ChatGPT Backup Manager",
  });
  await expect(launcher).toBeVisible();
  expect(
    await page.locator(
      "#chatgpt-backup-manager-ui",
    ).count(),
  ).toBe(1);

  await launcher.click();
  await page
    .getByRole("menuitem", {
      name: "Open Backup Manager",
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "ChatGPT Backup Manager",
  });
  await expect(dialog).toBeVisible();

  const initial = await dialog.boundingBox();
  expect(initial).not.toBeNull();
  expect(Math.round(initial?.x ?? -1)).toBe(260);

  const compactStarted = Date.now();
  await page.evaluate(() => {
    const sidebar = document.querySelector(
      '[data-testid="sidebar"]',
    );
    if (!(sidebar instanceof HTMLElement)) {
      throw new Error("sidebar missing");
    }
    sidebar.style.width = "64px";
    const main = document.getElementById("app-main");
    if (main !== null) {
      main.style.marginLeft = "64px";
    }
    window.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return Math.round(box?.x ?? -1);
    })
    .toBe(64);
  expect(Date.now() - compactStarted).toBeLessThan(
    5_000,
  );

  const rebuildStarted = Date.now();
  await page.evaluate(() => {
    history.pushState(
      {},
      "",
      "/c/virtual-9999",
    );

    const main = document.getElementById("app-main");
    if (main !== null) {
      const replacement =
        document.createElement("main");
      replacement.id = "app-main";
      replacement.dataset.route =
        "/c/virtual-9999";
      replacement.style.marginLeft = "260px";
      replacement.innerHTML =
        '<h1>Rebuilt conversation route</h1>' +
        '<div id="virtualized-chat" data-total-messages="5000">' +
        '<article data-message-index="0">opening message</article>' +
        '<article data-message-index="2500">middle message</article>' +
        '<article data-message-index="4999">trailing message</article>' +
        "</div>";
      main.replaceWith(replacement);
    }

    const oldSidebar = document.querySelector(
      '[data-testid="sidebar"]',
    );
    if (oldSidebar !== null) {
      const sidebar =
        document.createElement("aside");
      sidebar.setAttribute(
        "data-testid",
        "sidebar",
      );
      sidebar.setAttribute(
        "aria-label",
        "Chat history",
      );
      sidebar.style.cssText =
        "border-right:1px solid #aaa;bottom:0;display:grid;" +
        "grid-template-rows:auto minmax(0,1fr) auto;left:0;" +
        "position:fixed;top:0;width:260px";
      sidebar.innerHTML =
        '<strong>Rebuilt Suite A sidebar</strong>' +
        '<nav id="history" data-total-conversations="10000">' +
        Array.from(
          { length: 50 },
          (_, index) =>
            `<a href="/c/virtual-${String(9950 + index)}" data-history-index="${String(9950 + index)}">Conversation ${String(9950 + index)}</a>`,
        ).join("") +
        "</nav>" +
        '<div id="profile-region">' +
        '<button data-testid="sidebar-profile-section" type="button">Account rebuilt</button>' +
        "</div>";
      oldSidebar.replaceWith(sidebar);
    }
    window.dispatchEvent(new Event("resize"));
  });

  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return Math.round(box?.x ?? -1);
    })
    .toBe(260);
  expect(Date.now() - rebuildStarted).toBeLessThan(
    5_000,
  );

  // U3.5: while the manager is open the launcher is named "Minimize ...".
  const openLauncher = page.getByRole("button", {
    name: "Minimize ChatGPT Backup Manager",
  });
  await expect(openLauncher).toBeVisible();
  expect(
    await page.locator(
      "#chatgpt-backup-manager-ui",
    ).count(),
  ).toBe(1);

  const hostParent = await page.evaluate(() => {
    const host = document.getElementById(
      "chatgpt-backup-manager-ui",
    );
    const parent = host?.parentElement;
    const sidebar = document.querySelector(
      '[data-testid="sidebar"]',
    );
    return {
      parentTag: parent?.tagName ?? null,
      insideSidebar: sidebar?.contains(host ?? null) ?? false,
      surface: host?.dataset.cbmHostSurface ?? null,
      placement:
        host?.dataset.cbmPlacement ?? null,
    };
  });
  expect(hostParent.placement).toBe(
    "before-control",
  );
  expect(hostParent.parentTag).toBe("BODY");
  expect(hostParent.insideSidebar).toBe(false);
  expect(hostParent.surface).toBe("viewport-portal");

  const virtualizedEvidence = await page.evaluate(
    () => ({
      totalConversations: Number(
        document
          .getElementById("history")
          ?.dataset.totalConversations,
      ),
      renderedConversations:
        document.querySelectorAll(
          "#history [data-history-index]",
        ).length,
      totalMessages: Number(
        document
          .getElementById("virtualized-chat")
          ?.dataset.totalMessages,
      ),
      renderedMessageIndexes: Array.from(
        document.querySelectorAll(
          "#virtualized-chat [data-message-index]",
        ),
      ).map((element) =>
        Number(
          (element as HTMLElement).dataset
            .messageIndex,
        ),
      ),
    }),
  );

  expect(virtualizedEvidence).toEqual({
    totalConversations: 10_000,
    renderedConversations: 50,
    totalMessages: 5_000,
    renderedMessageIndexes: [
      0,
      2_500,
      4_999,
    ],
  });

  expect(unexpectedNetwork).toEqual([]);

  const screenshot = testInfo.outputPath(
    "t047-suite-a-spa-rebuild.png",
  );
  await page.screenshot({
    path: screenshot,
    fullPage: false,
  });
  await testInfo.attach(
    "T047 Suite A SPA rebuild",
    {
      path: screenshot,
      contentType: "image/png",
    },
  );
});

test("T047 Suite A repeated SPA rebuild cycles remain idempotent", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1280,
    height: 720,
  });
  await page.route(
    "http://suite-a.local/**",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: syntheticHostHtml(),
      });
    },
  );
  await page.goto("http://suite-a.local/");
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });
  await waitForManager(page);

  for (let cycle = 0; cycle < 5; cycle += 1) {
    await page.evaluate((cycleNumber) => {
      const region =
        document.getElementById("profile-region");
      if (region === null) {
        throw new Error("profile region missing");
      }
      region.innerHTML =
        `<button data-testid="sidebar-profile-section" type="button">Account cycle ${String(cycleNumber)}</button>`;
      history.pushState(
        {},
        "",
        `/c/cycle-${String(cycleNumber)}`,
      );
    }, cycle);

    await expect
      .poll(async () =>
        page.locator(
          "#chatgpt-backup-manager-ui",
        ).count(),
      )
      .toBe(1);
    await expect(
      page.getByRole("button", {
        name: "Open ChatGPT Backup Manager",
      }),
    ).toBeVisible();
  }
});
