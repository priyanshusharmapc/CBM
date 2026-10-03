import type { SqliteDatabasePort } from "./archive-index.js";

export interface SqliteRuntimePort {
  readonly oo1: {
    readonly DB: new (
      filename?: string,
      flags?: string,
      vfs?: string,
    ) => SqliteDatabasePort;
  };
  readonly wasm: {
    allocFromTypedArray(bytes: Uint8Array): number;
    dealloc(pointer: number): void;
  };
  readonly capi: {
    readonly SQLITE_OK: number;
    readonly SQLITE_DESERIALIZE_FREEONCLOSE: number;
    readonly SQLITE_DESERIALIZE_RESIZEABLE: number;
    sqlite3_deserialize(
      databasePointer: unknown,
      schema: string,
      bytesPointer: number,
      byteLength: number,
      bufferCapacity: number,
      flags: number,
    ): number;
    sqlite3_errstr(code: number): string;
    sqlite3_js_db_export(database: unknown): Uint8Array;
  };
}

export class SqliteRuntimeError extends Error {
  readonly code: "DESERIALIZE_FAILED";

  constructor(code: SqliteRuntimeError["code"], message: string) {
    super(message);
    this.name = "SqliteRuntimeError";
    this.code = code;
  }
}

export function openTransientSqliteDatabase(
  sqlite: SqliteRuntimePort,
  databaseBytes?: Uint8Array,
): SqliteDatabasePort {
  const database = new sqlite.oo1.DB(":memory:", "c");

  if (databaseBytes === undefined || databaseBytes.byteLength === 0) {
    return database;
  }

  const copy = databaseBytes.slice();
  const bytesPointer =
    sqlite.wasm.allocFromTypedArray(copy);
  const flags =
    sqlite.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
    sqlite.capi.SQLITE_DESERIALIZE_RESIZEABLE;

  let ownershipTransferred = false;
  try {
    const result = sqlite.capi.sqlite3_deserialize(
      database.pointer,
      "main",
      bytesPointer,
      copy.byteLength,
      copy.byteLength,
      flags,
    );

    if (result !== sqlite.capi.SQLITE_OK) {
      throw new SqliteRuntimeError(
        "DESERIALIZE_FAILED",
        `sqlite3_deserialize failed: ${sqlite.capi.sqlite3_errstr(result)}`,
      );
    }

    ownershipTransferred = true;
    return database;
  } catch (error) {
    database.close();
    if (!ownershipTransferred) {
      sqlite.wasm.dealloc(bytesPointer);
    }
    throw error;
  }
}

export function exportSqliteDatabase(
  sqlite: SqliteRuntimePort,
  database: SqliteDatabasePort,
): Uint8Array {
  return sqlite.capi.sqlite3_js_db_export(database).slice();
}
