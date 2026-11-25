export const qaArchiveRoot: string;
export function createQaArchiveServer(options?: { port?: number; streamTimeoutMs?: number }): Promise<{
  url: string;
  close(): Promise<void>;
}>;
