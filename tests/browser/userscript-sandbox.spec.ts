import { expect, test } from "@playwright/test";
import { wrappedUserscriptSource } from "../helpers/userscript-sandbox.js";

test("wrapped-self scheduler does not strand ZIP continuation callbacks", async ({ page }) => {
  await page.route("https://chatgpt.com/**", (route) => route.fulfill({
    status: 200, contentType: "text/html",
    body: '<!doctype html><html lang="en"><head><title>Synthetic sandbox</title></head><body><aside><button data-testid="sidebar-profile-section">Account</button></aside><main><h1>Synthetic ChatGPT</h1></main></body></html>',
  }));
  await page.goto("https://chatgpt.com/");
  await page.addScriptTag({ content: await wrappedUserscriptSource() });
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveCount(1);
  const scheduling = await page.evaluate(async () => {
    const schedule = Reflect.get(window, "setImmediate") as ((callback: () => void) => unknown) | undefined;
    if (schedule === undefined) return "private-scheduler";
    return new Promise<string>((resolve) => {
      const deadline = setTimeout(() => resolve("stalled"), 200);
      schedule(() => { clearTimeout(deadline); resolve("completed"); });
    });
  });
  expect(scheduling).not.toBe("stalled");
});
