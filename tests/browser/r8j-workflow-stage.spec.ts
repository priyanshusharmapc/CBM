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

/**
 * R8J gap (operational-manager updateWorkflowStage): exactly one stage button
 * carries aria-current="step" and data-stage-state follows
 * complete/active/pending around the selected stage. Exact attribute output.
 */
test("R8J workflow stage buttons expose exact aria-current and stage state", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("http://suite-a.local/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: syntheticHostHtml() });
  });
  await page.goto("http://suite-a.local/");
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await waitForManager(page);
  await page.getByRole("button", { name: "Open ChatGPT Backup Manager" }).click();
  await page.getByRole("menuitem", { name: "Open Backup Manager" }).click();
  await expect(page.getByRole("dialog", { name: "ChatGPT Backup Manager" })).toBeVisible();

  const snapshot = () =>
    page.evaluate(() =>
      Array.from(
        document
          .getElementById("chatgpt-backup-manager-ui")!
          .shadowRoot!.querySelectorAll<HTMLButtonElement>("button[data-cbm-stage]"),
      ).map((b) => [b.dataset.cbmStage, b.dataset.stageState ?? null, b.getAttribute("aria-current")]),
    );
  const clickStage = (stage: string) =>
    page.evaluate((value) => {
      document
        .getElementById("chatgpt-backup-manager-ui")!
        .shadowRoot!.querySelector<HTMLButtonElement>(`button[data-cbm-stage="${value}"]`)!
        .click();
    }, stage);

  await clickStage("select");
  expect(await snapshot()).toEqual([
    ["destination", "complete", null],
    ["scan", "complete", null],
    ["select", "active", "step"],
    ["run", "pending", null],
    ["review", "pending", null],
  ]);
  await clickStage("destination");
  expect(await snapshot()).toEqual([
    ["destination", "active", "step"],
    ["scan", "pending", null],
    ["select", "pending", null],
    ["run", "pending", null],
    ["review", "pending", null],
  ]);
  await clickStage("review");
  expect(await snapshot()).toEqual([
    ["destination", "complete", null],
    ["scan", "complete", null],
    ["select", "complete", null],
    ["run", "complete", null],
    ["review", "active", "step"],
  ]);
});
