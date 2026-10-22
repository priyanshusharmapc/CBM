import { expect, test } from "@playwright/test";

const HOST_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Diagnostics opt-in</title></head>
  <body><aside data-testid="sidebar"></aside></body>
</html>`;

test("page-world diagnostics bridge is absent by default and opt-in by query", async ({
  page,
}) => {
  await page.route("http://diagnostics.local/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: HOST_HTML,
    });
  });

  await page.goto("http://diagnostics.local/");
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });
  await expect(
    page.locator("#chatgpt-backup-manager-ui"),
  ).toBeAttached();
  expect(
    await page.evaluate(
      () =>
        "__CBM_DIAGNOSTICS__" in
        (window as unknown as Record<string, unknown>),
    ),
  ).toBe(false);

  await page.goto(
    "http://diagnostics.local/?cbm-debug=diagnostics",
  );
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });
  await expect(
    page.locator("#chatgpt-backup-manager-ui"),
  ).toBeAttached();
  expect(
    await page.evaluate(
      () =>
        typeof (
          window as unknown as {
            __CBM_DIAGNOSTICS__?: {
              snapshot?: unknown;
            };
          }
        ).__CBM_DIAGNOSTICS__?.snapshot === "function",
    ),
  ).toBe(true);
});
