import {
  describe,
  expect,
  it,
} from "vitest";

import {
  SettingsStore,
  type SettingsPersistencePort,
} from "../../src/settings/settings-store.js";

function deferred(): {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
} {
  let resolve!: () => void;
  const promise =
    new Promise<void>((done) => {
      resolve = done;
    });
  return { promise, resolve };
}

class GatedFirstWritePersistence
  implements SettingsPersistencePort
{
  value: string | null = null;
  writes = 0;
  readonly firstWriteStarted =
    deferred();
  readonly releaseFirstWrite =
    deferred();

  constructor(
    readonly failFirstWrite = false,
  ) {}

  async read(): Promise<string | null> {
    return this.value;
  }

  async write(
    serialized: string,
  ): Promise<void> {
    this.writes += 1;
    if (this.writes === 1) {
      this.firstWriteStarted.resolve();
      await this.releaseFirstWrite.promise;
      if (this.failFirstWrite) {
        throw new Error(
          "synthetic first settings write failure",
        );
      }
    }
    this.value = serialized;
  }

  async remove(): Promise<void> {
    this.value = null;
  }
}

describe(
  "settings mutation serialization",
  () => {
    it(
      "preserves independent overlapping setting changes in memory and durable persistence",
      async () => {
        const persistence =
          new GatedFirstWritePersistence();
        const store =
          new SettingsStore(
            persistence,
          );
        await store.load();

        const density =
          store.set(
            "ui.density",
            "compact",
          );
        await persistence
          .firstWriteStarted.promise;

        const autoScroll =
          store.set(
            "ui.autoScroll",
            false,
          );

        persistence
          .releaseFirstWrite
          .resolve();
        await Promise.all([
          density,
          autoScroll,
        ]);

        expect(
          store.snapshot().values[
            "ui.density"
          ],
        ).toBe("compact");
        expect(
          store.snapshot().values[
            "ui.autoScroll"
          ],
        ).toBe(false);

        const reloaded =
          new SettingsStore(
            persistence,
          );
        await reloaded.load();
        expect(
          reloaded.snapshot().values[
            "ui.density"
          ],
        ).toBe("compact");
        expect(
          reloaded.snapshot().values[
            "ui.autoScroll"
          ],
        ).toBe(false);
      },
    );

    it(
      "continues with later queued mutations after an earlier persistence failure",
      async () => {
        const persistence =
          new GatedFirstWritePersistence(
            true,
          );
        const store =
          new SettingsStore(
            persistence,
          );
        await store.load();

        const density =
          store.set(
            "ui.density",
            "compact",
          );
        await persistence
          .firstWriteStarted.promise;
        const autoScroll =
          store.set(
            "ui.autoScroll",
            false,
          );

        persistence
          .releaseFirstWrite
          .resolve();

        await expect(
          density,
        ).rejects.toThrow(
          "synthetic first settings write failure",
        );
        await expect(
          autoScroll,
        ).resolves.toBeDefined();

        expect(
          store.snapshot().values[
            "ui.density"
          ],
        ).not.toBe("compact");
        expect(
          store.snapshot().values[
            "ui.autoScroll"
          ],
        ).toBe(false);

        const reloaded =
          new SettingsStore(
            persistence,
          );
        await reloaded.load();
        expect(
          reloaded.snapshot().values[
            "ui.density"
          ],
        ).not.toBe("compact");
        expect(
          reloaded.snapshot().values[
            "ui.autoScroll"
          ],
        ).toBe(false);
      },
    );
  },
);
