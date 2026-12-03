export const qaArchiveRoot: string;
export const QA_KEEP_ALIVE_TIMEOUT_MS: number;
export function createQaArchiveServer(options?: { port?: number; streamTimeoutMs?: number; keepAliveTimeoutMs?: number }): Promise<{
  url: string;
  keepAliveTimeoutMs: number;
  close(): Promise<void>;
}>;
