export interface PlaywrightLaunchOptions {
  readonly executablePath?: string;
}

export function resolvePlaywrightLaunchOptions(
  env: Readonly<Record<string, string | undefined>>,
): PlaywrightLaunchOptions {
  const executablePath =
    env.CBM_PLAYWRIGHT_EXECUTABLE_PATH;
  if (executablePath === undefined || executablePath === "") {
    return {};
  }
  return { executablePath };
}
