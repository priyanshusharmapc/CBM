type ExtractionSpawnResult = {
  status: number | null;
  stdout: string | null;
  stderr: string | null;
  error?: {
    code?: string;
    message?: string;
  };
};

type ExtractionSpawn = (
  command: string,
  args?: readonly string[],
  options?: {
    encoding?: "utf8";
  },
) => ExtractionSpawnResult;

export declare function extractPinnedManagerArchive(
  zipPath: string,
  extensionRoot: string,
  options?: {
    platform?: string;
    spawn?: ExtractionSpawn;
  },
): void;
