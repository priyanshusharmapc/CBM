import {
  spawnSync,
} from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  tmpdir,
} from "node:os";
import path from "node:path";
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  extractPinnedManagerArchive,
} from "../../scripts/suite-b-qualification.mjs";

const unzipMissing = {
  status: null,
  stdout: null,
  stderr: null,
  error: {
    code: "ENOENT",
    message: "spawnSync unzip ENOENT",
  },
};

function powershellSingleQuotedLiteral(
  value: string,
) {
  return "'" + value.replaceAll("'", "''") + "'";
}

type ExtractionSpawnResult = {
  status: number | null;
  stdout: string | null;
  stderr: string | null;
  error?: {
    code?: string;
    message?: string;
  };
};

function spawnOutputText(
  value: string | Uint8Array | null,
) {
  if (
    typeof value === "string" ||
    value === null
  ) {
    return value;
  }
  return Buffer.from(value).toString(
    "utf8",
  );
}

function forwardExtractionSpawn(
  command: string,
  args: readonly string[] | undefined,
  options:
    | {
        encoding?: "utf8";
      }
    | undefined,
  statuses: Array<number | null>,
): ExtractionSpawnResult {
  if (command === "unzip") {
    return unzipMissing;
  }
  const result = spawnSync(
    command,
    args === undefined
      ? undefined
      : [...args],
    options,
  );
  statuses.push(result.status);
  const output: ExtractionSpawnResult = {
    status: result.status,
    stdout: spawnOutputText(
      result.stdout,
    ),
    stderr: spawnOutputText(
      result.stderr,
    ),
  };
  if (result.error !== undefined) {
    const error: {
      code?: string;
      message?: string;
    } = {
      message: result.error.message,
    };
    if ("code" in result.error) {
      error.code = String(
        result.error.code,
      );
    }
    output.error = error;
  }
  return output;
}

describe("T048 pinned manager extraction", () => {
  it("uses Windows Expand-Archive only when unzip is unavailable", () => {
    const commands: string[] = [];

    extractPinnedManagerArchive(
      "C:\\temp\\manager.zip",
      "C:\\temp\\manager",
      {
        platform: "win32",
        spawn: (command: string) => {
          commands.push(command);
          if (command === "unzip") {
            return {
              status: null,
              stdout: null,
              stderr: null,
              error: {
                code: "ENOENT",
                message: "spawnSync unzip ENOENT",
              },
            };
          }
          return {
            status: 0,
            stdout: "",
            stderr: "",
          };
        },
      },
    );

    expect(commands).toEqual([
      "unzip",
      "powershell.exe",
    ]);
  });

  it("preserves successful unzip behavior and keeps both failure causes", () => {
    const successfulCommands: string[] = [];
    extractPinnedManagerArchive(
      "manager.zip",
      "manager",
      {
        platform: "win32",
        spawn: (command: string) => {
          successfulCommands.push(command);
          return {
            status: 0,
            stdout: "",
            stderr: "",
          };
        },
      },
    );
    expect(successfulCommands).toEqual(["unzip"]);

    expect(() =>
      extractPinnedManagerArchive(
        "manager.zip",
        "manager",
        {
          platform: "win32",
          spawn: (command: string) => {
            if (command === "unzip") {
              return {
                status: null,
                stdout: null,
                stderr: null,
                error: {
                  code: "ENOENT",
                  message: "spawnSync unzip ENOENT",
                },
              };
            }
            return {
              status: 1,
              stdout: "",
              stderr: "Expand-Archive: invalid ZIP archive",
            };
          },
        },
      ),
    ).toThrow(
      "spawnSync unzip ENOENT",
    );
    expect(() =>
      extractPinnedManagerArchive(
        "manager.zip",
        "manager",
        {
          platform: "win32",
          spawn: (command: string) => {
            if (command === "unzip") {
              return {
                status: null,
                stdout: null,
                stderr: null,
                error: {
                  code: "ENOENT",
                  message: "spawnSync unzip ENOENT",
                },
              };
            }
            return {
              status: 1,
              stdout: "",
              stderr: "Expand-Archive: invalid ZIP archive",
            };
          },
        },
      ),
    ).toThrow(
      "Expand-Archive: invalid ZIP archive",
    );
  });

  it("single-quotes Expand-Archive paths that contain a space, dollar, and apostrophe", () => {
    const zipPath =
      "C:\\space dir\\it's $manager.zip";
    const destination =
      "D:\\out dir\\it's $dest";
    const invocations: Array<{
      command: string;
      args: readonly string[];
    }> = [];

    extractPinnedManagerArchive(
      zipPath,
      destination,
      {
        platform: "win32",
        spawn: (command, args = []) => {
          invocations.push({
            command,
            args,
          });
          if (command === "unzip") {
            return unzipMissing;
          }
          return {
            status: 0,
            stdout: "",
            stderr: "",
          };
        },
      },
    );

    const powershell = invocations.find(
      (entry) =>
        entry.command === "powershell.exe",
    );
    expect(powershell?.args.slice(0, 6)).toEqual([
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
    ]);
    expect(powershell?.args).toHaveLength(7);
    const commandText = powershell?.args[6] ?? "";
    expect(commandText).toContain(
      "'C:\\space dir\\it''s $manager.zip'",
    );
    expect(commandText).toContain(
      "'D:\\out dir\\it''s $dest'",
    );
    expect(commandText).toContain(
      "if ($PSVersionTable.PSVersion.Major -lt 6)",
    );
    expect(commandText).toContain(
      "Import-Module -Name (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Archive') -Force",
    );
    expect(commandText).toContain(
      "Expand-Archive -LiteralPath ",
    );
    expect(commandText).toContain(
      " -Force",
    );
    expect(commandText).not.toContain(
      "it's $manager.zip",
    );
    expect(powershell?.args).not.toContain(zipPath);
    expect(powershell?.args).not.toContain(
      destination,
    );
  });

  it.skipIf(process.platform !== "win32")(
    "extracts a spaced archive through Expand-Archive and fails closed",
    () => {
      const root = mkdtempSync(
        path.join(
          tmpdir(),
          "cbm-suite-b-extract-",
        ),
      );
      try {
        const zipDirectory = path.join(
          root,
          "space dir",
        );
        const destination = path.join(
          root,
          "out dir",
          "it's $dest",
        );
        mkdirSync(zipDirectory, {
          recursive: true,
        });
        mkdirSync(destination, {
          recursive: true,
        });
        const marker = path.join(
          zipDirectory,
          "marker.txt",
        );
        writeFileSync(
          marker,
          "suite-b-marker",
        );
        const zipPath = path.join(
          zipDirectory,
          "it's $manager.zip",
        );
        const compress = spawnSync(
          "powershell.exe",
          [
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Compress-Archive -LiteralPath " +
              powershellSingleQuotedLiteral(
                marker,
              ) +
              " -DestinationPath " +
              powershellSingleQuotedLiteral(
                zipPath,
              ) +
              " -Force",
          ],
          {
            encoding: "utf8",
          },
        );
        expect(compress.status).toBe(0);

        const successStatuses: Array<
          number | null
        > = [];
        extractPinnedManagerArchive(
          zipPath,
          destination,
          {
            platform: "win32",
            spawn: (command, args, options) =>
              forwardExtractionSpawn(
                command,
                args,
                options,
                successStatuses,
              ),
          },
        );
        expect(
          readFileSync(
            path.join(
              destination,
              "marker.txt",
            ),
            "utf8",
          ),
        ).toBe("suite-b-marker");
        expect(successStatuses).toEqual([0]);

        const missingZip = path.join(
          root,
          "missing space",
          "it's $missing.zip",
        );
        const failureStatuses: Array<
          number | null
        > = [];
        expect(() =>
          extractPinnedManagerArchive(
            missingZip,
            destination,
            {
              platform: "win32",
              spawn: (
                command,
                args,
                options,
              ) =>
                forwardExtractionSpawn(
                  command,
                  args,
                  options,
                  failureStatuses,
                ),
            },
          ),
        ).toThrow(
          "Windows Expand-Archive fallback failed",
        );
        expect(failureStatuses).toHaveLength(1);
        expect(failureStatuses[0]).not.toBe(0);
        expect(failureStatuses[0]).not.toBe(
          null,
        );
      } finally {
        rmSync(root, {
          recursive: true,
          force: true,
        });
      }
    },
    180_000,
  );
});
