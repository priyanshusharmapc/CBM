import {
  describe,
  expect,
  it,
} from "vitest";

import {
  resolvePlaywrightLaunchOptions,
} from "../../playwright-executable-override";

describe("Playwright executable override", () => {
  it("leaves launch options empty for an unset or empty value", () => {
    expect(
      resolvePlaywrightLaunchOptions({}),
    ).toEqual({});
    expect(
      resolvePlaywrightLaunchOptions({
        CBM_PLAYWRIGHT_EXECUTABLE_PATH: "",
      }),
    ).toEqual({});
  });

  it("uses the non-empty executable path exactly", () => {
    const executablePath =
      "C:\\test\\chrome-headless-shell.exe";

    expect(
      resolvePlaywrightLaunchOptions({
        CBM_PLAYWRIGHT_EXECUTABLE_PATH: executablePath,
      }),
    ).toEqual({ executablePath });
  });

  it("does not consult the Suite B executable variable", () => {
    expect(
      resolvePlaywrightLaunchOptions({
        CBM_SUITE_B_CHROME_PATH:
          "C:\\test\\suite-b-chrome.exe",
      }),
    ).toEqual({});
  });
});
